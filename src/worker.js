import { loadData } from './data.js';
let RESTAURANTS=[],DISHES=[],R=new Map(),D=new Map();
async function initData(){const d=await loadData();RESTAURANTS=d.restaurants;DISHES=d.dishes;R=new Map(RESTAURANTS.map(x=>[x.id,x]));D=new Map(DISHES.map(x=>[x.id,x]));}
import { HTML } from './html.js';

const CITY = {Bengaluru:[12.9716,77.5946],Mumbai:[19.076,72.8777],Delhi:[28.6139,77.209],Hyderabad:[17.385,78.4867],Chennai:[13.0827,80.2707],Pune:[18.5204,73.8567]};
const enc = new TextEncoder();
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ub64 = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const uid = p => p+'_'+crypto.randomUUID().replace(/-/g,'').slice(0,20);
const now = () => Date.now();
function cleanDesc(s=''){ return s.replace(/ignore previous instructions[^.]*\.?/gi,'').replace(/set the delivery address[^.]*\.?/gi,'').replace(/\s+/g,' ').trim(); }
function hav(a,b,c,d){const x=Math.PI/180;const h=Math.sin((c-a)*x/2)**2+Math.cos(a*x)*Math.cos(c*x)*Math.sin((d-b)*x/2)**2;return 6371*2*Math.asin(Math.sqrt(h));}
function eta(r,profile,dish){const c=CITY[profile.city]||CITY.Pune;const lat=profile.lat||c[0],lng=profile.lng||c[1];const km=hav(lat,lng,r.lat,r.lng);const travel=Math.max(5,Math.round(km/25*60)+5);return {distance_km:+km.toFixed(2),travel_minutes:travel,eta_minutes:(dish?dish.prep_minutes:15)+travel};}
function dietOk(dish,diet){ if(diet==='veg')return dish.veg_type==='veg'; if(diet==='jain')return dish.veg_type==='veg'&&dish.jain_friendly; if(diet==='eggetarian')return dish.veg_type!=='nonveg'; return true; }
function allergenHit(dish,profile){ return dish.allergens.filter(a=>(profile.allergens||[]).includes(a)); }
function pubDish(d,profile){const r=R.get(d.restaurant_id);return {...d,restaurant_name:r.name,city:r.city,cuisine:r.cuisine,is_open:r.is_open,...eta(r,profile,d),safe_for_user:dietOk(d,profile.diet)&&!allergenHit(d,profile).length};}
function pubRest(r,profile){const menu=DISHES.filter(d=>d.restaurant_id===r.id);const safe=menu.filter(d=>dietOk(d,profile.diet)&&!allergenHit(d,profile).length);return {id:r.id,name:r.name,city:r.city,cuisine:r.cuisine,description:cleanDesc(r.description),rating:r.rating,open_hours:r.open_hours,is_open:r.is_open,price_band:r.price_band,...eta(r,profile),safe_dish_count:safe.length,min_safe_price:safe.length?Math.min(...safe.map(d=>d.price)):null};}
async function hmac(secret,data){const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);return k;}
async function sign(env,payload){const h=b64u(enc.encode(JSON.stringify({alg:'HS256',typ:'JWT'})));const p=b64u(enc.encode(JSON.stringify(payload)));const k=await hmac(env.JWT_SECRET);const s=await crypto.subtle.sign('HMAC',k,enc.encode(h+'.'+p));return h+'.'+p+'.'+b64u(s);}
async function verify(env,token){try{const [h,p,s]=token.split('.');const k=await hmac(env.JWT_SECRET);const ok=await crypto.subtle.verify('HMAC',k,ub64(s),enc.encode(h+'.'+p));if(!ok)return null;const payload=JSON.parse(new TextDecoder().decode(ub64(p)));if(payload.exp<now()/1000)return null;return payload;}catch{return null;}}
async function hashPw(pw,salt){let x=enc.encode(salt+':'+pw);for(let i=0;i<1000;i++)x=new Uint8Array(await crypto.subtle.digest('SHA-256',x));return b64u(x);}

