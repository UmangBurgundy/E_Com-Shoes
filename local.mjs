import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import './build.mjs';

const { default: shop } = await import('./dist/server/index.js');
const database = new DatabaseSync('last-pair.sqlite');
database.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
try {
  if (!database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='orders'").get()) {
    database.exec(readFileSync('drizzle/0000_shop.sql', 'utf8'));
  }
  database.exec('COMMIT');
} catch (error) {
  database.exec('ROLLBACK');
  throw error;
}

const DB = {
  prepare(query) {
    const statement = database.prepare(query);
    function bound(values) {
      return {
        bind: (...params) => bound(params),
        first: () => statement.get(...values),
        all: () => ({ results: statement.all(...values) }),
        run: () => ({ meta: statement.run(...values) })
      };
    }
    return bound([]);
  },
  batch(statements) {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = statements.map(statement => statement.all());
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
};

const port = Number(process.env.PORT || 3000);
const host = '127.0.0.1:' + port;
const origin = 'http://' + host;
const server = createServer(async (incoming, outgoing) => {
  try {
    if (incoming.headers.host !== host || !incoming.url.startsWith('/') || incoming.url.startsWith('//')) {
      outgoing.writeHead(403).end();
      return;
    }
    const url = new URL(incoming.url, origin);
    if (url.origin !== origin) {
      outgoing.writeHead(403).end();
      return;
    }
    const headers = new Headers(incoming.headers);
    headers.set('oai-authenticated-user-id', 'local-owner');
    const hasBody = !['GET', 'HEAD'].includes(incoming.method);
    const request = new Request(url, {
      method: incoming.method, headers,
      body: hasBody ? Readable.toWeb(incoming) : undefined, duplex: 'half'
    });
    const result = await shop.fetch(request, {DB});
    outgoing.writeHead(result.status, Object.fromEntries(result.headers));
    outgoing.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error(error.message);
    outgoing.writeHead(500).end('Local server error');
  }
});
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? 'Port in use. Try PORT=3001 npm start.' : error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => console.log('Shop: ' + origin + '\nOwner dashboard: ' + origin + '/owner'));
