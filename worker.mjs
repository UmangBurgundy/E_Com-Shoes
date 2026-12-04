function response(value,status=200){return Response.json(value,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}})}
function fail(message,status=400){throw Object.assign(new Error(message),{status})}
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
  if(!asset)return new Response('Not found',{status:404});
  return new Response(asset[0]==='image/webp'?Uint8Array.from(atob(asset[1]),c=>c.charCodeAt(0)):asset[1],{headers:{'Content-Type':asset[0],'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
 }
 if(path.startsWith('/api/owner')&&(!req.headers.get('oai-authenticated-user-id')||(env.OWNER_EMAIL&&env.OWNER_EMAIL.toLowerCase()!==req.headers.get('oai-authenticated-user-email')?.toLowerCase())))fail('Owner access required.',403);
 const write=req.method==='POST';
 if(write&&req.headers.get('origin')!==u.origin)fail('Invalid origin.',403);
 if(write&&!req.headers.get('content-type')?.startsWith('application/json'))fail('Expected JSON.',415);
 const b=write?await req.json():{};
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