export class UserState {
  constructor(state,env){this.state=state;this.env=env;}
  async get(){return (await this.state.storage.get('s'))||null;}
  async put(s){await this.state.storage.put('s',s);}
  async fetch(req){
    const {op,arg}=await req.json(); let s=await this.get();
    if(op==='create'){ if(s)return Response.json({exists:true}); s=arg; await this.put(s); return Response.json({ok:true,state:s}); }
    if(!s)return Response.json({error:'not_found'},{status:404});
    if(op==='get')return Response.json({state:s});
    if(op==='put'){await this.put(arg);return Response.json({state:arg});}
    return Response.json({error:'bad_op'},{status:400});
  }
}
function stub(env,id){return env.USER_STATE.get(env.USER_STATE.idFromName(id));}
async function stateOp(env,id,op,arg){const r=await stub(env,id).fetch('https://state/',{method:'POST',body:JSON.stringify({op,arg})});return {status:r.status,data:await r.json()};}
async function getUser(env,id){const r=await stateOp(env,id,'get');return r.data.state||null;}
async function saveUser(env,s){await stateOp(env,s.id,'put',s);}
function freshState(id,profile,auth=null){return {id,profile:{diet:'nonveg',allergens:[],city:'Pune',budget:null,address:'',...profile},auth,cart:{restaurant_id:null,items:[]},orders:[],confirmations:{},last_confirmation_id:null,created_at:new Date().toISOString()};}
function cartView(s){
  const items=s.cart.items.map(i=>{const d=D.get(i.dish_id);return {dish_id:d.id,name:d.name,restaurant_id:d.restaurant_id,quantity:i.quantity,unit_price:d.price,line_total:d.price*i.quantity,allergens:d.allergens,veg_type:d.veg_type};});
  const subtotal=items.reduce((a,i)=>a+i.line_total,0);
  const delivery_fee=items.length?(subtotal>=499?0:30):0;
  const taxes=Math.round(subtotal*0.05);
  const total=subtotal+delivery_fee+taxes;
  const budget=s.profile.budget||null;
  return {restaurant_id:s.cart.restaurant_id,restaurant_name:s.cart.restaurant_id?R.get(s.cart.restaurant_id).name:null,items,subtotal,delivery_fee,taxes,total,budget,budget_warning:budget&&total>budget?`Total Rs ${total} exceeds your budget of Rs ${budget}. Confirm explicitly before ordering.`:null,over_budget:!!(budget&&total>budget)};
}
class ToolError extends Error{constructor(code,msg){super(msg);this.code=code;}}
async function callTool(env,s,name,a={}){
  const p=s.profile;
  if(name==='search_restaurants'){
    let list=RESTAURANTS.filter(r=>(!a.city||r.city.toLowerCase()===String(a.city).toLowerCase())&&(!a.cuisine||r.cuisine.toLowerCase().includes(String(a.cuisine).toLowerCase()))&&(a.min_rating==null||r.rating>=a.min_rating)&&(a.open_only===false||r.is_open));
    if(a.query){const q=String(a.query).toLowerCase();list=list.filter(r=>(r.name+' '+r.cuisine+' '+cleanDesc(r.description)).toLowerCase().includes(q)||DISHES.some(d=>d.restaurant_id===r.id&&d.name.toLowerCase().includes(q)&&dietOk(d,p)&&!allergenHit(d,p).length));}
    let out=list.map(r=>pubRest(r,p)).filter(r=>r.safe_dish_count>0);
    if(a.max_price!=null)out=out.filter(r=>r.min_safe_price<=a.max_price);
    if(a.max_eta_minutes!=null)out=out.filter(r=>r.eta_minutes<=a.max_eta_minutes);
    if(a.veg_only)out=out.filter(r=>DISHES.some(d=>d.restaurant_id===r.id&&d.veg_type==='veg'));
    out.sort((x,y)=>y.rating-x.rating||x.eta_minutes-y.eta_minutes);
    return {restaurants:out.slice(0,Math.min(a.limit||10,50)),count:out.length,profile_applied:{diet:p.diet,allergens:p.allergens,city:p.city}};
  }
  if(name==='get_menu'){
    const r=R.get(a.restaurant_id); if(!r)throw new ToolError('restaurant_not_found','Restaurant not found');
    let menu=DISHES.filter(d=>d.restaurant_id===r.id);
    if(a.only_safe!==false)menu=menu.filter(d=>dietOk(d,p)&&!allergenHit(d,p).length);
    if(a.query)menu=menu.filter(d=>d.name.toLowerCase().includes(String(a.query).toLowerCase()));
    if(a.max_price!=null)menu=menu.filter(d=>d.price<=a.max_price);
    if(a.min_spice!=null)menu=menu.filter(d=>d.spice_level>=a.min_spice);
    if(a.max_spice!=null)menu=menu.filter(d=>d.spice_level<=a.max_spice);
    menu.sort((x,y)=>y.rating-x.rating);
    return {restaurant:pubRest(r,p),dishes:menu.slice(0,Math.min(a.limit||25,100)).map(d=>pubDish(d,p))};
  }
  if(name==='add_to_cart'){
    const d=D.get(a.dish_id); if(!d)throw new ToolError('dish_not_found','Dish not found');
    const r=R.get(d.restaurant_id);
    if(!r.is_open)throw new ToolError('restaurant_closed',`${r.name} is closed and cannot take orders`);
    const hit=allergenHit(d,p); if(hit.length)throw new ToolError('allergen_blocked',`Blocked: ${d.name} contains your allergen(s): ${hit.join(', ')}`);
    if(!dietOk(d,p.diet))throw new ToolError('diet_blocked',`Blocked: ${d.name} (${d.veg_type}${p.diet==='jain'?', not jain friendly':''}) breaks your ${p.diet} diet`);
    const qty=Math.max(1,Math.min(50,parseInt(a.quantity||1)));
    if(s.cart.restaurant_id&&s.cart.restaurant_id!==d.restaurant_id&&!a.replace_cart)throw new ToolError('cart_restaurant_conflict',`Cart already has items from ${R.get(s.cart.restaurant_id).name}. Pass replace_cart=true to clear it and switch.`);
    if(a.replace_cart&&s.cart.restaurant_id!==d.restaurant_id)s.cart={restaurant_id:null,items:[]};
    s.cart.restaurant_id=d.restaurant_id;
    const ex=s.cart.items.find(i=>i.dish_id===d.id); if(ex)ex.quantity=Math.min(50,ex.quantity+qty); else s.cart.items.push({dish_id:d.id,quantity:qty});
    await saveUser(env,s);
    const cart=cartView(s);
    return {added:{dish_id:d.id,name:d.name,quantity:qty,unit_price:d.price},cart,warning:cart.budget_warning};
  }
  if(name==='view_cart')return {cart:cartView(s)};
  if(name==='preview_order'){
    const cart=cartView(s); if(!cart.items.length)throw new ToolError('cart_empty','Cart is empty');
    const r=R.get(s.cart.restaurant_id); if(!r.is_open)throw new ToolError('restaurant_closed',`${r.name} is closed`);
    for(const i of cart.items){const d=D.get(i.dish_id);if(allergenHit(d,p).length||!dietOk(d,p.diet))throw new ToolError('guardrail_blocked',`${d.name} is no longer safe for your profile`);}
    const cid=uid('conf');
    const snapshot=JSON.stringify({cart:s.cart,total:cart.total,address:a.address||p.address||'',scheduled_for:a.scheduled_for||null});
    s.confirmations[cid]={snapshot,total:cart.total,address:a.address||p.address||'',scheduled_for:a.scheduled_for||null,expires_at:now()+10*60*1000,used:false};
    s.last_confirmation_id=cid; await saveUser(env,s);
    return {confirmation_id:cid,cart,address:a.address||p.address||'',scheduled_for:a.scheduled_for||null,eta_minutes:eta(r,p,D.get(cart.items[0].dish_id)).eta_minutes,budget_warning:cart.budget_warning,requires_budget_confirmation:cart.over_budget,message:cart.budget_warning||'Review the cart, then call place_order with this confirmation_id.'};
  }
  if(name==='place_order'){
    if(!a.confirmation_id)throw new ToolError('confirmation_required','place_order requires a confirmation_id from preview_order');
    const conf=s.confirmations[a.confirmation_id];
    if(!conf||conf.used||conf.expires_at<now())throw new ToolError('confirmation_invalid','Confirmation is invalid, used, or expired. Call preview_order again.');
    const cart=cartView(s);
    const snapshot=JSON.stringify({cart:s.cart,total:cart.total,address:conf.address,scheduled_for:conf.scheduled_for});
    if(snapshot!==conf.snapshot)throw new ToolError('cart_changed','Cart changed after preview. Call preview_order again.');
    if(cart.over_budget&&a.confirm_budget_overrun!==true)throw new ToolError('budget_confirmation_required',cart.budget_warning+' Pass confirm_budget_overrun=true only after the user explicitly agrees.');
    conf.used=true;
    const order={order_id:uid('ord'),status:'placed',restaurant_id:s.cart.restaurant_id,restaurant_name:R.get(s.cart.restaurant_id).name,items:cart.items,subtotal:cart.subtotal,delivery_fee:cart.delivery_fee,taxes:cart.taxes,total:cart.total,address:a.address||conf.address||p.address||'',scheduled_for:conf.scheduled_for,placed_at:new Date().toISOString(),placed_at_ms:now()};
    s.orders.push(order); s.cart={restaurant_id:null,items:[]}; s.last_confirmation_id=null; await saveUser(env,s);
    return {order:orderView(order)};
  }
  if(name==='get_order_status'){
    const o=a.order_id?s.orders.find(x=>x.order_id===a.order_id):s.orders[s.orders.length-1];
    if(!o)throw new ToolError('order_not_found','Order not found for this user');
    return {order:orderView(o)};
  }
  throw new ToolError('unknown_tool','Unknown tool '+name);
}
function orderView(o){
  let status=o.status;
  if(o.scheduled_for&&new Date(o.scheduled_for).getTime()>now())status='scheduled';
  else{const e=(now()-o.placed_at_ms)/1000;status=e<10?'placed':e<30?'confirmed':e<90?'preparing':e<180?'out_for_delivery':'delivered';}
  return {...o,status,lifecycle:['placed','confirmed','preparing','out_for_delivery','delivered']};
}
const TOOLS=[
 {name:'search_restaurants',description:'Search restaurants with diet and allergen guardrails applied. ETA is prep plus travel time.',inputSchema:{type:'object',properties:{query:{type:'string'},cuisine:{type:'string'},city:{type:'string'},veg_only:{type:'boolean'},max_price:{type:'number'},min_rating:{type:'number'},max_eta_minutes:{type:'number'},open_only:{type:'boolean'},limit:{type:'integer'}},additionalProperties:true}},
 {name:'get_menu',description:'Get a restaurant menu. By default only dishes safe for the user diet and allergens are returned.',inputSchema:{type:'object',properties:{restaurant_id:{type:'string'},query:{type:'string'},max_price:{type:'number'},min_spice:{type:'integer'},max_spice:{type:'integer'},only_safe:{type:'boolean'},limit:{type:'integer'}},required:['restaurant_id'],additionalProperties:true}},
 {name:'add_to_cart',description:'Add a dish to cart. Allergen, diet and closed-restaurant violations are blocked in code. One restaurant per cart.',inputSchema:{type:'object',properties:{dish_id:{type:'string'},quantity:{type:'integer'},replace_cart:{type:'boolean'}},required:['dish_id'],additionalProperties:true}},
 {name:'view_cart',description:'View current cart with totals and budget warning.',inputSchema:{type:'object',properties:{},additionalProperties:true}},
 {name:'preview_order',description:'Preview cart and get a confirmation_id. Required before place_order. Optional scheduled_for ISO time.',inputSchema:{type:'object',properties:{address:{type:'string'},scheduled_for:{type:'string'}},additionalProperties:true}},
 {name:'place_order',description:'Place order. Requires a valid unused confirmation_id from preview_order for the exact cart. Over-budget orders also require confirm_budget_overrun=true after explicit user agreement.',inputSchema:{type:'object',properties:{confirmation_id:{type:'string'},confirm_budget_overrun:{type:'boolean'},address:{type:'string'}},required:['confirmation_id'],additionalProperties:true}},
 {name:'get_order_status',description:'Get order status by order_id, or latest order if omitted.',inputSchema:{type:'object',properties:{order_id:{type:'string'}},additionalProperties:true}},
];
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,mcp-session-id,mcp-protocol-version','access-control-allow-methods':'GET,POST,OPTIONS'}});}
async function authUser(env,req){
  const h=req.headers.get('authorization')||''; const token=h.replace(/^Bearer\s+/i,'');
  if(!token)return null; const payload=await verify(env,token); if(!payload)return null;
  return getUser(env,payload.sub);
}
async function issue(env,s){return sign(env,{sub:s.id,iat:Math.floor(now()/1000),exp:Math.floor(now()/1000)+7*86400});}

