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

const accessTeamDomain = 'https://local.cloudflareaccess.com';
const accessAud = 'local-owner-aud';
const ownerEmail = 'local-owner@localhost';
const localSessionSecret = crypto.randomUUID() + crypto.randomUUID();
const { publicKey, privateKey } = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify']
);
const publicJwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'local-key', alg: 'RS256', use: 'sig' };
const toB64Url = bytes => Buffer.from(bytes).toString('base64url');
async function signLocalAccessJwt() {
  const now = Math.floor(Date.now() / 1000);
  const header = toB64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'local-key' }));
  const payload = toB64Url(JSON.stringify({ iss: accessTeamDomain, aud: [accessAud], email: ownerEmail, iat: now, exp: now + 300 }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(header + '.' + payload));
  return header + '.' + payload + '.' + toB64Url(sig);
}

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
    if (url.pathname.startsWith('/api/owner')) {
      headers.set('cf-access-jwt-assertion', await signLocalAccessJwt());
    }
    const hasBody = !['GET', 'HEAD'].includes(incoming.method);
    const request = new Request(url, {
      method: incoming.method, headers,
      body: hasBody ? Readable.toWeb(incoming) : undefined, duplex: 'half'
    });
    const result = await shop.fetch(request, {
      DB,
      ACCESS_TEAM_DOMAIN: accessTeamDomain,
      ACCESS_AUD: accessAud,
      OWNER_EMAIL: ownerEmail,
      ACCESS_JWKS: { keys: [publicJwk] },
      SESSION_SECRET: localSessionSecret
    });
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
