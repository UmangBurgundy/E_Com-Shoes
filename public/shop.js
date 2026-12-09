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
function home(){
 main.innerHTML='<section class="hero"><div class="heroCopy"><div class="kicker">Relay / Silver collection</div><h1>VECTOR<br>01<span class="orange">.</span></h1><p>Silver mesh, graphite rubber and a flash of signal orange. Meet the new everyday runner.</p><button class="cta" id="heroShop">Shop Vector 01</button></div><figure><img src="/hero.webp" alt="Silver and signal-orange runner on a vivid orange studio floor"><figcaption>RELAY VECTOR 01</figcaption></figure></section><section id="collection" class="wrap"><div class="heading"><h2>The lineup.</h2><span class="meta" id="results"></span></div><div class="filters"><select id="brand" aria-label="Brand"><option value="">All brands</option>'+[...new Set(products.map(p=>p.brand))].map(s=>'<option>'+esc(s)+'</option>').join('')+'</select><select id="size" aria-label="Size"><option value="">All sizes</option>'+sizes.map(s=>'<option value="'+s+'">UK '+s+'</option>').join('')+'</select><select id="price" aria-label="Price"><option value="">All prices</option><option value="5000">Under ₹5,000</option><option value="6000">Under ₹6,000</option></select></div><div class="grid" id="cards"></div></section>';
 function draw(){const rows=products.filter(p=>(!$('#brand').value||p.brand===$('#brand').value)&&(!$('#price').value||p.price<Number($('#price').value))&&(!$('#size').value||p.stock.some(s=>s.size===Number($('#size').value)&&s.qty>0)));
 $('#results').textContent=rows.length+' styles';$('#cards').innerHTML=rows.map(p=>'<button class="card" data-id="'+esc(p.id)+'"><img loading="lazy" src="'+esc(p.image)+'" alt="'+esc(p.name+' in '+p.color)+'"><span class="meta">'+esc(p.brand)+'</span><span class="row"><strong>'+esc(p.name)+'</strong><span class="price">'+money(p.price)+'</span></span><small>'+esc(p.color)+'</small></button>').join('')||'<p>No styles match these filters.</p>';
 $('#cards').querySelectorAll('button').forEach(b=>b.onclick=()=>detail(product(b.dataset.id)))}
 $('#heroShop').onclick=()=>detail(product('lp1'));document.querySelectorAll('.filters select').forEach(el=>el.onchange=draw);draw();
}
function detail(p){
 let selected=p.stock.find(s=>s.qty>0)?.size;
 show('<section class="detail"><img src="'+esc(p.image)+'" alt="'+esc(p.name)+'"><p class="meta">'+esc(p.brand)+'</p><h2>'+esc(p.name)+'</h2><p>'+esc(p.color)+' · '+money(p.price)+'</p><p>Choose UK size</p><div class="sizes">'+p.stock.map(s=>'<button data-size="'+s.size+'" aria-pressed="'+(selected===s.size)+'" '+(s.qty?'':'disabled')+'>'+s.size+'</button>').join('')+'</div><p id="availability"></p><button id="add" '+(selected?'':'disabled')+'>Add to bag</button></section>');
 function select(){inside.querySelectorAll('[data-size]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.size)===selected));$('#availability').textContent=selected?p.stock.find(s=>s.size===selected).qty+' available':'Sold out'}
 inside.querySelectorAll('[data-size]').forEach(b=>b.onclick=()=>{selected=Number(b.dataset.size);select()});select();
 $('#add').onclick=()=>{const line=bag.find(r=>r.product===p.id&&r.size===selected);
 if((line?.qty||0)>=Math.min(10,p.stock.find(s=>s.size===selected).qty))return message('All available pairs in this size are already in your bag.');
 if(line)line.qty++;else bag.push({product:p.id,size:selected,qty:1});saveBag();panel.close();notify('Added to cart')};
}
function showBag(){
 const total=bag.reduce((sum,r)=>sum+(product(r.product)?.price||0)*r.qty,0);
 const checkoutHtml=currentUser
  ?'<p>Demo orders only. Use sample delivery details.</p><form id="checkout"><label>Recipient<input name="name" maxlength="70" required></label><label>Delivery address<textarea name="address" maxlength="250" required></textarea></label><button>Place demo order · Cash on delivery</button></form>'
  :'<p class="error" role="alert">Please log in first to place an order.</p><a class="cta" href="/login">Log in to place order</a>';
 show('<h2>Your bag</h2>'+bag.map((r,i)=>'<div class="summary"><strong>'+esc(product(r.product)?.name)+'</strong><p>UK '+Number(r.size)+' · Qty '+Number(r.qty)+' · '+money(product(r.product)?.price*r.qty)+'</p><button class="light" data-remove="'+i+'">Remove</button></div>').join('')+(bag.length?'<div class="row"><b>Total</b><b>'+money(total)+'</b></div>'+checkoutHtml:'<p>Your bag is empty.</p><a href="/#collection" id="browse">Browse sneakers</a>'));
 inside.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{bag.splice(Number(b.dataset.remove),1);saveBag();showBag()});
 if(!bag.length){$('#browse').onclick=()=>panel.close();return}
 if(!currentUser)return;
 const form=$('#checkout');if(pending){form.elements.name.value=pending.name;form.elements.address.value=pending.address}
 form.onsubmit=async e=>{e.preventDefault();const info=Object.fromEntries(new FormData(form)),payload=JSON.stringify({...info,items:bag});
 if(pending?.payload!==payload){pending={...info,payload,key:crypto.randomUUID()};localStorage.lpPending=JSON.stringify(pending)}
 form.querySelector('button').disabled=true;
 try{const data=await api('checkout',{...info,items:bag,key:pending.key});bag=[];saveBag();pending=null;delete localStorage.lpPending;localStorage.lpOrder=data.id;location.href='/track#'+data.id}
 catch(err){message(err.message);form.querySelector('button').disabled=false;products=await api('catalog')}};
}
async function track(){
 const id=location.hash.slice(1)||localStorage.lpOrder;
 main.innerHTML='<section class="wrap manage"><h2>Track your order.</h2><p>Open your private order link or enter the order reference.</p><form id="lookup"><label>Order reference<input name="id" required></label><button>Find order</button></form><div id="receipt"></div></section>';
 $('#lookup').onsubmit=e=>{e.preventDefault();location.hash=$('#lookup').elements.id.value.trim();track()};
 if(!id)return;$('#lookup').elements.id.value=id;
 const order=await api('track?id='+encodeURIComponent(id));$('#receipt').innerHTML='<div class="box"><p class="meta">Order status</p><h3>'+esc(order.status)+'</h3>'+order.items.map(i=>'<div>'+esc(i.name)+' · UK '+i.size+' × '+i.qty+' · '+money(i.price*i.qty)+'</div>').join('')+'<b>Cash on delivery · '+money(order.items.reduce((v,i)=>v+i.qty*i.price,0))+'</b><a href="/track#'+esc(id)+'">Private tracking link</a></div>';
}
async function owner(){
 let orders;
 try{orders=await api('owner/orders')}catch{
  main.innerHTML='<section class="wrap manage"><p class="meta">Store management</p><h2>Owner sign in.</h2><form class="box" id="login"><label>Passcode<input type="password" name="passcode" required autocomplete="current-password"></label><button>Unlock dashboard</button></form></section>';
  $('#login').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;form.querySelector('button').disabled=true;try{await api('owner/login',{passcode:form.elements.passcode.value});await owner()}catch(err){message(err.message);form.querySelector('button').disabled=false}};
  return;
 }
 main.innerHTML='<section class="wrap manage"><p class="meta">Store management</p><h2>Owner dashboard.</h2><h3>Orders</h3><div id="orders"></div><h3>Products & inventory</h3><select id="edit"><option value="">Create a product</option>'+products.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name+' · '+p.color)+'</option>').join('')+'</select><div id="editor"></div></section>';
 $('#orders').innerHTML=orders.map(o=>'<div class="box"><strong>'+esc(o.name)+' · '+money(o.total)+'</strong><span>'+esc(o.contents)+'</span><span>'+esc(o.address)+'</span><b>'+esc(o.status)+'</b><div class="row">'+({Placed:['Packed','Cancelled'],Packed:['Shipped','Cancelled'],Shipped:['Delivered']}[o.status]||[]).map(s=>'<button data-id="'+o.id+'" data-status="'+s+'">Mark '+s.toLowerCase()+'</button>').join('')+'</div></div>').join('')||'<p>No orders yet.</p>';
 document.querySelectorAll('[data-status]').forEach(el=>el.onclick=async()=>{try{el.disabled=true;await api('owner/status',{id:el.dataset.id,status:el.dataset.status});await start()}catch(e){message(e.message)}});
 function edit(){const p=product($('#edit').value)||{};$('#editor').innerHTML='<form class="box" id="product">'+['brand','name','color','price','image'].map(k=>'<label>'+({brand:'Brand',name:'Model',color:'Colourway',price:'Price in rupees',image:'Product photo URL'}[k])+'<input required name="'+k+'" value="'+esc(p[k])+'" '+(k==='price'?'type="number" min="1"':'')+'></label>').join('')+'<p>Stock adjustments by UK size. Enter positive numbers to add pairs or negative numbers to remove them.</p><div class="stockfields">'+sizes.map(s=>'<label>UK '+s+' · '+(p.stock?.find(v=>v.size===s)?.qty||0)+' left<input name="s'+s+'" value="0" type="number" min="-999" max="999" required></label>').join('')+'</div><button>Save product</button></form>';
 $('#product').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;const data=Object.fromEntries(new FormData(form));try{form.querySelector('button').disabled=true;await api('owner/product',{...data,id:p.id,price:Number(data.price),adjust:Object.fromEntries(sizes.map(s=>[s,Number(data['s'+s])]))});await start();$('#notice').textContent='Product saved';setTimeout(()=>$('#notice').textContent='',2500)}catch(err){message(err.message);form.querySelector('button').disabled=false}}}
 $('#edit').onchange=edit;edit();
}
function renderNav(){
 const link=$('#authLink');
 if(!link)return;
 if(currentUser){link.textContent=currentUser.username+' · Log out';link.href='#logout';link.onclick=async e=>{e.preventDefault();await api('auth/logout',{});currentUser=null;renderNav();notify('Signed out');if(location.pathname==='/login'||location.pathname==='/signup')location.href='/'}}
 else{link.textContent='Log in';link.href='/login';link.onclick=null}
}
function authPage(isSignup){
 if(currentUser){main.innerHTML='<section class="wrap manage"><p class="meta">Account</p><h2>Signed in as '+esc(currentUser.username)+'.</h2><button id="logoutBtn">Log out</button></section>';$('#logoutBtn').onclick=async()=>{await api('auth/logout',{});currentUser=null;renderNav();authPage(false)};return}
 main.innerHTML='<section class="wrap manage"><p class="meta">Account</p><h2>'+(isSignup?'Create account.':'Sign in.')+'</h2><form class="box" id="authForm"><label>Username<input name="username" minlength="3" maxlength="30" pattern="[a-zA-Z0-9._-]+" required autocomplete="username"></label><label>Password<input type="password" name="password" minlength="8" maxlength="128" required autocomplete="'+(isSignup?'new-password':'current-password')+'"></label>'+(isSignup?'<label>Confirm password<input type="password" name="confirm" minlength="8" maxlength="128" required autocomplete="new-password"></label><small class="sub">Use 8–128 characters with at least one letter and one number.</small>':'')+'<button>'+(isSignup?'Create account':'Sign in')+'</button></form><p>'+(isSignup?'Already have an account? <a href="/login">Sign in</a>':'New here? <a href="/signup">Create an account</a>')+'</p></section>';
 $('#authForm').onsubmit=async e=>{
  e.preventDefault();const form=e.currentTarget,d=Object.fromEntries(new FormData(form));
  if(isSignup&&d.password!==d.confirm)return message('Passwords do not match.');
  form.querySelector('button').disabled=true;
  try{const res=await api(isSignup?'auth/signup':'auth/login',{username:d.username,password:d.password});currentUser=res.user;renderNav();notify(isSignup?'Account created':'Signed in');location.href='/'}
  catch(err){message(err.message);form.querySelector('button').disabled=false}
 };
}
async function start(){try{const [cat,me]=await Promise.all([api('catalog'),api('auth/me').catch(()=>({user:null}))]);products=cat;currentUser=me.user;renderNav();saveBag();if(location.pathname==='/owner')await owner();else if(location.pathname==='/track')await track();else if(location.pathname==='/login')authPage(false);else if(location.pathname==='/signup')authPage(true);else home()}catch(e){message(e.message)}}
start();