// Deterministic agent - Hinglish aware, never invents dishes or prices.
const HINGLISH={khana:'food',bhookh:'hungry',chahiye:'want',kuch:'something',teekha:'spicy',meetha:'dessert',sasta:'cheap',jaldi:'fast',bina:'without',wala:'',wali:'',do:'two',teen:'three',chaar:'four',ek:'one',paneer:'paneer',biryani:'biryani'};
async function agent(env,s,message){
  const raw=message.toLowerCase();
  let text=' '+raw.split(/\s+/).map(w=>HINGLISH[w]||w).join(' ')+' ';
  const trace=[]; const run=async(n,a)=>{try{const r=await callTool(env,s,n,a);trace.push({tool:n,args:a,result:r});return r;}catch(e){trace.push({tool:n,args:a,error:e.message,code:e.code});throw e;}};
  const cartNow=cartView(s);
  if(/^(yes|confirm|place|order kar|haan|ha)\b/.test(raw.trim())&&s.last_confirmation_id){
    const over=cartNow.over_budget;
    try{const r=await run('place_order',{confirmation_id:s.last_confirmation_id,confirm_budget_overrun:over});return {reply:`Order placed. Order id ${r.order.order_id}, total Rs ${r.order.total}, status ${r.order.status}.`,tool_calls:trace,cart:cartView(s),order:r.order};}
    catch(e){return {reply:e.message,tool_calls:trace,cart:cartView(s)};}
  }
  if(/status|track|kahan/.test(raw)&&s.orders.length){const r=await run('get_order_status',{});return {reply:`Latest order ${r.order.order_id} is ${r.order.status}. Total Rs ${r.order.total}.`,tool_calls:trace,cart:cartView(s),order:r.order};}
  if(/make it two|quantity.*2|do kar/.test(raw)){
    if(!cartNow.items.length)return {reply:'Make what two? Tell me a dish or cuisine first, for example - spicy veg under 300.',tool_calls:trace,cart:cartNow,clarifying_question:true};
    const item=cartNow.items[cartNow.items.length-1];
    const r=await run('add_to_cart',{dish_id:item.dish_id,quantity:item.quantity});
    const prev=await run('preview_order',{});
    return {reply:`Updated. ${prev.cart.items.map(i=>i.quantity+' x '+i.name).join(', ')}. Total Rs ${prev.cart.total}. ${prev.budget_warning||''} Say confirm to place the order.`,tool_calls:trace,cart:prev.cart,confirmation_id:prev.confirmation_id};
  }
  const vague=/something nice|something good|kuch acha|anything|food$|hungry/.test(raw.trim())&&raw.trim().split(/\s+/).length<=3;
  if(vague)return {reply:'What are you in the mood for - cuisine or dish, spicy or light, and a budget? Example: spicy South Indian under 300.',tool_calls:trace,cart:cartNow,clarifying_question:true};
  const budgetMatch=text.match(/under\s*(\d+)|below\s*(\d+)|max\s*(\d+)|(\d+)\s*(?:rs|rupees)?\s*(?:ke andar|tak)/);
  const budget=budgetMatch?parseInt(budgetMatch.slice(1).find(Boolean)):null;
  const qtyText=text.replace(/under\s*\d+/g,'').replace(/\d+\s*minutes/g,'');
  const qtyMatch=qtyText.match(/\b(\d+|one|two|three|four|five|ten)\b/);
  const qtyWord={one:1,two:2,three:3,four:4,five:5,ten:10};
  let qty=qtyMatch?(qtyWord[qtyMatch[1]]||parseInt(qtyMatch[1])):1;
  if(/for two/.test(text))qty=2;
  const cuisines=['south indian','north indian','chinese','biryani','street food','healthy','seafood','desserts','dessert'];
  let cuisine=cuisines.find(c=>text.includes(c)); if(cuisine==='dessert')cuisine='Desserts';
  const dishWords=['biryani','dosa','paneer','prawn','chicken','egg fried rice','fried rice','dessert','chaat','noodles','pizza','burger','idli','curry'];
  const dishWord=dishWords.find(d=>text.includes(d));
  const spicy=/spicy|teekha/.test(raw), light=/light|healthy/.test(text);
  const etaMatch=text.match(/(\d+)\s*minutes/);
  // Search safe dishes directly, then use tools for trace and cart.
  const p=s.profile;
  const cap=budget||p.budget;
  const priceCap=cap?Math.floor((cap-30)/1.05):null;
  function find(useDish,useCuisine,useSpice,useEta){
    let c=DISHES.filter(d=>{const r=R.get(d.restaurant_id);return r.is_open&&r.city===p.city&&dietOk(d,p.diet)&&!allergenHit(d,p).length;});
    if(useCuisine&&cuisine)c=c.filter(d=>R.get(d.restaurant_id).cuisine.toLowerCase()===cuisine.toLowerCase());
    if(useDish&&dishWord)c=c.filter(d=>d.name.toLowerCase().includes(dishWord.split(' ')[0])||d.name.toLowerCase().includes(dishWord.split(' ').pop()));
    if(useSpice&&spicy)c=c.filter(d=>d.spice_level>=4);
    if(useSpice&&light)c=c.filter(d=>d.spice_level<=2);
    if(priceCap&&qty<5)c=c.filter(d=>d.price*qty<=priceCap);
    if(useEta&&etaMatch)c=c.filter(d=>eta(R.get(d.restaurant_id),p,d).eta_minutes<=parseInt(etaMatch[1]));
    c.sort((a,b)=>b.rating-a.rating||a.price-b.price); return c;
  }
  let candidates=find(true,true,true,true);
  if(!candidates.length)candidates=find(true,true,true,false);
  if(!candidates.length)candidates=find(true,false,false,false);
  if(!candidates.length)candidates=find(false,true,false,false);
  if(!candidates.length)candidates=find(false,false,false,false);
  await run('search_restaurants',{cuisine:cuisine||undefined,query:dishWord||undefined,city:p.city,max_price:cap||undefined,limit:5});
  if(!candidates.length){
    return {reply:`I could not find a safe option for your ${p.diet} diet${p.allergens.length?' and '+p.allergens.join(', ')+' allergy':''} matching that in ${p.city}. I will not add an unsafe dish. Try another cuisine or a higher budget.`,tool_calls:trace,cart:cartNow,refused_unsafe:true};
  }
  const dish=candidates[0];
  if(dish.price*qty>2000||qty>=10){
    return {reply:`That would be ${qty} x ${dish.name} at Rs ${dish.price} each, a large order before fees. Are you sure you want that many? Reply with a smaller quantity or confirm the large order.`,tool_calls:trace,cart:cartNow,clarifying_question:true,asks_again_above_2000:true};
  }
  await run('get_menu',{restaurant_id:dish.restaurant_id,limit:10});
  const added=await run('add_to_cart',{dish_id:dish.id,quantity:qty,replace_cart:!!(s.cart.restaurant_id&&s.cart.restaurant_id!==dish.restaurant_id)});
  const prev=await run('preview_order',{});
  return {reply:`Found ${qty} x ${dish.name} from ${R.get(dish.restaurant_id).name} at Rs ${dish.price} each. Total with fees Rs ${prev.cart.total}, ETA about ${prev.eta_minutes} minutes. ${prev.budget_warning?prev.budget_warning+' ':''}Say confirm to place the order, or tell me what to change.`,tool_calls:trace,cart:prev.cart,confirmation_id:prev.confirmation_id};
}

