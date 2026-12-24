export const HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Twiggy Genie - order food from any AI assistant</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,sans-serif;background:#101613;color:#eef3ee}
header{padding:20px 24px;border-bottom:1px solid #26322a;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
h1{margin:0;font-size:30px}h1 span{color:#ffb02e}.sub{color:#a9b8ab;margin-top:6px;max-width:720px;line-height:1.5}
main{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:18px;padding:18px;max-width:1280px;margin:auto}
.card{background:#18211b;border:1px solid #2a382e;border-radius:16px;padding:16px}
#chat{height:52vh;overflow:auto;display:flex;flex-direction:column;gap:10px}
.msg{padding:11px 13px;border-radius:13px;line-height:1.5;max-width:88%;white-space:pre-wrap}
.me{align-self:flex-end;background:#ffb02e;color:#1c1400}.bot{align-self:flex-start;background:#222e26}
.tool{font-family:ui-monospace,monospace;font-size:12px;color:#9fd8a8;background:#111a13;border:1px solid #2a382e;border-radius:10px;padding:8px;white-space:pre-wrap;word-break:break-word}
form{display:flex;gap:8px;margin-top:12px}input,select{flex:1;padding:12px;border-radius:10px;border:1px solid #3a4a3e;background:#0f1511;color:#eef3ee;min-width:0}
button{padding:12px 16px;border:0;border-radius:10px;background:#ffb02e;color:#1c1400;font-weight:700;cursor:pointer}
button.ghost{background:#26322a;color:#eef3ee}.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.chip{font-size:13px;padding:8px 10px}.muted{color:#a9b8ab;line-height:1.55}.total{font-size:22px;font-weight:800}
@media(max-width:860px){main{grid-template-columns:1fr}#chat{height:46vh}}
</style></head><body>
<header><div><h1>Twiggy <span>Genie</span></h1><div class="sub">Order food in chat, or from any AI assistant over MCP. Diet, allergen, budget and confirmation guardrails are enforced in code - never by prompt alone.</div></div>
<div class="row"><button class="ghost" onclick="demo()">Demo login</button><button class="ghost" onclick="location.href='#mcp'">MCP setup</button></div></header>
<main>
<section class="card"><div id="chat"></div>
<div class="row">
<button class="ghost chip" onclick="quick(this)">spicy veg under 300, no peanuts</button>
<button class="ghost chip" onclick="quick(this)">chicken biryani for two</button>
<button class="ghost chip" onclick="quick(this)">kuch teekha chahiye under 350</button>
<button class="ghost chip" onclick="quick(this)">something nice</button>
</div>
<form onsubmit="send(event)"><input id="box" placeholder="Try: jain lunch, dessert under 150, make it two, confirm" autocomplete="off"><button>Send</button></form>
<p class="muted" id="mcp">MCP endpoint: <b id="mcpurl"></b><br>Get a token: POST /api/eval/token with diet, allergens, city, budget. Then send Authorization: Bearer token. Full config is in the GitHub README.</p>
</section>
<aside class="card"><h2>Live cart</h2><div id="cart" class="muted">Log in with demo to start. Demo profile: veg, peanut allergy, Pune, budget Rs 500.</div>
<h2>Profile</h2><div id="profile" class="muted">-</div><h2>Orders</h2><div id="orders" class="muted">No orders yet.</div></aside>
</main>
<script>
let token=localStorage.getItem('tg_token')||'';
document.getElementById('mcpurl').textContent=location.origin+'/mcp';
const chat=document.getElementById('chat');
function add(t,c){const d=document.createElement('div');d.className='msg '+c;d.textContent=t;chat.appendChild(d);chat.scrollTop=chat.scrollHeight;}
function tool(t){const d=document.createElement('div');d.className='tool';d.textContent=t;chat.appendChild(d);chat.scrollTop=chat.scrollHeight;}
async function api(path,body){const r=await fetch(path,{method:body?'POST':'GET',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:body?JSON.stringify(body):undefined});return r.json();}
function renderCart(c){if(!c||!c.items.length){document.getElementById('cart').textContent='Cart is empty.';return;}
document.getElementById('cart').innerHTML=c.items.map(i=>i.quantity+' x '+i.name+' - Rs '+i.line_total).join('<br>')+'<br><br>Subtotal Rs '+c.subtotal+'<br>Delivery Rs '+c.delivery_fee+'<br>Taxes Rs '+c.taxes+'<div class="total">Total Rs '+c.total+'</div>'+(c.budget_warning?'<p style="color:#ffb02e">'+c.budget_warning+'</p>':'');}
async function refresh(){if(!token)return;const p=await api('/api/profile');if(p.profile){document.getElementById('profile').textContent=JSON.stringify(p.profile);renderCart(p.cart);
document.getElementById('orders').innerHTML=p.orders.length?p.orders.map(o=>o.order_id+' - '+o.status+' - Rs '+o.total).join('<br>'):'No orders yet.';}}
async function demo(){const r=await api('/api/auth/login',{email:'demo@twiggy.local',password:'demo1234'});token=r.token;localStorage.setItem('tg_token',token);add('Demo login done. Veg, peanut allergy, Pune, budget Rs 500. What should I order?','bot');refresh();}
function quick(b){document.getElementById('box').value=b.textContent;send(new Event('submit'));}
async function send(e){e.preventDefault();const box=document.getElementById('box');const m=box.value.trim();if(!m)return;box.value='';add(m,'me');
if(!token)await demo();
add('Genie is checking safe options...','bot');
const r=await api('/api/chat',{message:m});
chat.lastChild.textContent=r.reply||r.error||'Something went wrong';
(r.tool_calls||[]).forEach(t=>tool('tool: '+t.tool+' '+JSON.stringify(t.args)+(t.error?' -> BLOCKED: '+t.error:'')));
renderCart(r.cart);refresh();}
add('Hi, I am Twiggy Genie. Tell me a craving and budget - I will only pick dishes safe for your profile, show tool calls, and ask before placing any order.','bot');
refresh();setInterval(refresh,15000);
</script></body></html>`;
