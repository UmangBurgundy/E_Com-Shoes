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
 const exp=String(Math.floor(Date.now()/1000)+3600);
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
const usernameRe=/^[a-zA-Z0-9._-]{3,30}$/;
let authTablesReady=false;
async function ensureAuthTables(db){
 if(authTablesReady)return;
 await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE COLLATE NOCASE,password_hash TEXT NOT NULL,created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)'),
  db.prepare('CREATE TABLE IF NOT EXISTS login_attempts(key TEXT PRIMARY KEY,count INTEGER NOT NULL DEFAULT 0,reset_at INTEGER NOT NULL)')
 ]);
 try{await db.prepare('ALTER TABLE orders ADD COLUMN user_id TEXT').run()}catch{}
 authTablesReady=true;
}
function validateCredentials(username,password,isSignup=false){
 if(typeof username!=='string'||!usernameRe.test(username.trim()))fail('Username must be 3–30 characters (letters, numbers, ., _, -).');
 if(typeof password!=='string'||password.length<8||password.length>128)fail(isSignup?'Password must be 8–128 characters.':'Invalid username or password.',isSignup?400:401);
 if(isSignup&&(!/[a-zA-Z]/.test(password)||!/[0-9]/.test(password)))fail('Password must include at least one letter and one number.');
 return username.trim();
}
async function derivePbkdf2(password,salt){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:100000,hash:'SHA-256'},key,256);
 return new Uint8Array(bits);
}
async function hashPassword(password){
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const hash=await derivePbkdf2(password,salt);
 return 'pbkdf2$100000$'+toB64Url(salt)+'$'+toB64Url(hash);
}
async function verifyPassword(password,stored){
 const parts=String(stored||'').split('$');
 if(parts.length!==4||parts[0]!=='pbkdf2')return false;
 const salt=b64url(parts[2]),expected=b64url(parts[3]);
 const actual=await derivePbkdf2(password,salt);
 if(actual.length!==expected.length)return false;
 let diff=0;for(let i=0;i<actual.length;i++)diff|=actual[i]^expected[i];
 return diff===0;
}
async function signUserSession(user,secret){
 const exp=Math.floor(Date.now()/1000)+604800;
 const payload=toB64Url(new TextEncoder().encode(JSON.stringify({id:user.id,username:user.username,exp})));
 const sig=await crypto.subtle.sign('HMAC',await hmacKey(secret),new TextEncoder().encode(payload));
 return payload+'.'+toB64Url(sig);
}
async function readUserSession(req,env){
 if(!env.SESSION_SECRET)return null;
 const cookie=req.headers.get('cookie')||'';
 const match=cookie.match(/(?:^|;\s*)lp_user=([^;]+)/);
 if(!match)return null;
 const [payloadStr,sigStr]=match[1].split('.');
 if(!payloadStr||!sigStr)return null;
 try{
  const ok=await crypto.subtle.verify('HMAC',await hmacKey(env.SESSION_SECRET),b64url(sigStr),new TextEncoder().encode(payloadStr));
  if(!ok)return null;
  const data=JSON.parse(new TextDecoder().decode(b64url(payloadStr)));
  if(!data?.id||!data?.username||typeof data.exp!=='number'||data.exp<=Math.floor(Date.now()/1000))return null;
  return {id:data.id,username:data.username};
 }catch{return null}
}
function userCookieHeader(value,maxAge,isHttps){
 return 'lp_user='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+maxAge+(isHttps?'; Secure':'');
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
async function checkout(db,b,userId=null){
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
 const writes=[db.prepare('INSERT INTO orders(id,fingerprint,name,address,user_id) VALUES(?,?,?,?,?)').bind(b.key,fingerprint,name,address,userId)];
 for(const {product,size,qty} of items){
  writes.push(db.prepare('INSERT INTO lines VALUES(?,?,?,?,(SELECT price FROM products WHERE id=?),(SELECT name FROM products WHERE id=?))').bind(b.key,product,size,qty,product,product));
 }
 try{await db.batch(writes)}catch(e){const prior=await existing();if(prior)return retry(prior);if(/stock unavailable|constraint/i.test(String(e)))fail('A requested pair is unavailable. Review your bag.',409);throw e}
 return response({id:b.key},201);
}
const htmlEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pageRoutes=new Set(['/','/owner','/track','/login','/signup','/orders','/about','/shipping','/returns','/privacy','/terms','/contact']);
async function renderPage(path,db){
 let html=assets['/index.html'][1];
 if(path==='/'){
  await initialize(db);
  const {results}=await db.prepare('SELECT id,brand,name,color,price,image FROM products ORDER BY rowid').all();
  const ssr='<section class="wrap"><div class="heading"><h2>The lineup.</h2><span class="meta">'+results.length+' styles</span></div><div class="grid">'+results.map(p=>'<a class="card" href="/product/'+htmlEsc(p.id)+'"><img loading="lazy" src="'+htmlEsc(p.image)+'" alt="'+htmlEsc(p.name+' in '+p.color)+'"><span class="meta">'+htmlEsc(p.brand)+'</span><span class="row"><strong>'+htmlEsc(p.name)+'</strong><span class="price">₹'+Number(p.price).toLocaleString('en-IN')+'</span></span><small>'+htmlEsc(p.color)+'</small></a>').join('')+'</div></section>';
  html=html.replace('<main id="main"></main>','<main id="main">'+ssr+'</main>');
 }else if(path.startsWith('/product/')){
  await initialize(db);
  const id=path.slice(9);
  const p=await db.prepare('SELECT id,brand,name,color,price,image FROM products WHERE id=?').bind(id).first();
  if(!p)return null;
  const title=htmlEsc(p.name+' — Last Pair');
  const desc=htmlEsc(p.brand+' '+p.name+' in '+p.color+' for ₹'+Number(p.price).toLocaleString('en-IN')+'. Limited UK 6–11 pairs.');
  html=html.replace('<title>Last Pair — Independent Sneaker Store</title>','<title>'+title+'</title>')
   .replace('content="Independent sneaker store in India. Limited pairs in UK 6–11 with fast dispatch and cash on delivery."','content="'+desc+'"')
   .replace('content="Last Pair — Independent Sneaker Store"','content="'+title+'"')
   .replace('content="/hero.webp"','content="'+htmlEsc(p.image)+'"')
   .replace('<main id="main"></main>','<main id="main"><section class="wrap manage"><div class="product-page"><img src="'+htmlEsc(p.image)+'" alt="'+htmlEsc(p.name)+'"><div><p class="meta">'+htmlEsc(p.brand)+'</p><h2>'+htmlEsc(p.name)+'</h2><p class="price">₹'+Number(p.price).toLocaleString('en-IN')+'</p><p>'+htmlEsc(p.color)+'</p></div></div></section></main>');
 }
 return html;
}
export default {async fetch(req,env){try{
 const u=new URL(req.url),path=u.pathname,db=env.DB;
 if(path==='/robots.txt'){
  return new Response('User-agent: *\nAllow: /\nDisallow: /owner\nDisallow: /api/\nSitemap: '+u.origin+'/sitemap.xml\n',{headers:{...securityHeaders,'Content-Type':'text/plain; charset=utf-8','Cache-Control':'public, max-age=3600'}});
 }
 if(path==='/sitemap.xml'){
  await initialize(db);
  const {results}=await db.prepare('SELECT id FROM products ORDER BY rowid').all();
  const urls=['/','/about','/shipping','/returns','/privacy','/terms','/contact',...results.map(r=>'/product/'+r.id)];
  const xml='<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(p=>'<url><loc>'+htmlEsc(u.origin+p)+'</loc></url>').join('')+'</urlset>';
  return new Response(xml,{headers:{...securityHeaders,'Content-Type':'application/xml; charset=utf-8','Cache-Control':'public, max-age=3600'}});
 }
 if(!path.startsWith('/api/')){
  const asset=assets[path];
  if(asset){
   const isHtml=asset[0].startsWith('text/html');
   return new Response(asset[0]==='image/webp'?Uint8Array.from(atob(asset[1]),c=>c.charCodeAt(0)):asset[1],{headers:{...securityHeaders,'Content-Type':asset[0],'Cache-Control':isHtml?'no-store':'public, max-age=86400'}});
  }
  if(pageRoutes.has(path)||path.startsWith('/product/')){
   const html=await renderPage(path,db);
   if(html!==null)return new Response(html,{headers:{...securityHeaders,'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
  }
  const notFoundHtml=assets['/index.html'][1].replace('<main id="main"></main>','<main id="main"><section class="wrap manage"><h2>Page not found.</h2><p>The page you requested does not exist.</p><a class="cta" href="/">Back to shop</a></section></main>');
  return new Response(notFoundHtml,{status:404,headers:{...securityHeaders,'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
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
  return Response.json({ok:true},{status:200,headers:{...securityHeaders,'Cache-Control':'no-store','Set-Cookie':'lp_owner='+token+'; Path=/; HttpOnly; SameSite=Strict'+secure}});
 }
 if(path==='/api/owner/logout'&&write){
  const secure=u.protocol==='https:'?'; Secure':'';
  return Response.json({ok:true},{status:200,headers:{...securityHeaders,'Cache-Control':'no-store','Set-Cookie':'lp_owner=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'+secure}});
 }
 if(path==='/api/auth/me'&&!write){
  return response({user:await readUserSession(req,env)});
 }
 if(path==='/api/auth/logout'&&write){
  return Response.json({ok:true},{status:200,headers:{...securityHeaders,'Cache-Control':'no-store','Set-Cookie':userCookieHeader('',0,u.protocol==='https:')}});
 }
 if(path==='/api/auth/signup'&&write){
  if(!env.SESSION_SECRET)fail('Authentication is not configured.',500);
  await ensureAuthTables(db);
  const username=validateCredentials(b.username,b.password,true);
  const passwordHash=await hashPassword(b.password);
  const id=crypto.randomUUID();
  try{
   await db.prepare('INSERT INTO users(id,username,password_hash) VALUES(?,?,?)').bind(id,username,passwordHash).run();
  }catch(e){
   if(/unique|constraint/i.test(String(e)))fail('Username is already taken.',409);
   throw e;
  }
  const token=await signUserSession({id,username},env.SESSION_SECRET);
  return Response.json({user:{id,username}},{status:201,headers:{...securityHeaders,'Cache-Control':'no-store','Set-Cookie':userCookieHeader(token,604800,u.protocol==='https:')}});
 }
 if(path==='/api/auth/login'&&write){
  if(!env.SESSION_SECRET)fail('Authentication is not configured.',500);
  await ensureAuthTables(db);
  const username=validateCredentials(b.username,b.password,false);
  const ip=req.headers.get('cf-connecting-ip')||'local';
  const rateKey='login:'+ip+':'+username.toLowerCase();
  const now=Math.floor(Date.now()/1000);
  const attempt=await db.prepare('SELECT count,reset_at FROM login_attempts WHERE key=?').bind(rateKey).first();
  if(attempt&&attempt.reset_at>now&&attempt.count>=5)fail('Too many login attempts. Please try again in 15 minutes.',429);
  const user=await db.prepare('SELECT id,username,password_hash FROM users WHERE username=?').bind(username).first();
  const valid=user?await verifyPassword(b.password,user.password_hash):(await verifyPassword(b.password,'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='),false);
  if(!valid){
   const nextCount=attempt&&attempt.reset_at>now?attempt.count+1:1;
   const nextReset=attempt&&attempt.reset_at>now?attempt.reset_at:now+900;
   await db.prepare('INSERT INTO login_attempts(key,count,reset_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count,reset_at=excluded.reset_at').bind(rateKey,nextCount,nextReset).run();
   fail('Invalid username or password.',401);
  }
  await db.prepare('DELETE FROM login_attempts WHERE key=?').bind(rateKey).run();
  const token=await signUserSession({id:user.id,username:user.username},env.SESSION_SECRET);
  return Response.json({user:{id:user.id,username:user.username}},{status:200,headers:{...securityHeaders,'Cache-Control':'no-store','Set-Cookie':userCookieHeader(token,604800,u.protocol==='https:')}});
 }
 if(path==='/api/catalog'&&!write){
  await initialize(db);
  const [p,s]=await db.batch([db.prepare('SELECT * FROM products ORDER BY rowid'),db.prepare('SELECT * FROM stock ORDER BY size')]);
  return response(p.results.map(v=>({...v,stock:s.results.filter(r=>r.product===v.id)})));
 }
 if(path==='/api/checkout'&&write){
  const user=await readUserSession(req,env);
  if(!user)fail('Please log in first to place an order.',401);
  await ensureAuthTables(db);
  const ip=req.headers.get('cf-connecting-ip')||'local';
  const rateKey='checkout:'+ip;
  const now=Math.floor(Date.now()/1000);
  const attempt=await db.prepare('SELECT count,reset_at FROM login_attempts WHERE key=?').bind(rateKey).first();
  if(attempt&&attempt.reset_at>now&&attempt.count>=10)fail('Too many orders placed. Please try again in a few minutes.',429);
  const res=await checkout(db,b,user.id);
  if(res.status===201){
   const nextCount=attempt&&attempt.reset_at>now?attempt.count+1:1;
   const nextReset=attempt&&attempt.reset_at>now?attempt.reset_at:now+300;
   await db.prepare('INSERT INTO login_attempts(key,count,reset_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count,reset_at=excluded.reset_at').bind(rateKey,nextCount,nextReset).run();
  }
  return res;
 }
 if(path==='/api/orders'&&!write){
  const user=await readUserSession(req,env);
  if(!user)fail('Please log in to view your orders.',401);
  await ensureAuthTables(db);
  return response((await db.prepare("SELECT o.id,o.address,o.status,o.created,SUM(l.qty*l.price) AS total,GROUP_CONCAT(l.name||' UK '||l.size||' × '||l.qty, ', ') AS contents FROM orders o JOIN lines l ON l.order_id=o.id WHERE o.user_id=? GROUP BY o.id ORDER BY o.rowid DESC").bind(user.id).all()).results);
 }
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