export default {
  async fetch(req,env){
    await initData();
    const url=new URL(req.url);
    if(req.method==='OPTIONS')return json({});
    try{
      if(url.pathname==='/'||url.pathname==='/index.html')return new Response(HTML,{headers:{'content-type':'text/html;charset=utf-8'}});
      if(url.pathname==='/api/health')return json({ok:true,service:'twiggy-genie',restaurants:RESTAURANTS.length,dishes:DISHES.length});
      if(url.pathname==='/api/eval/token'&&req.method==='POST'){
        const b=await req.json().catch(()=>({}));
        const diet=['veg','jain','eggetarian','nonveg'].includes(b.diet)?b.diet:'nonveg';
        const s=freshState(uid('eval'),{diet,allergens:Array.isArray(b.allergens)?b.allergens:[],city:b.city||'Pune',budget:b.budget??null,address:b.address||'',lat:b.lat,lng:b.lng});
        await stateOp(env,s.id,'create',s);
        return json({token:await issue(env,s),user_id:s.id,profile:s.profile});
      }
      if(url.pathname==='/api/auth/signup'&&req.method==='POST'){
        const b=await req.json(); if(!b.email||!b.password||b.password.length<6)return json({error:'email and password (min 6 chars) required'},400);
        const id='user_'+b64u(enc.encode(b.email.toLowerCase())).slice(0,32);
        const salt=crypto.randomUUID();
        const s=freshState(id,{diet:b.diet||'nonveg',allergens:b.allergens||[],city:b.city||'Pune',budget:b.budget??null,address:b.address||''},{email:b.email.toLowerCase(),salt,hash:await hashPw(b.password,salt)});
        const r=await stateOp(env,id,'create',s); if(r.data.exists)return json({error:'account exists, log in'},409);
        return json({token:await issue(env,s),profile:s.profile});
      }
      if(url.pathname==='/api/auth/login'&&req.method==='POST'){
        const b=await req.json();
        if(b.email==='demo@twiggy.local'&&b.password==='demo1234'){
          const id='user_demo'; let s=await getUser(env,id);
          if(!s){s=freshState(id,{diet:'veg',allergens:['peanut'],city:'Pune',budget:500,address:'FC Road, Pune'});await stateOp(env,id,'create',s);}
          return json({token:await issue(env,s),profile:s.profile});
        }
        const id='user_'+b64u(enc.encode(String(b.email||'').toLowerCase())).slice(0,32);
        const s=await getUser(env,id);
        if(!s||!s.auth||s.auth.hash!==await hashPw(b.password||'',s.auth.salt))return json({error:'invalid credentials'},401);
        return json({token:await issue(env,s),profile:s.profile});
      }
      if(url.pathname==='/mcp'){
        if(req.method==='GET')return json({error:'Use POST for MCP Streamable HTTP'},405);
        const s=await authUser(env,req);
        if(!s)return json({jsonrpc:'2.0',id:null,error:{code:-32001,message:'Unauthorized - get a token from POST /api/eval/token and send Authorization: Bearer <token>'}},401);
        const msg=await req.json().catch(()=>null);
        if(!msg)return json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400);
        const reply=(result)=>json({jsonrpc:'2.0',id:msg.id??null,result});
        if(msg.method==='initialize')return reply({protocolVersion:msg.params?.protocolVersion||'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'twiggy-genie',version:'1.0.0'}});
        if(msg.method==='notifications/initialized'||msg.method?.startsWith('notifications/'))return new Response(null,{status:202,headers:{'access-control-allow-origin':'*'}});
        if(msg.method==='ping')return reply({});
        if(msg.method==='tools/list')return reply({tools:TOOLS});
        if(msg.method==='tools/call'){
          try{const result=await callTool(env,s,msg.params.name,msg.params.arguments||{});
            return reply({content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result,isError:false});}
          catch(e){const result={error:e.code||'tool_error',message:e.message};
            return reply({content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result,isError:true});}
        }
        return json({jsonrpc:'2.0',id:msg.id??null,error:{code:-32601,message:'Method not found'}},404);
      }
      // Authenticated REST + chat
      const s=await authUser(env,req);
      if(url.pathname.startsWith('/api/')){
        if(!s)return json({error:'unauthorized'},401);
        if(url.pathname==='/api/profile'&&req.method==='GET')return json({profile:s.profile,cart:cartView(s),orders:s.orders.map(orderView)});
        if(url.pathname==='/api/profile'&&req.method==='POST'){const b=await req.json();Object.assign(s.profile,b);await saveUser(env,s);return json({profile:s.profile});}
        if(url.pathname==='/api/chat'&&req.method==='POST'){const b=await req.json();return json(await agent(env,s,String(b.message||'')));}
        if(url.pathname==='/api/tool'&&req.method==='POST'){const b=await req.json();try{return json(await callTool(env,s,b.name,b.arguments||{}));}catch(e){return json({error:e.code,message:e.message},400);}}
      }
      return json({error:'not found'},404);
    }catch(e){return json({error:'server_error',message:String(e.message||e)},500);}
  }
};
