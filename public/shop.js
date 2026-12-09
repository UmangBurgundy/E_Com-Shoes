const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>'₹'+Number(n).toLocaleString('en-IN');
const main=$('#main'),panel=$('#panel'),inside=$('#inside');
let products=[],bag=JSON.parse(localStorage.lpBag||'[]'),pending=JSON.parse(localStorage.lpPending||'null'),noticeTimer,currentUser=null;
const sizes=[6,7,8,9,10,11];
const product=id=>products.find(p=>p.id===id);
function notify(text){clearTimeout(noticeTimer);$('#notice').textContent=text;noticeTimer=setTimeout(()=>$('#notice').textContent='',2500)}
async function api(path,data){
 const res=await fetch('/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
 const text=await res.text();let json={};try{json=text?JSON.parse(text):{}}catch{}
 if(!res.ok)throw Error(json.error||'Request failed (HTTP '+res.status+').');
 if(!text)throw Error('Empty response from API (HTTP '+res.status+').');
 return json;
}
function message(text){const el=panel.open?inside:main;let error=el.querySelector('.error');if(!error){error=document.createElement('p');error.className='error';error.setAttribute('role','alert');el.prepend(error)}error.textContent=text}
function saveBag(){localStorage.lpBag=JSON.stringify(bag);$('#count').textContent=bag.reduce((a,b)=>a+b.qty,0)}
function show(html){inside.innerHTML=html;if(!panel.open)panel.showModal()}
$('#close').onclick=()=>panel.close();
$('#bag').onclick=()=>showBag();
function go(path){history.pushState(null,'',path);route()}
window.onpopstate=()=>route();
function home(){
 main.innerHTML='<section class="hero"><div class="heroCopy"><div class="kicker">Relay / Silver collection</div><h1>VECTOR<br>01<span class="orange">.</span></h1><p>Silver mesh, graphite rubber and a flash of signal orange. Meet the new everyday runner.</p><a class="cta" href="/product/lp1" id="heroShop">Shop Vector 01</a></div><figure><img src="/hero.webp" alt="Silver and signal-orange runner on a vivid orange studio floor"><figcaption>RELAY VECTOR 01</figcaption></figure></section><section id="collection" class="wrap"><div class="heading"><h2>The lineup.</h2><span class="meta" id="results"></span></div><div class="filters"><input type="search" id="q" placeholder="Search styles..." aria-label="Search"><select id="brand" aria-label="Brand"><option value="">All brands</option>'+[...new Set(products.map(p=>p.brand))].map(s=>'<option>'+esc(s)+'</option>').join('')+'</select><select id="size" aria-label="Size"><option value="">All sizes</option>'+sizes.map(s=>'<option value="'+s+'">UK '+s+'</option>').join('')+'</select><select id="price" aria-label="Price"><option value="">All prices</option><option value="5000">Under ₹5,000</option><option value="6000">Under ₹6,000</option></select><select id="sort" aria-label="Sort"><option value="">Featured</option><option value="asc">Price: Low to High</option><option value="desc">Price: High to Low</option></select></div><div class="grid" id="cards"></div></section>';
 function draw(){
  const q=($('#q').value||'').trim().toLowerCase(),sort=$('#sort').value;
  let rows=products.filter(p=>(!q||[p.brand,p.name,p.color].some(v=>v.toLowerCase().includes(q)))&&(!$('#brand').value||p.brand===$('#brand').value)&&(!$('#price').value||p.price<Number($('#price').value))&&(!$('#size').value||p.stock.some(s=>s.size===Number($('#size').value)&&s.qty>0)));
  if(sort==='asc')rows=[...rows].sort((a,b)=>a.price-b.price);
  if(sort==='desc')rows=[...rows].sort((a,b)=>b.price-a.price);
  $('#results').textContent=rows.length+' styles';
  $('#cards').innerHTML=rows.map(p=>'<a class="card" href="/product/'+esc(p.id)+'" data-id="'+esc(p.id)+'"><img loading="lazy" src="'+esc(p.image)+'" alt="'+esc(p.name+' in '+p.color)+'"><span class="meta">'+esc(p.brand)+'</span><span class="row"><strong>'+esc(p.name)+'</strong><span class="price">'+money(p.price)+'</span></span><small>'+esc(p.color)+'</small></a>').join('')||'<p>No styles match these filters.</p>';
  $('#cards').querySelectorAll('a').forEach(a=>a.onclick=e=>{e.preventDefault();go('/product/'+a.dataset.id)});
 }
 $('#heroShop').onclick=e=>{e.preventDefault();go('/product/lp1')};
 $('#q').oninput=draw;
 document.querySelectorAll('.filters select').forEach(el=>el.onchange=draw);
 draw();
}
function productPage(id){
 const p=product(id);
 if(!p){main.innerHTML='<section class="wrap manage"><h2>Style not found.</h2><p>This sneaker may have sold out or moved.</p><a class="cta" href="/">Back to shop</a></section>';return}
 document.title=p.name+' — Last Pair';
 let selected=p.stock.find(s=>s.qty>0)?.size;
 main.innerHTML='<section class="wrap manage"><p><a href="/" id="backShop">← Back to lineup</a></p><div class="product-page"><img src="'+esc(p.image)+'" alt="'+esc(p.name+' in '+p.color)+'"><div><p class="meta">'+esc(p.brand)+'</p><h2>'+esc(p.name)+'</h2><p class="price">'+money(p.price)+'</p><p>'+esc(p.color)+' · Breathable upper, cushioned midsole, and high-traction rubber outsole. Limited UK sizing.</p><p>Choose UK size</p><div class="sizes">'+p.stock.map(s=>'<button data-size="'+s.size+'" aria-pressed="'+(selected===s.size)+'" '+(s.qty?'':'disabled')+'>'+s.size+'</button>').join('')+'</div><p id="availability"></p><button id="add" '+(selected?'':'disabled')+'>Add to bag</button></div></div></section>';
 $('#backShop').onclick=e=>{e.preventDefault();go('/')};
 function select(){main.querySelectorAll('[data-size]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.size)===selected));$('#availability').textContent=selected?p.stock.find(s=>s.size===selected).qty+' available':'Sold out'}
 main.querySelectorAll('[data-size]').forEach(b=>b.onclick=()=>{selected=Number(b.dataset.size);select()});select();
 $('#add').onclick=()=>{const line=bag.find(r=>r.product===p.id&&r.size===selected);
 if((line?.qty||0)>=Math.min(10,p.stock.find(s=>s.size===selected).qty))return message('All available pairs in this size are already in your bag.');
 if(line)line.qty++;else bag.push({product:p.id,size:selected,qty:1});saveBag();notify('Added to cart')};
}
function showBag(){
 const total=bag.reduce((sum,r)=>sum+(product(r.product)?.price||0)*r.qty,0);
 const checkoutHtml=currentUser
  ?'<p>Cash on delivery · Free shipping across India.</p><form id="checkout"><label>Recipient<input name="name" maxlength="70" required></label><label>Delivery address<textarea name="address" maxlength="200" required></textarea></label><label>PIN code<input name="pincode" pattern="[1-9][0-9]{5}" maxlength="6" inputmode="numeric" placeholder="6-digit PIN code" required></label><button>Place order · Cash on delivery</button></form>'
  :'<p class="error" role="alert">Please log in first to place an order.</p><a class="cta" href="/login">Log in to place order</a>';
 show('<h2>Your bag</h2>'+bag.map((r,i)=>'<div class="summary"><strong>'+esc(product(r.product)?.name)+'</strong><p>UK '+Number(r.size)+' · '+money((product(r.product)?.price||0)*r.qty)+'</p><div class="qtyrow"><button class="light" aria-label="Decrease quantity" data-dec="'+i+'">−</button><span>Qty '+Number(r.qty)+'</span><button class="light" aria-label="Increase quantity" data-inc="'+i+'">+</button><button class="light" data-remove="'+i+'">Remove</button></div></div>').join('')+(bag.length?'<div class="row"><b>Total</b><b>'+money(total)+'</b></div>'+checkoutHtml:'<p>Your bag is empty.</p><a href="/#collection" id="browse">Browse sneakers</a>'));
 inside.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{bag.splice(Number(b.dataset.remove),1);saveBag();showBag()});
 inside.querySelectorAll('[data-dec]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.dec);if(bag[i].qty>1)bag[i].qty--;else bag.splice(i,1);saveBag();showBag()});
 inside.querySelectorAll('[data-inc]').forEach(b=>b.onclick=()=>{const r=bag[Number(b.dataset.inc)],avail=product(r.product)?.stock.find(s=>s.size===r.size)?.qty||0;if(r.qty>=Math.min(10,avail))return message('Maximum available quantity reached.');r.qty++;saveBag();showBag()});
 if(!bag.length){$('#browse').onclick=()=>panel.close();return}
 if(!currentUser)return;
 const form=$('#checkout');if(pending){form.elements.name.value=pending.name;form.elements.address.value=pending.rawAddress||pending.address;if(pending.pincode)form.elements.pincode.value=pending.pincode}
 form.onsubmit=async e=>{e.preventDefault();const raw=Object.fromEntries(new FormData(form));
 if(!/^[1-9][0-9]{5}$/.test(raw.pincode))return message('Enter a valid 6-digit Indian PIN code.');
 const info={name:raw.name,address:raw.address.trim()+' — PIN '+raw.pincode};
 const payload=JSON.stringify({...info,items:bag});
 if(pending?.payload!==payload){pending={...info,rawAddress:raw.address,pincode:raw.pincode,payload,key:crypto.randomUUID()};localStorage.lpPending=JSON.stringify(pending)}
 form.querySelector('button').disabled=true;
 try{const data=await api('checkout',{...info,items:bag,key:pending.key});bag=[];saveBag();pending=null;delete localStorage.lpPending;localStorage.lpOrder=data.id;panel.close();go('/track#'+data.id)}
 catch(err){message(err.message);form.querySelector('button').disabled=false;products=await api('catalog')}};
}
async function track(){
 const id=location.hash.slice(1)||localStorage.lpOrder;
 main.innerHTML='<section class="wrap manage"><h2>Track your order.</h2><p>Open your private order link or enter the order reference.</p><form id="lookup"><label>Order reference<input name="id" required></label><button>Find order</button></form><div id="receipt"></div></section>';
 $('#lookup').onsubmit=e=>{e.preventDefault();location.hash=$('#lookup').elements.id.value.trim();track()};
 if(!id)return;$('#lookup').elements.id.value=id;
 const order=await api('track?id='+encodeURIComponent(id));
 const steps=order.status==='Cancelled'?['Placed','Cancelled']:['Placed','Packed','Shipped','Delivered'];
 const idx=steps.indexOf(order.status);
 const timeline='<div class="timeline">'+steps.map((s,i)=>'<span class="'+(i<=idx?'active':'')+'">'+esc(s)+'</span>').join('')+'</div>';
 $('#receipt').innerHTML='<div class="box"><p class="meta">Order status</p><h3>'+esc(order.status)+'</h3>'+timeline+order.items.map(i=>'<div>'+esc(i.name)+' · UK '+i.size+' × '+i.qty+' · '+money(i.price*i.qty)+'</div>').join('')+'<b>Cash on delivery · '+money(order.items.reduce((v,i)=>v+i.qty*i.price,0))+'</b><a href="/track#'+esc(id)+'">Private tracking link</a></div>';
}
async function ordersPage(){
 if(!currentUser){go('/login');return}
 const rows=await api('orders');
 main.innerHTML='<section class="wrap manage"><p class="meta">Account</p><h2>Your orders.</h2>'+(rows.length?rows.map(o=>'<div class="box"><strong>'+money(o.total)+' · '+esc(o.status)+'</strong><span>'+esc(o.contents)+'</span><span>'+esc(o.address)+'</span><a href="/track#'+esc(o.id)+'">Track order</a></div>').join(''):'<p>You have not placed any orders yet.</p><a class="cta" href="/">Browse sneakers</a>')+'</section>';
}
const policies={
 '/about':['About Last Pair','Last Pair is an independent sneaker store in India curating limited-run silhouettes in UK sizes 6 to 11. Every pair is inspected before dispatch and reserved atomically at checkout so your size is never oversold.'],
 '/shipping':['Shipping Policy','Orders across India ship within 1–2 business days via tracked surface or air courier. Delivery typically takes 3–6 business days depending on your PIN code. Cash on delivery is available nationwide at no extra fee.'],
 '/returns':['Returns & Exchanges','Unworn pairs in original packaging with tags intact can be returned or exchanged within 7 days of delivery. Contact us with your order reference ID to initiate a pickup.'],
 '/privacy':['Privacy Policy','We collect only the username, delivery recipient, address, and PIN code required to process and deliver your order. Passwords are salted and hashed with PBKDF2-SHA256, and sessions use HttpOnly signed cookies.'],
 '/terms':['Terms of Service','All prices are listed in Indian Rupees (₹). Orders are subject to stock availability at checkout. Cash-on-delivery orders may be cancelled prior to shipping.'],
 '/contact':['Contact Us','Need help with sizing, an order, or a return? Reach us at support@lastpair.example with your order reference ID, Monday to Saturday, 10:00 AM – 6:00 PM IST.']
};
function policyPage(path){
 const [title,body]=policies[path];
 main.innerHTML='<section class="wrap manage"><p class="meta">Store information</p><h2>'+esc(title)+'.</h2><div class="box"><p>'+esc(body)+'</p></div><a href="/">← Back to shop</a></section>';
}
async function owner(){
 let orders;
 try{orders=await api('owner/orders')}catch{
  main.innerHTML='<section class="wrap manage"><p class="meta">Store management</p><h2>Owner sign in.</h2><form class="box" id="login"><label>Passcode<input type="password" name="passcode" required autocomplete="current-password"></label><button>Unlock dashboard</button></form></section>';
  $('#login').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;form.querySelector('button').disabled=true;try{await api('owner/login',{passcode:form.elements.passcode.value});await owner()}catch(err){message(err.message);form.querySelector('button').disabled=false}};
  return;
 }
 main.innerHTML='<section class="wrap manage"><div class="heading"><div><p class="meta">Store management</p><h2>Owner dashboard.</h2></div><button class="light" id="ownerLogout">Lock dashboard</button></div><h3>Orders</h3><div id="orders"></div><h3>Products & inventory</h3><select id="edit"><option value="">Create a product</option>'+products.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name+' · '+p.color)+'</option>').join('')+'</select><div id="editor"></div></section>';
 $('#ownerLogout').onclick=async()=>{await api('owner/logout',{});await owner()};
 $('#orders').innerHTML=orders.map(o=>'<div class="box"><strong>'+esc(o.name)+' · '+money(o.total)+'</strong><span>'+esc(o.contents)+'</span><span>'+esc(o.address)+'</span><b>'+esc(o.status)+'</b><div class="row">'+({Placed:['Packed','Cancelled'],Packed:['Shipped','Cancelled'],Shipped:['Delivered']}[o.status]||[]).map(s=>'<button data-id="'+o.id+'" data-status="'+s+'">Mark '+s.toLowerCase()+'</button>').join('')+'</div></div>').join('')||'<p>No orders yet.</p>';
 document.querySelectorAll('[data-status]').forEach(el=>el.onclick=async()=>{try{el.disabled=true;await api('owner/status',{id:el.dataset.id,status:el.dataset.status});await start()}catch(e){message(e.message)}});
 function edit(){const p=product($('#edit').value)||{};$('#editor').innerHTML='<form class="box" id="product">'+['brand','name','color','price','image'].map(k=>'<label>'+({brand:'Brand',name:'Model',color:'Colourway',price:'Price in rupees',image:'Product photo URL'}[k])+'<input required name="'+k+'" value="'+esc(p[k])+'" '+(k==='price'?'type="number" min="1"':'')+'></label>').join('')+'<p>Stock adjustments by UK size. Enter positive numbers to add pairs or negative numbers to remove them.</p><div class="stockfields">'+sizes.map(s=>'<label>UK '+s+' · '+(p.stock?.find(v=>v.size===s)?.qty||0)+' left<input name="s'+s+'" value="0" type="number" min="-999" max="999" required></label>').join('')+'</div><button>Save product</button></form>';
 $('#product').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;const data=Object.fromEntries(new FormData(form));try{form.querySelector('button').disabled=true;await api('owner/product',{...data,id:p.id,price:Number(data.price),adjust:Object.fromEntries(sizes.map(s=>[s,Number(data['s'+s])]))});await start();notify('Product saved')}catch(err){message(err.message);form.querySelector('button').disabled=false}}}
 $('#edit').onchange=edit;edit();
}
function renderNav(){
 const link=$('#authLink');
 let ordersLink=$('#ordersLink');
 if(currentUser){
  if(!ordersLink){ordersLink=document.createElement('a');ordersLink.id='ordersLink';ordersLink.href='/orders';ordersLink.textContent='My orders';link.before(ordersLink)}
  link.textContent=currentUser.username+' · Log out';link.href='#logout';link.onclick=async e=>{e.preventDefault();await api('auth/logout',{});currentUser=null;renderNav();notify('Signed out');if(['/login','/signup','/orders'].includes(location.pathname))go('/')};
 }else{
  if(ordersLink)ordersLink.remove();
  link.textContent='Log in';link.href='/login';link.onclick=null;
 }
}
function authPage(isSignup){
 if(currentUser){main.innerHTML='<section class="wrap manage"><p class="meta">Account</p><h2>Signed in as '+esc(currentUser.username)+'.</h2><a class="cta" href="/orders">View my orders</a> <button class="light" id="logoutBtn">Log out</button></section>';$('#logoutBtn').onclick=async()=>{await api('auth/logout',{});currentUser=null;renderNav();authPage(false)};return}
 main.innerHTML='<section class="wrap manage"><p class="meta">Account</p><h2>'+(isSignup?'Create account.':'Sign in.')+'</h2><form class="box" id="authForm"><label>Username<input name="username" minlength="3" maxlength="30" pattern="[a-zA-Z0-9._-]+" required autocomplete="username"></label><label>Password<input type="password" name="password" minlength="8" maxlength="128" required autocomplete="'+(isSignup?'new-password':'current-password')+'"></label>'+(isSignup?'<label>Confirm password<input type="password" name="confirm" minlength="8" maxlength="128" required autocomplete="new-password"></label><small class="sub">Use 8–128 characters with at least one letter and one number.</small>':'')+'<button>'+(isSignup?'Create account':'Sign in')+'</button></form><p>'+(isSignup?'Already have an account? <a href="/login">Sign in</a>':'New here? <a href="/signup">Create an account</a>')+'</p></section>';
 $('#authForm').onsubmit=async e=>{
  e.preventDefault();const form=e.currentTarget,d=Object.fromEntries(new FormData(form));
  if(isSignup&&d.password!==d.confirm)return message('Passwords do not match.');
  form.querySelector('button').disabled=true;
  try{const res=await api(isSignup?'auth/signup':'auth/login',{username:d.username,password:d.password});currentUser=res.user;renderNav();notify(isSignup?'Account created':'Signed in');go('/')}
  catch(err){message(err.message);form.querySelector('button').disabled=false}
 };
}
async function route(){
 const p=location.pathname;
 if(p==='/owner')await owner();
 else if(p==='/track')await track();
 else if(p==='/orders')await ordersPage();
 else if(p==='/login')authPage(false);
 else if(p==='/signup')authPage(true);
 else if(p.startsWith('/product/'))productPage(p.slice(9));
 else if(policies[p])policyPage(p);
 else home();
}
async function start(){try{const [cat,me]=await Promise.all([api('catalog'),api('auth/me').catch(()=>({user:null}))]);products=cat;currentUser=me.user;renderNav();saveBag();await route()}catch(e){message(e.message)}}
start();
