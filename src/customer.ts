import type {Env,U} from './index.ts';
import {restoreStock} from './options.ts';
const json=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json','cache-control':'no-store, max-age=0'}});
const note=(db:D1Database,uid:string,t:string,b:string)=>db.prepare('INSERT INTO notifications(id,user_id,title,body) VALUES(?,?,?,?)').bind(crypto.randomUUID(),uid,t,b);
export async function customer(env:Env,u:U,p:string,m:string,body:any):Promise<Response|null>{
const db=env.DB;
if(p==='/api/notifications'&&m==='GET')return json((await db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50').bind(u.id).all()).results);
if(p==='/api/notifications/read'&&m==='POST'){await db.prepare('UPDATE notifications SET read=1 WHERE user_id=?').bind(u.id).run();return json({ok:true});}
if(u.role!=='customer')return null;
if(p==='/api/me/orders'&&m==='GET')return json((await db.prepare("SELECT o.id,o.number,o.store_id,o.status,o.subtotal,o.offer_discount,o.coupon_discount,o.coupon_code,o.delivery_fee,o.total,o.created_at,s.name store_name FROM orders o JOIN stores s ON s.id=o.store_id WHERE o.customer_id=? ORDER BY o.created_at DESC LIMIT 100").bind(u.id).all()).results);
if(p==='/api/me/addresses'&&m==='GET')return json((await db.prepare('SELECT * FROM addresses WHERE user_id=?').bind(u.id).all()).results);
if(p==='/api/me/addresses'&&m==='POST'){if(!String(body.details||'').trim())return json({error:'invalid_input'},400);
const id=crypto.randomUUID();await db.prepare('INSERT INTO addresses(id,user_id,label,details,zone_id) VALUES(?,?,?,?,?)').bind(id,u.id,body.label||null,String(body.details),body.zone_id||null).run();return json({id},201);}
let g=p.match(/^\/api\/me\/addresses\/([\w-]+)$/);
if(g&&m==='DELETE'){await db.prepare('DELETE FROM addresses WHERE id=? AND user_id=?').bind(g[1],u.id).run();return json({ok:true});}
g=p.match(/^\/api\/orders\/([\w-]+)\/(cancel|review)$/);
if(g&&m==='POST'){const o=await db.prepare('SELECT * FROM orders WHERE id=? AND customer_id=?').bind(g[1],u.id).first<any>();if(!o)return json({error:'not_found'},404);
if(g[2]==='cancel'){if(o.status!=='new')return json({error:'cannot_cancel'},409);
const changed=await db.prepare("UPDATE orders SET status='cancelled' WHERE id=? AND status='new'").bind(o.id).run();
if(!changed.meta.changes)return json({error:'cannot_cancel'},409);
await db.batch([db.prepare("INSERT INTO order_status_history(order_id,status,by_user) VALUES(?,'cancelled',?)").bind(o.id,u.id),
db.prepare("INSERT INTO notifications(id,user_id,title,body) SELECT lower(hex(randomblob(16))),id,'إلغاء طلب','تم إلغاء الطلب '||? FROM users WHERE role='admin' OR (role='merchant' AND store_id=?)").bind(o.number,o.store_id),...restoreStock(db,o.id)]);return json({ok:true});}
const r=Math.floor(Number(body.rating));if(o.status!=='delivered'||!(r>=1&&r<=5))return json({error:'invalid_input'},400);
await db.prepare('INSERT INTO reviews(id,order_id,store_id,user_id,rating,comment) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),o.id,o.store_id,u.id,r,body.comment||null).run();return json({ok:true},201);}
return null;}
