import {admin} from './admin.ts';
import {customer} from './customer.ts';
import {pub,extra} from './extra.ts';
import {resolveOptions,restoreStock} from './options.ts';
import {courier} from './courier.ts';
import {poultry} from './poultry.ts';
const AR:Record<string,string>={accepted:'تم قبول الطلب',preparing:'قيد التجهيز',ready:'جاهز للاستلام',with_courier:'مع المندوب',on_way:'في الطريق إليك',delivered:'تم التسليم',cancelled:'تم الإلغاء'};
export interface Env{DB:D1Database;ASSETS:Fetcher;JWT_SECRET:string;SETUP_KEY:string;ADMIN_PASSWORD:string}
export type U={id:string;role:string;store_id:string|null;market_role?:string|null};
const enc=new TextEncoder();
const hex=(b:ArrayBuffer)=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const b64=(s:string)=>btoa(s).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const json=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json','cache-control':'no-store, max-age=0'}});
async function pbkdf2(p:string,salt:string){const k=await crypto.subtle.importKey('raw',enc.encode(p),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},k,256));}
async function hash(p:string){const s=crypto.randomUUID();return s+':'+await pbkdf2(p,s);}
async function verify(p:string,h:string){const[s,x]=h.split(':');return (await pbkdf2(p,s))===x;}
async function sign(env:Env,u:U){const body=b64(JSON.stringify({...u,exp:Date.now()+864e5}));const k=await crypto.subtle.importKey('raw',enc.encode(env.JWT_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);return body+'.'+hex(await crypto.subtle.sign('HMAC',k,enc.encode(body)));}
async function auth(env:Env,r:Request):Promise<U|null>{const t=(r.headers.get('authorization')||'').replace('Bearer ','');const[body,sig]=t.split('.');if(!body||!sig)return null;const k=await crypto.subtle.importKey('raw',enc.encode(env.JWT_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);if(hex(await crypto.subtle.sign('HMAC',k,enc.encode(body)))!==sig)return null;try{const p=JSON.parse(atob(body.replace(/-/g,'+').replace(/_/g,'/')));if(!(p.exp>Date.now()))return null;const current=await env.DB.prepare('SELECT role,store_id,market_role,active FROM users WHERE id=?').bind(p.id).first<any>();if(!current||!current.active||current.role!==p.role)return null;return {...p,role:current.role,store_id:current.store_id,market_role:current.market_role||null};}catch{return null;}}
const FLOW:Record<string,{to:string;roles:string[]}[]>={
new:[{to:'accepted',roles:['admin','merchant']},{to:'cancelled',roles:['admin','merchant']}],
accepted:[{to:'preparing',roles:['admin','merchant']},{to:'cancelled',roles:['admin']}],
preparing:[{to:'ready',roles:['admin','merchant']},{to:'cancelled',roles:['admin']}],
ready:[{to:'with_courier',roles:['admin','courier']}],
with_courier:[{to:'on_way',roles:['admin','courier']}],
on_way:[{to:'delivered',roles:['admin','courier']}]};
export default{async fetch(r:Request,env:Env):Promise<Response>{
const url=new URL(r.url),p=url.pathname,m=r.method,db=env.DB;
try{
if(!p.startsWith('/api/'))return env.ASSETS.fetch(r);
const body=m==='GET'?{}:await r.json().catch(()=>({})) as any;
const market=await poultry(env,null,p,m,body,url,hash, u=>sign(env,u));if(market)return market;
if(p==='/api/admin/login'&&m==='POST'){
const supplied=String(body.password||''),configured=String(env.ADMIN_PASSWORD||'');
if(!configured||supplied.length<1||supplied!==configured)return json({error:'bad_credentials'},401);
let root=await db.prepare("SELECT id,role,store_id,active FROM users WHERE role='admin' AND permissions IS NULL ORDER BY created_at LIMIT 1").first<any>();
if(!root){
const id=crypto.randomUUID(),phone='admin-'+id;
await db.prepare("INSERT INTO users(id,role,name,phone,password_hash,active) VALUES(?,'admin','مدير مشوارك',?,?,1)").bind(id,phone,await hash(configured)).run();
root={id,role:'admin',store_id:null,active:1};
}
if(!root.active)return json({error:'account_disabled'},403);
return json({token:await sign(env,{id:root.id,role:'admin',store_id:null}),role:'admin'});
}
if(p==='/api/setup'&&m==='POST'){if(r.headers.get('x-setup-key')!==env.SETUP_KEY)return json({error:'forbidden'},403);
const ex=await db.prepare("SELECT 1 FROM users WHERE role='admin'").first();if(ex)return json({error:'already_setup'},409);
await db.prepare("INSERT INTO users(id,role,name,phone,password_hash) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),'admin','المدير',body.phone,await hash(env.ADMIN_PASSWORD)).run();return json({ok:true});}
if(p==='/api/auth/register'&&m==='POST'){const ph=String(body.phone||'');if(!/^\d{10,15}$/.test(ph)||String(body.password||'').length<8||!String(body.name||'').trim())return json({error:'invalid_input'},400);
if(await db.prepare('SELECT 1 FROM users WHERE phone=?').bind(ph).first())return json({error:'phone_exists'},409);
const id=crypto.randomUUID();await db.prepare("INSERT INTO users(id,role,name,phone,password_hash) VALUES(?,'customer',?,?,?)").bind(id,String(body.name).trim(),ph,await hash(String(body.password))).run();
return json({token:await sign(env,{id,role:'customer',store_id:null}),role:'customer'},201);}
if(p==='/api/auth/login'&&m==='POST'){const u=await db.prepare('SELECT * FROM users WHERE phone=? AND active=1').bind(String(body.phone||'')).first<any>();
if(!u||!await verify(String(body.password||''),u.password_hash))return json({error:'bad_credentials'},401);
return json({token:await sign(env,{id:u.id,role:u.role,store_id:u.store_id,market_role:u.market_role||null}),role:u.market_role||u.role});}
if(p==='/api/stores'&&m==='GET'){const zq=url.searchParams.get('zone');return json((await db.prepare('SELECT id,category_id,name,description,logo_url,cover_url,address,hours,open FROM stores WHERE active=1'+(zq?' AND (all_zones=1 OR id IN (SELECT store_id FROM store_zones WHERE zone_id=?))':'')).bind(...(zq?[zq]:[])).all()).results);}
let g=p.match(/^\/api\/stores\/([\w-]+)\/products$/);
if(g&&m==='GET')return json((await db.prepare('SELECT * FROM products WHERE store_id=? AND available=1 ORDER BY sort').bind(g[1]).all()).results);
if(p==='/api/orders'&&m==='POST'){
const items=Array.isArray(body.items)?body.items:[];const name=String(body.name||'').trim(),phone=String(body.phone||'').trim(),addr=String(body.address||'').trim();
if(!items.length||!name||!/^\d{10,15}$/.test(phone)||!addr)return json({error:'invalid_input'},400);
const z=await db.prepare('SELECT * FROM delivery_zones WHERE id=? AND active=1').bind(body.zoneId).first<any>();if(!z)return json({error:'bad_zone'},400);
const byStore=new Map<string,{p:any;q:number;u:number;opts:any[]}[]>();
const need=new Map<string,number>();
for(const it of items){const q=Math.floor(Number(it.qty));if(!(q>=1&&q<=50))return json({error:'bad_qty'},400);
const pr=await db.prepare('SELECT p.*,s.commission_pct,s.open FROM products p JOIN stores s ON s.id=p.store_id WHERE p.id=? AND p.available=1 AND s.active=1').bind(it.productId).first<any>();
if(!pr||!pr.open)return json({error:'unavailable',productId:it.productId},400);
const ro=await resolveOptions(db,pr.id,it.options);if('error' in ro)return json({error:ro.error,group:ro.group,productId:pr.id},400);
if(pr.stock!==null&&pr.stock!==undefined){const used=(need.get(pr.id)||0)+q;if(used>pr.stock)return json({error:'out_of_stock',productId:pr.id,available:pr.stock},400);need.set(pr.id,used);}
(byStore.get(pr.store_id)||byStore.set(pr.store_id,[]).get(pr.store_id)!).push({p:pr,q,u:(pr.sale_price??pr.price)+ro.extra,opts:ro.opts});}
const cu=await auth(env,r);const custId=cu&&cu.role==='customer'?cu.id:null;
let gross=0;for(const ls of byStore.values())gross+=ls.reduce((a,l)=>a+l.u*l.q,0);
let cpn:any=null,cDisc=0;
if(body.coupon){cpn=await db.prepare("SELECT * FROM coupons WHERE code=? AND active=1 AND (expires_at IS NULL OR expires_at>=datetime('now')) AND (max_uses IS NULL OR used<max_uses)").bind(String(body.coupon)).first<any>();
if(!cpn||gross<cpn.min_order)return json({error:'bad_coupon'},400);cDisc=Math.min(gross,cpn.discount_pct?gross*cpn.discount_pct/100:cpn.discount_amount||0);}
const cid=crypto.randomUUID();const st:D1PreparedStatement[]=[db.prepare('INSERT INTO checkouts(id,customer_name,phone,address,notes) VALUES(?,?,?,?,?)').bind(cid,name,phone,addr,body.notes||null)];
const out:any[]=[];
for(const[sid,ls]of byStore){const sub=ls.reduce((a,l)=>a+l.u*l.q,0);
{const sv=await db.prepare('SELECT all_zones,name FROM stores WHERE id=?').bind(sid).first<any>();if(!sv.all_zones&&!await db.prepare('SELECT 1 FROM store_zones WHERE store_id=? AND zone_id=?').bind(sid,z.id).first())return json({error:'zone_not_served',storeId:sid,store:sv.name},400);}
if(sub<z.min_order)return json({error:'below_min_order',min:z.min_order,storeId:sid},400);
const ofr=await db.prepare("SELECT discount_pct,discount_amount FROM offers WHERE (store_id=? OR store_id IS NULL) AND active=1 AND (starts_at IS NULL OR starts_at<=datetime('now')) AND (ends_at IS NULL OR ends_at>=datetime('now'))").bind(sid).all<any>();
const od=Math.round(Math.min(sub,Math.max(0,...ofr.results.map(x=>x.discount_pct?sub*x.discount_pct/100:x.discount_amount||0)))*100)/100;
const cs=gross?Math.round(cDisc*sub/gross*100)/100:0,net=sub-od,tot=Math.round((Math.max(0,net-cs)+z.fee)*100)/100;
const oid=crypto.randomUUID(),num='MSH-'+Date.now().toString(36).toUpperCase()+Math.floor(Math.random()*90+10),com=Math.round(net*ls[0].p.commission_pct)/100;
st.push(db.prepare('INSERT INTO orders(id,number,checkout_id,store_id,subtotal,delivery_fee,total,commission,customer_id,offer_discount,coupon_discount,coupon_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(oid,num,cid,sid,sub,z.fee,tot,com,custId,od,cs,cpn?cpn.code:null));
st.push(db.prepare("INSERT INTO notifications(id,user_id,title,body) SELECT lower(hex(randomblob(16))),id,'طلب جديد','طلب رقم '||? FROM users WHERE role='admin' OR (role='merchant' AND store_id=?)").bind(num,sid));
st.push(db.prepare("INSERT INTO order_status_history(order_id,status) VALUES(?,'new')").bind(oid));
for(const l of ls){const iid=crypto.randomUUID();st.push(db.prepare('INSERT INTO order_items(id,order_id,product_id,name,unit_price,qty) VALUES(?,?,?,?,?,?)').bind(iid,oid,l.p.id,l.p.name,l.u,l.q));
for(const o of l.opts)st.push(db.prepare('INSERT INTO order_item_options(id,order_item_id,group_name,name,price_delta) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),iid,o.group_name,o.name,o.price_delta));
if(l.p.stock!==null&&l.p.stock!==undefined)st.push(db.prepare('UPDATE products SET stock=stock-? WHERE id=? AND stock IS NOT NULL').bind(l.q,l.p.id));}
out.push({orderId:oid,number:num,storeId:sid,subtotal:sub,deliveryFee:z.fee,total:tot,discount:od+cs});}
if(cpn)st.push(db.prepare('UPDATE coupons SET used=used+1 WHERE id=?').bind(cpn.id));
try{await db.batch(st);}catch(e:any){const msg=String(e?.message||e);if(msg.includes('out_of_stock'))return json({error:'out_of_stock'},409);if(msg.includes('coupon_exhausted'))return json({error:'bad_coupon'},409);throw e;}
return json({checkoutId:cid,orders:out},201);}
{const x=await pub(env,p,m,body);if(x)return x;}
const u=await auth(env,r);if(!u){const market=await poultry(env,null,p,m,body,url,hash, x=>sign(env,x));if(market)return market;return json({error:'unauthorized'},401);}
{const market=await poultry(env,u,p,m,body,url,hash,x=>sign(env,x));if(market)return market;}
{const c=await customer(env,u,p,m,body);if(c)return c;}
{const x=await extra(env,u,p,m,body,url);if(x)return x;}
{const x=await courier(env,u,p,m,body,url);if(x)return x;}
if(p==='/api/orders'&&m==='GET'){let q='SELECT o.*,s.name store_name,u.name courier_name FROM orders o JOIN stores s ON s.id=o.store_id LEFT JOIN users u ON u.id=o.courier_id',b:any[]=[];
if(u.role==='merchant'){q+=' WHERE o.store_id=?';b=[u.store_id];}else if(u.role==='courier'){q+=' WHERE o.courier_id=?';b=[u.id];}else if(u.role!=='admin')return json({error:'forbidden'},403);
return json((await db.prepare(q+' ORDER BY o.created_at DESC LIMIT 100').bind(...b).all<any>()).results.map((x:any)=>{if(u.role==='courier')delete x.commission;return x;}));}
g=p.match(/^\/api\/orders\/([\w-]+)\/assign$/);
if(g&&m==='POST'){if(u.role!=='admin')return json({error:'forbidden'},403);
const c=await db.prepare("SELECT u.id,COALESCE(cr.status,'offline') status FROM users u LEFT JOIN couriers cr ON cr.user_id=u.id WHERE u.id=? AND u.role='courier' AND u.active=1").bind(body.courierId).first<any>();if(!c)return json({error:'bad_courier'},400);
if(c.status!=='available'&&!body.overrideUnavailable)return json({error:'courier_unavailable',status:c.status},409);
const od=await db.prepare('SELECT id,number,status,courier_id FROM orders WHERE id=?').bind(g[1]).first<any>();if(!od)return json({error:'not_found'},404);
if(od.status==='delivered'||od.status==='cancelled')return json({error:'transition_not_allowed'},409);
const nt=(uid:string,t:string,b:string)=>db.prepare('INSERT INTO notifications(id,user_id,title,body) VALUES(?,?,?,?)').bind(crypto.randomUUID(),uid,t,b);
const ch=od.courier_id!==body.courierId;
await db.batch([db.prepare('UPDATE orders SET courier_id=?,courier_response=CASE WHEN ? THEN \'pending\' ELSE courier_response END WHERE id=?').bind(body.courierId,ch?1:0,g[1]),
nt(body.courierId,'طلب جديد مسند إليك','تم إسناد الطلب رقم '+od.number+' إليك، افتح المهام لقبوله أو رفضه'),...(od.courier_id&&ch?[nt(od.courier_id,'تم سحب طلب منك','الطلب '+od.number+' أُسند إلى مندوب آخر')]:[]),db.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,details) VALUES(?,?,'assign_order','order',?,?)").bind(crypto.randomUUID(),u.id,g[1],JSON.stringify({courier_id:body.courierId,previous_courier_id:od.courier_id||null}))]);return json({ok:true});}
g=p.match(/^\/api\/orders\/([\w-]+)\/status$/);
if(g&&m==='POST'){const o=await db.prepare('SELECT * FROM orders WHERE id=?').bind(g[1]).first<any>();if(!o)return json({error:'not_found'},404);
if(u.role==='merchant'&&o.store_id!==u.store_id)return json({error:'forbidden'},403);
if(u.role==='courier'&&o.courier_id!==u.id)return json({error:'forbidden'},403);
const t=(FLOW[o.status]||[]).find(x=>x.to===body.status&&x.roles.includes(u.role));if(!t)return json({error:'transition_not_allowed'},409);
if(t.to==='with_courier'&&!o.courier_id)return json({error:'no_courier'},409);
const changed=await db.prepare('UPDATE orders SET status=? WHERE id=? AND status=?').bind(t.to,o.id,o.status).run();
if(!changed.meta.changes)return json({error:'transition_not_allowed'},409);
const ops=[db.prepare('INSERT INTO order_status_history(order_id,status,by_user) VALUES(?,?,?)').bind(o.id,t.to,u.id)];
if(t.to==='cancelled')ops.push(...restoreStock(db,o.id));
if(t.to==='with_courier')ops.push(db.prepare("UPDATE orders SET courier_response='accepted' WHERE id=?").bind(o.id));
if(o.courier_id&&u.id!==o.courier_id&&(t.to==='ready'||t.to==='cancelled'))ops.push(db.prepare('INSERT INTO notifications(id,user_id,title,body) VALUES(?,?,?,?)').bind(crypto.randomUUID(),o.courier_id,t.to==='ready'?'الطلب جاهز للاستلام':'تم إلغاء الطلب','الطلب '+o.number+': '+AR[t.to]));
if(t.to==='delivered')ops.push(db.prepare('INSERT OR IGNORE INTO courier_earnings(id,order_id,courier_id,amount) VALUES(?,?,?,?)').bind(crypto.randomUUID(),o.id,o.courier_id,o.delivery_fee));
if(o.customer_id)ops.push(db.prepare('INSERT INTO notifications(id,user_id,title,body) VALUES(?,?,?,?)').bind(crypto.randomUUID(),o.customer_id,'تحديث حالة الطلب','طلبك '+o.number+': '+(AR[t.to]||t.to)));
await db.batch(ops);return json({ok:true,status:t.to});}
if(p.startsWith('/api/admin/')){const a=await admin(env,u,r,p,m,body,hash);if(a)return a;}
return json({error:'not_found'},404);
}catch(e){return json({error:'server_error'},500);}}};
