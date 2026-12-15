import type {Env,U} from './index.ts';
import {itemsWithOptions,groupsOf,manage} from './options.ts';
const json=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json'}});
const MAGIC:Record<string,number[]>={'image/jpeg':[0xff,0xd8,0xff],'image/png':[0x89,0x50,0x4e,0x47],'image/webp':[0x52,0x49,0x46,0x46]};
const PUBSET=['app_name','phone','whatsapp','address','default_fee','privacy','terms','hero_image_url','hero_title','hero_subtitle'];
// مسارات عامة (بدون تسجيل دخول): الكتالوج، الصور، التحقق من الكوبون
export async function pub(env:Env,p:string,m:string,body:any):Promise<Response|null>{const db=env.DB;
if(m==='GET'){
if(p==='/api/categories')return json((await db.prepare('SELECT id,name,image_url FROM categories WHERE visible=1 ORDER BY sort').all()).results);
if(p==='/api/zones')return json((await db.prepare('SELECT id,name,city,fee,min_order FROM delivery_zones WHERE active=1').all()).results);
if(p==='/api/banners')return json((await db.prepare('SELECT id,title,image_url,link FROM banners WHERE active=1 ORDER BY sort').all()).results);
if(p==='/api/offers')return json((await db.prepare("SELECT id,store_id,title,discount_pct,discount_amount FROM offers WHERE active=1 AND (starts_at IS NULL OR starts_at<=datetime('now')) AND (ends_at IS NULL OR ends_at>=datetime('now'))").all()).results);
if(p==='/api/settings/public'){const r=(await db.prepare('SELECT key,value FROM settings').all<any>()).results;return json(Object.fromEntries(r.filter(x=>PUBSET.includes(x.key)).map(x=>[x.key,x.value])));}
let g=p.match(/^\/api\/img\/([\w-]+)$/);
if(g){const i=await db.prepare('SELECT mime,data FROM images WHERE id=?').bind(g[1]).first<any>();if(!i)return json({error:'not_found'},404);
const bin=Uint8Array.from(atob(i.data),c=>c.charCodeAt(0));return new Response(bin,{headers:{'content-type':i.mime,'cache-control':'public, max-age=31536000, immutable','x-content-type-options':'nosniff'}});}
g=p.match(/^\/api\/products\/([\w-]+)$/);
if(g){const pr=await db.prepare('SELECT p.id,p.store_id,p.name,p.description,p.image_url,p.price,p.sale_price,p.stock,p.section,s.name store_name,s.open store_open FROM products p JOIN stores s ON s.id=p.store_id WHERE p.id=? AND p.available=1 AND s.active=1').bind(g[1]).first<any>();return pr?json({...pr,groups:await groupsOf(db,pr.id,true)}):json({error:'not_found'},404);}
g=p.match(/^\/api\/stores\/([\w-]+)\/reviews$/);
if(g){const rows=(await db.prepare("SELECT r.rating,r.comment,r.created_at,u.name customer_name FROM reviews r LEFT JOIN users u ON u.id=r.user_id WHERE r.store_id=? ORDER BY r.created_at DESC LIMIT 30").bind(g[1]).all()).results;return json(rows);}
g=p.match(/^\/api\/stores\/([\w-]+)$/);
if(g){const s=await db.prepare('SELECT s.id,s.category_id,s.name,s.description,s.logo_url,s.cover_url,s.phone,s.address,s.hours,s.open,(SELECT ROUND(AVG(rating),1) FROM reviews WHERE store_id=s.id) rating,(SELECT COUNT(*) FROM reviews WHERE store_id=s.id) reviews FROM stores s WHERE s.id=? AND s.active=1').bind(g[1]).first();return s?json(s):json({error:'not_found'},404);}}
if(p==='/api/coupons/validate'&&m==='POST'){const sub=Number(body.subtotal)||0;
const c=await db.prepare("SELECT * FROM coupons WHERE code=? AND active=1 AND (expires_at IS NULL OR expires_at>=datetime('now')) AND (max_uses IS NULL OR used<max_uses)").bind(String(body.code||'')).first<any>();
if(!c||sub<c.min_order)return json({error:'bad_coupon'},400);return json({code:c.code,discount:Math.round(Math.min(sub,c.discount_pct?sub*c.discount_pct/100:c.discount_amount||0)*100)/100});}
return null;}
// مسارات تتطلب تسجيل دخول: رفع الصور، تفاصيل الطلب، التاجر، المندوب، دفع المندوبين
export async function extra(env:Env,u:U,p:string,m:string,body:any,url:URL):Promise<Response|null>{const db=env.DB;
{if(u.role==='admin'&&p.startsWith('/api/manage/')){const me=await db.prepare("SELECT permissions FROM users WHERE id=? AND role='admin'").bind(u.id).first<any>();if(me?.permissions&&!JSON.parse(me.permissions).includes('settings'))return json({error:'forbidden'},403);}const x=await manage(env,u,p,m,body);if(x)return x;}
const pdm=p.match(/^\/api\/admin\/products\/([\w-]+)$/);
if(pdm&&m==='DELETE'&&(u.role==='admin'||(u.role==='merchant'&&u.store_id))){if(u.role==='admin'){const me=await db.prepare("SELECT permissions FROM users WHERE id=? AND role='admin'").bind(u.id).first<any>();if(me?.permissions&&!JSON.parse(me.permissions).includes('settings'))return json({error:'forbidden'},403);}const pr=await db.prepare('SELECT store_id FROM products WHERE id=?').bind(pdm[1]).first<any>();if(!pr||(u.role==='merchant'&&pr.store_id!==u.store_id))return json({error:'not_found'},404);
await db.batch([db.prepare('DELETE FROM product_options WHERE product_id=?').bind(pdm[1]),db.prepare('DELETE FROM option_groups WHERE product_id=?').bind(pdm[1]),db.prepare('DELETE FROM products WHERE id=?').bind(pdm[1])]);return json({ok:true});}
if(p==='/api/me'&&m==='GET')return json(await db.prepare('SELECT id,name,phone,role FROM users WHERE id=?').bind(u.id).first());
if(p==='/api/upload'&&m==='POST'){if(!['admin','merchant','courier'].includes(u.role))return json({error:'forbidden'},403);if(u.role==='admin'){const me=await db.prepare("SELECT permissions FROM users WHERE id=? AND role='admin'").bind(u.id).first<any>();if(me?.permissions&&!JSON.parse(me.permissions).includes('settings'))return json({error:'forbidden'},403);}
const mm=String(body.data||'').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);if(!mm)return json({error:'invalid_image'},400);
if(mm[2].length>1_400_000)return json({error:'too_large',maxKB:1000},413);
let head:Uint8Array;try{head=Uint8Array.from(atob(mm[2].slice(0,16)),c=>c.charCodeAt(0));}catch{return json({error:'invalid_image'},400);}
if(!MAGIC[mm[1]].every((b,i)=>head[i]===b))return json({error:'invalid_image'},400);
const id=crypto.randomUUID();await db.prepare('INSERT INTO images(id,mime,data,owner_id) VALUES(?,?,?,?)').bind(id,mm[1],mm[2],u.id).run();return json({id,url:'/api/img/'+id},201);}
let g=p.match(/^\/api\/orders\/([\w-]+)$/);
if(g&&m==='GET'){const o=await db.prepare('SELECT o.*,s.name store_name,s.phone store_phone,s.address store_address,c.customer_name,c.phone,c.address,c.notes,u.name courier_name FROM orders o JOIN stores s ON s.id=o.store_id LEFT JOIN checkouts c ON c.id=o.checkout_id LEFT JOIN users u ON u.id=o.courier_id WHERE o.id=?').bind(g[1]).first<any>();
if(!o||(u.role==='customer'&&o.customer_id!==u.id)||(u.role==='merchant'&&o.store_id!==u.store_id)||(u.role==='courier'&&o.courier_id!==u.id))return json({error:'not_found'},404);
const rv=!!(await db.prepare('SELECT 1 FROM reviews WHERE order_id=?').bind(o.id).first());if(u.role==='courier'||u.role==='customer'){delete o.commission;delete o.customer_id;}return json({...o,reviewed:rv,items:await itemsWithOptions(db,o.id),history:(await db.prepare('SELECT status,at FROM order_status_history WHERE order_id=? ORDER BY id').bind(o.id).all()).results});}
if(u.role==='merchant'&&u.store_id){
if(p==='/api/merchant/store'&&m==='GET')return json(await db.prepare('SELECT id,category_id,name,description,logo_url,cover_url,phone,address,hours,open,active,commission_pct,all_zones FROM stores WHERE id=?').bind(u.store_id).first());
if(p==='/api/merchant/store'&&m==='PUT'){const F=['name','description','phone','address','hours','logo_url','cover_url','open'],cols=F.filter(c=>body[c]!==undefined);if(!cols.length||(body.name!==undefined&&!String(body.name).trim()))return json({error:'invalid_input'},400);
await db.prepare(`UPDATE stores SET ${cols.map(c=>c+'=?').join(',')} WHERE id=?`).bind(...cols.map(c=>c==='open'?(body.open?1:0):body[c]),u.store_id).run();return json({ok:true});}
if(p==='/api/merchant/reports'&&m==='GET'){const q=url.searchParams,D=/^\d{4}-\d\d-\d\d$/,to=q.get('to')||new Date().toISOString().slice(0,10),from=q.get('from')||new Date(Date.now()-29*864e5).toISOString().slice(0,10);
if(!D.test(from)||!D.test(to))return json({error:'invalid_date'},400);
if(q.get('format')==='csv'){const rows=(await db.prepare('SELECT number,status,subtotal,offer_discount,coupon_discount,delivery_fee,total,commission,created_at FROM orders WHERE store_id=? AND date(created_at) BETWEEN ? AND ? ORDER BY created_at DESC').bind(u.store_id,from,to).all<any>()).results;
const esc=(v:any)=>'"'+String(v??'').replace(/"/g,'""')+'"',h=Object.keys(rows[0]||{number:1});return new Response('\ufeff'+[h.join(','),...rows.map(r=>h.map(k=>esc(r[k])).join(','))].join('\n'),{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename=orders.csv'}});}
const daily=(await db.prepare("SELECT date(created_at) day,COUNT(*) orders,COALESCE(SUM(subtotal-offer_discount),0) sales,COALESCE(SUM(commission),0) commission FROM orders WHERE store_id=? AND status='delivered' AND date(created_at) BETWEEN ? AND ? GROUP BY day ORDER BY day").bind(u.store_id,from,to).all()).results;
const byStatus=(await db.prepare('SELECT status,COUNT(*) n FROM orders WHERE store_id=? AND date(created_at) BETWEEN ? AND ? GROUP BY status').bind(u.store_id,from,to).all()).results;
const top=(await db.prepare("SELECT i.name,SUM(i.qty) qty,SUM(i.qty*i.unit_price) revenue FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.store_id=? AND o.status='delivered' AND date(o.created_at) BETWEEN ? AND ? GROUP BY i.product_id,i.name ORDER BY revenue DESC LIMIT 10").bind(u.store_id,from,to).all()).results;
return json({from,to,daily,byStatus,top});}
if(p==='/api/merchant/summary'&&m==='GET'){const f=await db.prepare("SELECT COUNT(*) orders,COALESCE(SUM(subtotal-offer_discount),0) sales,COALESCE(SUM(commission),0) commission,(SELECT COALESCE(SUM(amount),0) FROM merchant_settlements WHERE store_id=?) settled FROM orders WHERE store_id=? AND status='delivered'").bind(u.store_id,u.store_id).first<any>();
const bs=(await db.prepare('SELECT status,COUNT(*) n FROM orders WHERE store_id=? GROUP BY status').bind(u.store_id).all()).results;const td=await db.prepare("SELECT COUNT(*) orders,COALESCE(SUM(CASE WHEN status='delivered' THEN subtotal-offer_discount END),0) sales FROM orders WHERE store_id=? AND date(created_at)=date('now')").bind(u.store_id).first();
return json({...f!,byStatus:bs,today:td,due:Math.round((f!.sales-f!.commission-f!.settled)*100)/100,settlements:(await db.prepare('SELECT amount,note,created_at FROM merchant_settlements WHERE store_id=? ORDER BY created_at DESC LIMIT 50').bind(u.store_id).all()).results});}}
if(u.role==='courier'){
if(p==='/api/courier/status'&&m==='PUT'){if(!['available','busy','offline'].includes(body.status))return json({error:'invalid_input'},400);
await db.prepare('INSERT INTO couriers(user_id,status) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET status=excluded.status').bind(u.id,body.status).run();return json({ok:true});}
if(p==='/api/courier/earnings'&&m==='GET'){const t=await db.prepare('SELECT COALESCE(SUM(CASE WHEN paid=0 THEN amount END),0) unpaid,COALESCE(SUM(CASE WHEN paid=1 THEN amount END),0) paid FROM courier_earnings WHERE courier_id=?').bind(u.id).first<any>();
return json({...t!,list:(await db.prepare('SELECT e.amount,e.paid,e.created_at,o.number FROM courier_earnings e JOIN orders o ON o.id=e.order_id WHERE e.courier_id=? ORDER BY e.created_at DESC LIMIT 100').bind(u.id).all()).results});}}
if(u.role==='admin'){
if(p.startsWith('/api/admin/reports/')){const me=await db.prepare("SELECT permissions FROM users WHERE id=? AND role='admin'").bind(u.id).first<any>();if(me?.permissions&&!JSON.parse(me.permissions).includes('reports'))return json({error:'forbidden'},403);}
if(p==='/api/admin/courier-payouts'&&m==='POST'){const me=await db.prepare("SELECT permissions FROM users WHERE id=? AND role='admin'").bind(u.id).first<any>();if(me?.permissions&&!JSON.parse(me.permissions).includes('finance'))return json({error:'forbidden'},403);if(!body.courier_id)return json({error:'invalid_input'},400);
const rs=await db.batch([db.prepare("UPDATE payout_requests SET status='approved',handled_at=datetime('now'),paid_amount=(SELECT COALESCE(SUM(amount),0) FROM courier_earnings WHERE courier_id=? AND paid=0) WHERE courier_id=? AND status='pending'").bind(body.courier_id,body.courier_id),db.prepare("UPDATE courier_earnings SET paid=1,paid_at=datetime('now') WHERE courier_id=? AND paid=0").bind(body.courier_id)]);return json({ok:true,paidCount:rs[1].meta.changes});}
if(p==='/api/admin/reports/couriers'&&m==='GET')return json((await db.prepare("SELECT u.name,COUNT(o.id) delivered,COALESCE(SUM(o.delivery_fee),0) fees FROM users u LEFT JOIN orders o ON o.courier_id=u.id AND o.status='delivered' WHERE u.role='courier' GROUP BY u.id").all()).results);
if(p==='/api/admin/reports/stores'&&m==='GET')return json((await db.prepare("SELECT s.name,COUNT(o.id) delivered,COALESCE(SUM(o.subtotal-o.offer_discount),0) sales,COALESCE(SUM(o.commission),0) commission FROM stores s LEFT JOIN orders o ON o.store_id=s.id AND o.status='delivered' GROUP BY s.id").all()).results);}
return null;}
