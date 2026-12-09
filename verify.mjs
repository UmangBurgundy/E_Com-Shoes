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
const accessTeamDomain='https://shop.cloudflareaccess.com',accessAud='test-aud',ownerEmail='owner@shop.test';
const {publicKey,privateKey}=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const publicJwk={...(await crypto.subtle.exportKey('jwk',publicKey)),kid:'test-key',alg:'RS256',use:'sig'};
const b64=v=>Buffer.from(v).toString('base64url');
async function signJwt(claims={}){
 const now=Math.floor(Date.now()/1000);
 const header=b64(JSON.stringify({alg:'RS256',typ:'JWT',kid:'test-key'}));
 const payload=b64(JSON.stringify({iss:accessTeamDomain,aud:[accessAud],email:ownerEmail,iat:now,exp:now+300,...claims}));
 const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',privateKey,new TextEncoder().encode(header+'.'+payload));
 return header+'.'+payload+'.'+b64(sig);
}
const workerEnv={DB:db,ACCESS_TEAM_DOMAIN:accessTeamDomain,ACCESS_AUD:accessAud,OWNER_EMAIL:ownerEmail,ACCESS_JWKS:{keys:[publicJwk]},OWNER_PASSCODE:'test-passcode-123',SESSION_SECRET:'test-session-secret-0123456789abcdef'};
async function call(path,data,owner=false,extraHeaders={}){
 const headers={origin:'https://shop.test','content-type':'application/json',...(owner?{'cf-access-jwt-assertion':typeof owner==='string'?owner:await signJwt()}:{}),...extraHeaders};
 const request=new Request('https://shop.test/api/'+path,{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined});
 return app.fetch(request,workerEnv);
}
assert.equal((await (await call('catalog')).json()).length,12);
const order={key:crypto.randomUUID(),name:'Sample',address:'Demo road',items:[{product:'lp1',size:11,qty:1}],total:1};
const competing={...order,key:crypto.randomUUID()};
assert.equal((await call('checkout',order)).status,401);
const shopperRes=await call('auth/signup',{username:'shopper_1',password:'Shopper2026'});
assert.equal(shopperRes.status,201);
const shopperCookie=shopperRes.headers.get('set-cookie').split(';')[0];
const results=await Promise.all([call('checkout',order,false,{cookie:shopperCookie}),call('checkout',competing,false,{cookie:shopperCookie})]);
assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
const winner=results[0].status===201?order:competing;
assert.equal((await call('checkout',winner,false,{cookie:shopperCookie})).status,200);
const receipt=await (await call('track?id='+winner.key)).json();assert.equal(receipt.items[0].price,5490);
assert.equal((await call('owner/orders')).status,403);
assert.equal((await call('owner/orders',undefined,false,{'oai-authenticated-user-id':'owner'})).status,403);
assert.equal((await call('owner/orders',undefined,await signJwt({email:'attacker@evil.test'}))).status,403);
assert.equal((await call('owner/orders',undefined,await signJwt({aud:['wrong-aud']}))).status,403);
assert.equal((await call('owner/orders',undefined,await signJwt({exp:Math.floor(Date.now()/1000)-10}))).status,403);
const validJwt=await signJwt();
assert.equal((await call('owner/orders',undefined,validJwt.slice(0,-4)+'AAAA')).status,403);
assert.equal((await call('owner/login',{passcode:'wrong'})).status,403);
const loginRes=await call('owner/login',{passcode:'test-passcode-123'});
assert.equal(loginRes.status,200);
const cookie=loginRes.headers.get('set-cookie').split(';')[0];
assert.ok(loginRes.headers.get('set-cookie').includes('HttpOnly'));
assert.equal((await call('owner/orders',undefined,false,{cookie})).status,200);
assert.equal((await call('owner/orders',undefined,false,{cookie:cookie.slice(0,-4)+'AAAA'})).status,403);
assert.equal((await call('auth/signup',{username:'ab',password:'Pass1234'})).status,400);
assert.equal((await call('auth/signup',{username:'alice_1',password:'onlyletters'})).status,400);
const signupRes=await call('auth/signup',{username:'alice_1',password:'Runner2026'});
assert.equal(signupRes.status,201);
const signupBody=await signupRes.json();
assert.equal(signupBody.user.username,'alice_1');
assert.equal(signupBody.user.password_hash,undefined);
const userCookie=signupRes.headers.get('set-cookie').split(';')[0];
assert.ok(signupRes.headers.get('set-cookie').includes('HttpOnly'));
assert.equal((await (await call('auth/me',undefined,false,{cookie:userCookie})).json()).user.username,'alice_1');
assert.equal((await (await call('auth/me',undefined,false,{cookie:userCookie.slice(0,-4)+'AAAA'})).json()).user,null);
assert.equal((await call('auth/signup',{username:'ALICE_1',password:'Runner2026'})).status,409);
for(let i=0;i<5;i++)assert.equal((await call('auth/login',{username:'alice_1',password:'WrongPass1'})).status,401);
assert.equal((await call('auth/login',{username:'alice_1',password:'Runner2026'})).status,429);
const bobRes=await call('auth/signup',{username:'bob_2',password:'Sneaker99'});
assert.equal(bobRes.status,201);
const bobLogin=await call('auth/login',{username:'bob_2',password:'Sneaker99'});
assert.equal(bobLogin.status,200);
const logoutRes=await call('auth/logout',{});
assert.equal(logoutRes.status,200);
assert.ok(logoutRes.headers.get('set-cookie').includes('Max-Age=0'));
assert.equal((await call('checkout',order,false,{origin:'https://evil.test'})).status,403);
const pageRes=await app.fetch(new Request('https://shop.test/'),workerEnv);
for(const h of ['x-frame-options','content-security-policy','strict-transport-security','permissions-policy','referrer-policy','x-content-type-options']){
 assert.ok(pageRes.headers.get(h),'Missing header on page: '+h);
}
assert.equal((await call('owner/status',{id:winner.key,status:'Cancelled'},true)).status,200);
assert.equal((await call('owner/status',{id:winner.key,status:'Cancelled'},true)).status,409);
assert.equal(sql.prepare("SELECT qty FROM stock WHERE product='lp1' AND size=11").get().qty,1);
assert.equal(sql.prepare('SELECT COUNT(*) n FROM orders').get().n,1);
console.log('Passed catalogue, concurrent last-pair checkout, retry, pricing, tracking, Access JWT owner auth, security headers, origin and cancellation checks.');
