import type {Env,U} from './index.ts';
const json=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json','cache-control':'no-store, max-age=0'}});
const r2=(n:number)=>Math.round(n*100)/100;
export type Opt={group_name:string;name:string;price_delta:number};
// التحقق من اختيارات المنتج وحساب السعر الإضافي (السيرفر فقط؛ لا يُقبل أي سعر من العميل)
export async function resolveOptions(db:D1Database,pid:string,ids:unknown):Promise<{error:string;group?:string}|{extra:number;opts:Opt[]}>{
const sel=Array.isArray(ids)?[...new Set(ids.map(String))]:[];
const gs=(await db.prepare('SELECT * FROM option_groups WHERE product_id=?').bind(pid).all<any>()).results;
const cs=(await db.prepare('SELECT * FROM product_options WHERE product_id=? AND group_id IS NOT NULL').bind(pid).all<any>()).results;
const chosen:any[]=[];for(const id of sel){const c=cs.find(x=>x.id===id);if(!c||!c.available)return{error:'bad_option'};chosen.push(c);}
let extra=0;const opts:Opt[]=[];
for(const g of gs){const n=chosen.filter(c=>c.group_id===g.id);
if(g.required&&n.length<1)return{error:'option_required',group:g.name};
if(n.length>(g.multiple?(g.max_select||999):1))return{error:'too_many_options',group:g.name};
for(const c of n){extra+=c.price_delta;opts.push({group_name:g.name,name:c.name,price_delta:c.price_delta});}}
return{extra:r2(extra),opts};}
export async function itemsWithOptions(db:D1Database,orderId:string){
const items=(await db.prepare('SELECT id,name,unit_price,qty FROM order_items WHERE order_id=?').bind(orderId).all<any>()).results;
const os=(await db.prepare('SELECT order_item_id,group_name,name,price_delta FROM order_item_options WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=?)').bind(orderId).all<any>()).results;
return items.map(i=>({name:i.name,unit_price:i.unit_price,qty:i.qty,options:os.filter(o=>o.order_item_id===i.id).map(o=>({group_name:o.group_name,name:o.name,price_delta:o.price_delta}))}));}
// إرجاع المخزون مرة واحدة فقط: مشروط بأن الطلب ملغى فعلاً ولم يُرجَع من قبل (يعمل ضمن نفس الـ batch)
export const restoreStock=(db:D1Database,o:string)=>[
db.prepare("UPDATE products SET stock=stock+COALESCE((SELECT SUM(qty) FROM order_items WHERE order_id=? AND product_id=products.id),0) WHERE stock IS NOT NULL AND id IN (SELECT product_id FROM order_items WHERE order_id=?) AND EXISTS(SELECT 1 FROM orders WHERE id=? AND status='cancelled' AND stock_restored=0)").bind(o,o,o),
db.prepare("UPDATE orders SET stock_restored=1 WHERE id=? AND status='cancelled'").bind(o)];
export async function groupsOf(db:D1Database,pid:string,onlyAvail:boolean){
const gs=(await db.prepare('SELECT id,name,required,multiple,max_select,sort FROM option_groups WHERE product_id=? ORDER BY sort,rowid').bind(pid).all<any>()).results;
const cs=(await db.prepare(`SELECT id,group_id,name,price_delta,available FROM product_options WHERE product_id=? AND group_id IS NOT NULL${onlyAvail?' AND available=1':''} ORDER BY sort,rowid`).bind(pid).all<any>()).results;
return gs.map(g=>({...g,choices:cs.filter(c=>c.group_id===g.id)}));}
// إدارة الخيارات والإضافات (مدير أو تاجر لمنتجات محله فقط)
export async function manage(env:Env,u:U,p:string,m:string,body:any):Promise<Response|null>{const db=env.DB;
if(!p.startsWith('/api/manage/'))return null;if(u.role!=='admin'&&!(u.role==='merchant'&&u.store_id))return json({error:'forbidden'},403);
const mine=(sid:string)=>u.role==='admin'||sid===u.store_id;const nf=json({error:'not_found'},404);
const name=String(body?.name??'').trim();const bad=()=>json({error:'invalid_input'},400);
const pd=body?.price_delta===undefined?0:Number(body.price_delta);
let g=p.match(/^\/api\/manage\/products\/([\w-]+)\/(options|option-groups)$/);
if(g){const pr=await db.prepare('SELECT id,store_id FROM products WHERE id=?').bind(g[1]).first<any>();if(!pr||!mine(pr.store_id))return nf;
if(g[2]==='options'&&m==='GET')return json(await groupsOf(db,pr.id,false));
if(g[2]==='option-groups'&&m==='POST'){if(!name||name.length>80)return bad();const mult=body.multiple?1:0,mx=mult&&body.max_select?Math.floor(Number(body.max_select)):null;if(mx!==null&&!(mx>=1))return bad();
const id=crypto.randomUUID();await db.prepare('INSERT INTO option_groups(id,product_id,name,required,multiple,max_select,sort) VALUES(?,?,?,?,?,?,?)').bind(id,pr.id,name,body.required?1:0,mult,mx,Number(body.sort)||0).run();return json({id},201);}}
g=p.match(/^\/api\/manage\/option-groups\/([\w-]+)(\/choices)?$/);
if(g){const gr=await db.prepare('SELECT g.*,p.store_id FROM option_groups g JOIN products p ON p.id=g.product_id WHERE g.id=?').bind(g[1]).first<any>();if(!gr||!mine(gr.store_id))return nf;
if(g[2]&&m==='POST'){if(!name||name.length>80||!(pd>=0&&pd<=10000))return bad();const id=crypto.randomUUID();
await db.prepare('INSERT INTO product_options(id,product_id,name,price_delta,group_id,available,sort) VALUES(?,?,?,?,?,1,?)').bind(id,gr.product_id,name,r2(pd),gr.id,Number(body.sort)||0).run();return json({id},201);}
if(!g[2]&&m==='PUT'){const mult=body.multiple===undefined?gr.multiple:body.multiple?1:0,mx=mult?(body.max_select===undefined?gr.max_select:body.max_select?Math.floor(Number(body.max_select)):null):null;if(mx!==null&&!(mx>=1))return bad();
await db.prepare('UPDATE option_groups SET name=?,required=?,multiple=?,max_select=? WHERE id=?').bind(name||gr.name,body.required===undefined?gr.required:body.required?1:0,mult,mx,gr.id).run();return json({ok:true});}
if(!g[2]&&m==='DELETE'){await db.batch([db.prepare('DELETE FROM product_options WHERE group_id=?').bind(gr.id),db.prepare('DELETE FROM option_groups WHERE id=?').bind(gr.id)]);return json({ok:true});}}
g=p.match(/^\/api\/manage\/option-choices\/([\w-]+)$/);
if(g){const c=await db.prepare('SELECT o.*,p.store_id FROM product_options o JOIN products p ON p.id=o.product_id WHERE o.id=?').bind(g[1]).first<any>();if(!c||!mine(c.store_id))return nf;
if(m==='PUT'){const d=body.price_delta===undefined?c.price_delta:pd;if(!(d>=0&&d<=10000))return bad();
await db.prepare('UPDATE product_options SET name=?,price_delta=?,available=? WHERE id=?').bind(name||c.name,r2(d),body.available===undefined?c.available:body.available?1:0,c.id).run();return json({ok:true});}
if(m==='DELETE'){await db.prepare('DELETE FROM product_options WHERE id=?').bind(c.id).run();return json({ok:true});}}
g=p.match(/^\/api\/manage\/stores\/([\w-]+)\/zones$/);
if(g){if(!mine(g[1]))return nf;const s=await db.prepare('SELECT id,all_zones FROM stores WHERE id=?').bind(g[1]).first<any>();if(!s)return nf;
if(m==='GET'){const sv=new Set((await db.prepare('SELECT zone_id FROM store_zones WHERE store_id=?').bind(s.id).all<any>()).results.map(x=>x.zone_id));
return json({all_zones:!!s.all_zones,zones:(await db.prepare('SELECT id,name,city,fee,min_order,active FROM delivery_zones ORDER BY rowid').all<any>()).results.map(z=>({...z,served:sv.has(z.id)}))});}
if(m==='PUT'){const all=body.all_zones?1:0,ids=Array.isArray(body.zone_ids)?[...new Set(body.zone_ids.map(String))]:[];
if(!all){if(!ids.length)return json({error:'no_zones'},400);const ex=(await db.prepare(`SELECT id FROM delivery_zones WHERE id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all()).results.length;if(ex!==ids.length)return json({error:'bad_zone'},400);}
await db.batch([db.prepare('UPDATE stores SET all_zones=? WHERE id=?').bind(all,s.id),db.prepare('DELETE FROM store_zones WHERE store_id=?').bind(s.id),...(all?[]:ids.map(z=>db.prepare('INSERT INTO store_zones(store_id,zone_id) VALUES(?,?)').bind(s.id,z)))]);return json({ok:true});}}
return null;}
