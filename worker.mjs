const securityHeaders={
 'X-Frame-Options':'DENY',
 'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
 'Strict-Transport-Security':'max-age=31536000; includeSubDomains',
 'Permissions-Policy':'geolocation=(), camera=(), microphone=()',
 'Referrer-Policy':'no-referrer',
 'X-Content-Type-Options':'nosniff'
};
function response(value,status=200){return Response.json(value,{status,headers:{...securityHeaders,'Cache-Control':'no-store'}})}
function fail(message,status=400){throw Object.assign(new Error(message),{status})}
const jwksCache=new Map();
function b64url(str){const pad=str.replace(/-/g,'+').replace(/_/g,'/');const bin=atob(pad+'='.repeat((4-pad.length%4)%4));return Uint8Array.from(bin,c=>c.charCodeAt(0))}
async function loadJwks(teamDomain,env,forceRefresh=false){
 if(env.ACCESS_JWKS)return env.ACCESS_JWKS.keys||[];
 const now=Date.now(),cached=jwksCache.get(teamDomain);
 if(!forceRefresh&&cached&&cached.expiresAt>now)return cached.keys;
 const res=await fetch(teamDomain+'/cdn-cgi/access/certs');
 if(!res.ok)fail('Owner access required.',403);
 const data=await res.json();
 const keys=Array.isArray(data.keys)?data.keys:[];
 jwksCache.set(teamDomain,{keys,expiresAt:now+300000});
 return keys;
}
async function verifyAccess(req,env){
 const token=req.headers.get('cf-access-jwt-assertion');
 if(!token||!env.ACCESS_TEAM_DOMAIN||!env.ACCESS_AUD||!env.OWNER_EMAIL)fail('Owner access required.',403);
 const parts=token.split('.');
 if(parts.length!==3)fail('Owner access required.',403);
 let header,payload;
 try{
  const td=new TextDecoder();
  header=JSON.parse(td.decode(b64url(parts[0])));
  payload=JSON.parse(td.decode(b64url(parts[1])));
 }catch{fail('Owner access required.',403)}
 if(header.alg!=='RS256'||!header.kid)fail('Owner access required.',403);
 const teamDomain=env.ACCESS_TEAM_DOMAIN.replace(/\/+$/,'');
 const aud=Array.isArray(payload.aud)?payload.aud:[payload.aud];
 const now=Math.floor(Date.now()/1000);
 if(payload.iss!==teamDomain||!aud.includes(env.ACCESS_AUD)||typeof payload.exp!=='number'||payload.exp<=now||(typeof payload.nbf==='number'&&payload.nbf>now)||typeof payload.email!=='string'||payload.email.toLowerCase()!==env.OWNER_EMAIL.toLowerCase())fail('Owner access required.',403);
 let keys=await loadJwks(teamDomain,env,false);
 let jwk=keys.find(k=>k.kid===header.kid);
 if(!jwk&&!env.ACCESS_JWKS){keys=await loadJwks(teamDomain,env,true);jwk=keys.find(k=>k.kid===header.kid)}
 if(!jwk)fail('Owner access required.',403);
 try{
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  const valid=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,b64url(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1]));
  if(!valid)fail('Owner access required.',403);
 }catch(e){if(e.status)throw e;fail('Owner access required.',403)}
}
function toB64Url(bytes){return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
async function hmacKey(secret){return crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])}
async function checkPasscode(input,expected){
 if(typeof input!=='string'||!expected)return false;
 const k=await hmacKey(expected),te=new TextEncoder();
 const [a,b]=await Promise.all([crypto.subtle.sign('HMAC',k,te.encode(input)),crypto.subtle.sign('HMAC',k,te.encode(expected))]);
 const ua=new Uint8Array(a),ub=new Uint8Array(b);
 let diff=0;for(let i=0;i<ua.length;i++)diff|=ua[i]^ub[i];
 return diff===0;
}
async function signSession(secret){
 const exp=String(Math.floor(Date.now()/1000)+43200);
 const sig=await crypto.subtle.sign('HMAC',await hmacKey(secret),new TextEncoder().encode(exp));
 return exp+'.'+toB64Url(sig);
}
async function verifySessionCookie(req,env){
 if(!env.OWNER_PASSCODE)return false;
 const cookie=req.headers.get('cookie')||'';
 const match=cookie.match(/(?:^|;\s*)lp_owner=([^;]+)/);
 if(!match)return false;
 const [expStr,sigStr]=match[1].split('.');
 const exp=Number(expStr);
 if(!expStr||!sigStr||!Number.isInteger(exp)||exp<=Math.floor(Date.now()/1000))return false;
 try{return await crypto.subtle.verify('HMAC',await hmacKey(env.OWNER_PASSCODE),b64url(sigStr),new TextEncoder().encode(expStr))}catch{return false}
}
async function verifyOwner(req,env){
 if(req.headers.get('cf-access-jwt-assertion'))return verifyAccess(req,env);
 if(await verifySessionCookie(req,env))return;
 fail('Owner access required.',403);
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const sizes=[6,7,8,9,10,11];
function string(value,max){if(typeof value!=='string'||!value.trim()||value.length>max)fail('Please complete all fields.');return value.trim()}
function number(value,min,max){if(!Number.isInteger(value)||value<min||value>max)fail('Invalid quantity or price.');return value}
async function initialize(db){
 if(await db.prepare('SELECT id FROM products LIMIT 1').first())return;
 const queries=[];
 catalog.forEach(([brand,name,color,price],i)=>{
  const id='lp'+(i+1);
  queries.push(db.prepare('INSERT OR IGNORE INTO products VALUES(?,?,?,?,?,?)').bind(id,brand,name,color,price,'/p'+(i+1)+'.webp'));
  for(const size of sizes)queries.push(db.prepare('INSERT OR IGNORE INTO stock VALUES(?,?,?)').bind(id,size,size===11?1:4));
 });
 await db.batch(queries);
}
async function checkout(db,b){
 if(!uuid.test(b.key))fail('Invalid checkout reference.');
 const name=string(b.name,70),address=string(b.address,250);
 if(!Array.isArray(b.items)||!b.items.length||b.items.length>40)fail('Check your bag.');
 const seen=new Set();
 const items=b.items.map(row=>{
  const product=string(row.product,70),size=number(row.size,6,11),qty=number(row.qty,1,10);
  if(seen.has(product+'-'+size))fail('Duplicate line in bag.');seen.add(product+'-'+size);
  return {product,size,qty};
 }).sort((a,b)=>a.product.localeCompare(b.product)||a.size-b.size);
 const fingerprint=JSON.stringify([name,address,items]);
 const existing=async()=>db.prepare('SELECT fingerprint FROM orders WHERE id=?').bind(b.key).first();
 const retry=old=>old.fingerprint===fingerprint?response({id:b.key}):fail('Checkout reference already used.',409);
 const old=await existing();if(old)return retry(old);
 const writes=[db.prepare('INSERT INTO orders(id,fingerprint,name,address) VALUES(?,?,?,?)').bind(b.key,fingerprint,name,address)];
 for(const {product,size,qty} of items){
  writes.push(db.prepare('INSERT INTO lines VALUES(?,?,?,?,(SELECT price FROM products WHERE id=?),(SELECT name FROM products WHERE id=?))').bind(b.key,product,size,qty,product,product));
 }
 try{await db.batch(writes)}catch(e){const prior=await existing();if(prior)return retry(prior);if(/stock unavailable|constraint/i.test(String(e)))fail('A requested pair is unavailable. Review your bag.',409);throw e}
 return response({id:b.key},201);
}
export default {async fetch(req,env){try{
 const u=new URL(req.url),path=u.pathname,db=env.DB;
 if(!path.startsWith('/api/')){
  const asset=assets[path]||(['/', '/owner','/track'].includes(path)?assets['/index.html']:null);
  if(!asset)return new Response('Not found',{status:404,headers:securityHeaders});
  return new Response(asset[0]==='image/webp'?Uint8Array.from(atob(asset[1]),c=>c.charCodeAt(0)):asset[1],{headers:{...securityHeaders,'Content-Type':asset[0]}});
 }
 if(path.startsWith('/api/owner')&&path!=='/api/owner/login')await verifyOwner(req,env);
 const write=req.method==='POST';
 if(write&&req.headers.get('origin')!==u.origin)fail('Invalid origin.',403);
 if(write&&!req.headers.get('content-type')?.startsWith('application/json'))fail('Expected JSON.',415);
 const b=write?await req.json():{};
 if(path==='/api/owner/login'&&write){
  if(!await checkPasscode(b.passcode,env.OWNER_PASSCODE))fail('Invalid passcode.',403);
  const token=await signSession(env.OWNER_PASSCODE);
  const secure=u.protocol==='https:'?'; Secure':'';
  return Response.json({ok:true},{status:200,headers:{...securityHeaders,'Cache-Control':'no-store','Set-Cookie':'lp_owner='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200'+secure}});
 }
 if(path==='/api/catalog'&&!write){
  await initialize(db);
  const [p,s]=await db.batch([db.prepare('SELECT * FROM products ORDER BY rowid'),db.prepare('SELECT * FROM stock ORDER BY size')]);
  return response(p.results.map(v=>({...v,stock:s.results.filter(r=>r.product===v.id)})));
 }
 if(path==='/api/checkout'&&write)return await checkout(db,b);
 if(path==='/api/track'&&!write){const id=u.searchParams.get('id');if(!uuid.test(id))fail('Order not found.',404);
 const order=await db.prepare('SELECT status,created FROM orders WHERE id=?').bind(id).first();if(!order)fail('Order not found.',404);
 const {results}=await db.prepare('SELECT name,size,qty,price FROM lines WHERE order_id=?').bind(id).all();return response({...order,items:results})}
 if(path==='/api/owner/orders'&&!write){return response((await db.prepare("SELECT o.id,o.name,o.address,o.status,o.created,SUM(l.qty*l.price) AS total,GROUP_CONCAT(l.name||' UK '||l.size||' × '||l.qty, ', ') AS contents FROM orders o JOIN lines l ON l.order_id=o.id GROUP BY o.id ORDER BY o.rowid DESC").all()).results)}
 if(path==='/api/owner/status'&&write){const previous={Packed:'Placed',Shipped:'Packed',Delivered:'Shipped'};
 const allowed=b.status==='Cancelled'?['Placed','Packed']:[previous[b.status],previous[b.status]];
 if(!allowed[0])fail('Invalid order status.');
 const r=await db.prepare('UPDATE orders SET status=? WHERE id=? AND status IN (?,?)').bind(b.status,b.id,...allowed).run();
 if(!r.meta.changes)fail('Order has already changed.',409);return response({ok:true})}
 if(path==='/api/owner/product'&&write){const id=b.id||crypto.randomUUID(),brand=string(b.brand,50),name=string(b.name,70),color=string(b.color,60),price=number(b.price,1,1000000),image=string(b.image,2048);
 if(!/^\/p(?:[1-9]|1[0-2])\.webp$/.test(image)&&!/^https:\/\//.test(image))fail('Enter an HTTPS image URL.');
 const writes=[db.prepare('INSERT INTO products VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET brand=excluded.brand,name=excluded.name,color=excluded.color,price=excluded.price,image=excluded.image').bind(id,brand,name,color,price,image)];
 for(const size of sizes){const delta=number(b.adjust?.[size]??0,-999,999);
 writes.push(db.prepare('INSERT INTO stock VALUES(?,?,MAX(0,?)) ON CONFLICT(product,size) DO UPDATE SET qty=stock.qty+?').bind(id,size,delta,delta))}
 try{await db.batch(writes)}catch(e){if(/constraint/i.test(String(e)))fail('Stock cannot drop below zero.',409);throw e}return response({ok:true})}
 return response({error:'Not found'},404)
 }catch(e){return response({error:e.status?e.message:'Unable to complete this request.'},e.status||500)}}}
