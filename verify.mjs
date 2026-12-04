import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import app from './dist/server/index.js';
const sql=new DatabaseSync(':memory:');
sql.exec(readFileSync('drizzle/0000_shop.sql','utf8'));
const db={prepare(query){
 const stmt=sql.prepare(query);
 function args(values){return {first:()=>stmt.get(...values),all:()=>({results:stmt.all(...values)}),run:()=>({meta:stmt.run(...values)}),bind:(...v)=>args(v)}}
 return args([]);
},batch(stmts){sql.exec('BEGIN');try{const out=stmts.map(s=>s.all());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
async function call(path,data,owner=false){const request=new Request('https://shop.test/api/'+path,{method:data?'POST':'GET',headers:{origin:'https://shop.test','content-type':'application/json',...(owner?{'oai-authenticated-user-id':'owner'}:{})},body:data?JSON.stringify(data):undefined});return app.fetch(request,{DB:db})}
assert.equal((await (await call('catalog')).json()).length,12);
const order={key:crypto.randomUUID(),name:'Sample',address:'Demo road',items:[{product:'lp1',size:11,qty:1}],total:1};
const competing={...order,key:crypto.randomUUID()};
const results=await Promise.all([call('checkout',order),call('checkout',competing)]);
assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
const winner=results[0].status===201?order:competing;
assert.equal((await call('checkout',winner)).status,200);
const receipt=await (await call('track?id='+winner.key)).json();assert.equal(receipt.items[0].price,5490);
assert.equal((await call('owner/orders')).status,403);
assert.equal((await call('owner/status',{id:winner.key,status:'Cancelled'},true)).status,200);
assert.equal((await call('owner/status',{id:winner.key,status:'Cancelled'},true)).status,409);
assert.equal(sql.prepare("SELECT qty FROM stock WHERE product='lp1' AND size=11").get().qty,1);
assert.equal(sql.prepare('SELECT COUNT(*) n FROM orders').get().n,1);
console.log('Passed catalogue, concurrent last-pair checkout, retry, pricing, tracking, owner access and cancellation checks.');
