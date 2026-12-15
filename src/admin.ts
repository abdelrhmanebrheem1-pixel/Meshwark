import type {Env,U} from './index.ts';
import {itemsWithOptions} from './options.ts';
const json=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json','cache-control':'no-store, max-age=0'}});

// صلاحيات لوحة الإدارة: المدير الرئيسي permissions=NULL، والمدير الفرعي يملك قائمة صريحة.
const PERM:Record<string,string>={
'/api/admin/stats':'dashboard','/api/admin/session':'dashboard',
'/api/admin/orders':'orders','/api/admin/assignment-couriers':'orders',
'/api/admin/customers':'customers','/api/admin/reviews':'reviews',
'/api/admin/reports/overview':'reports','/api/admin/audit':'audit',
'/api/admin/team':'team','/api/admin/payout-requests':'finance',
'/api/admin/courier-payouts':'finance','/api/admin/finance':'finance',
'/api/admin/settlements':'finance','/api/admin/settings':'settings'
};
const csv=(rows:any[],fallback:string[])=>{
 const h=rows.length?Object.keys(rows[0]):fallback;
 const q=(v:any)=>'"'+String(v??'').replace(/"/g,'""')+'"';
 return new Response('\\ufeff'+[h.map(q).join(','),...rows.map(x=>h.map(k=>q(x[k])).join(','))].join('\\n'),{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="meshwark-report.csv"'}});
};
const audit=async(db:D1Database,u:U,action:string,type:string,id:string|null,details:any)=>{
 const a=await db.prepare('SELECT name FROM users WHERE id=?').bind(u.id).first<any>();
 await db.prepare('INSERT INTO audit_logs(id,actor_id,actor_name,action,entity_type,entity_id,details) VALUES(?,?,?,?,?,?,?)')
 .bind(crypto.randomUUID(),u.id,a?.name||'مدير',action,type,id,JSON.stringify(details||{})).run();
};

// موارد CRUD: الأعمدة المسموحة فقط (قائمة بيضاء) + الأدوار + هل تُقيَّد بمحل التاجر
const R:Record<string,{t:string;c:string[];roles:string[];scope?:boolean}>={
categories:{t:'categories',c:['name','image_url','sort','visible'],roles:['admin']},
stores:{t:'stores',c:['category_id','name','description','logo_url','cover_url','phone','address','commission_pct','open','active','hours'],roles:['admin']},
products:{t:'products',c:['store_id','name','description','image_url','price','sale_price','available','featured','sort','stock','section'],roles:['admin','merchant'],scope:true},
offers:{t:'offers',c:['store_id','title','discount_pct','discount_amount','starts_at','ends_at','active'],roles:['admin','merchant'],scope:true},
zones:{t:'delivery_zones',c:['name','city','fee','min_order','active'],roles:['admin']},
coupons:{t:'coupons',c:['code','discount_pct','discount_amount','min_order','max_uses','expires_at','active'],roles:['admin']},
banners:{t:'banners',c:['title','image_url','link','sort','active'],roles:['admin']}};
export async function admin(env:Env,u:U,r:Request,p:string,m:string,body:any,hash:(p:string)=>Promise<string>):Promise<Response|null>{
const db=env.DB,url=new URL(r.url);
try{
if(p.startsWith('/api/admin/')){
 if(u.role==='admin'){
  const me=await db.prepare("SELECT permissions FROM users WHERE id=? AND role='admin'").bind(u.id).first<any>();
  let perms:string[]|null=null;try{perms=me?.permissions?JSON.parse(me.permissions):null;}catch{perms=[];}
  const key=PERM[p]||(p.startsWith('/api/admin/reports/')?'reports':p.startsWith('/api/admin/orders/')?'orders':p.startsWith('/api/admin/assignment-couriers')?'orders':p.startsWith('/api/admin/users')?'users':p.startsWith('/api/admin/team')?'team':p.startsWith('/api/admin/payout-requests')?'finance':p.startsWith('/api/admin/')?'settings':'dashboard');
  if(p!=='/api/admin/session'&&perms!==null&&!perms.includes(key))return json({error:'forbidden',permission:key},403);
 }else{
  const mm=p.match(/^\/api\/admin\/(\w+)/),cfg=mm&&R[mm[1]];
  if(!cfg||!cfg.roles.includes(u.role))return json({error:'forbidden'},403);
 }
}
if(p==='/api/admin/session'&&m==='GET'){
 const me=await db.prepare("SELECT id,name,phone,permissions FROM users WHERE id=? AND role='admin'").bind(u.id).first<any>();
 let permissions:string[]|null=null;try{permissions=me?.permissions?JSON.parse(me.permissions):null;}catch{permissions=[];}
 return json({id:me?.id,name:me?.name,phone:me?.phone,permissions});
}
if(p==='/api/admin/customers'&&m==='GET'){
 const q=String(url.searchParams.get('q')||'').trim().slice(0,80),pg=Math.max(1,Number(url.searchParams.get('page'))||1);
 const rows=(await db.prepare(`SELECT u.id,u.name,u.phone,u.active,u.created_at,COUNT(o.id) orders,COALESCE(SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END),0) spent,MAX(o.created_at) last_order
 FROM users u LEFT JOIN orders o ON o.customer_id=u.id WHERE u.role='customer' AND (?='' OR u.name LIKE ? OR u.phone LIKE ?) GROUP BY u.id ORDER BY u.created_at DESC LIMIT 50 OFFSET ?`)
 .bind(q,'%'+q+'%','%'+q+'%',(pg-1)*50).all()).results;
 return json(rows);
}
if(p==='/api/admin/reviews'&&m==='GET'){
 const q=String(url.searchParams.get('q')||'').trim().slice(0,80),rating=Number(url.searchParams.get('rating'))||0;
 const rows=(await db.prepare(`SELECT r.id,r.rating,r.comment,r.created_at,s.name store_name,u.name customer_name,u.phone,o.number order_number
 FROM reviews r LEFT JOIN stores s ON s.id=r.store_id LEFT JOIN users u ON u.id=r.user_id LEFT JOIN orders o ON o.id=r.order_id
 WHERE (?=0 OR r.rating=?) AND (?='' OR s.name LIKE ? OR u.name LIKE ? OR r.comment LIKE ?)
 ORDER BY r.created_at DESC LIMIT 300`).bind(rating,rating,q,'%'+q+'%','%'+q+'%','%'+q+'%').all()).results;
 return json(rows);
}
if(p==='/api/admin/assignment-couriers'&&m==='GET'){
 return json((await db.prepare(`SELECT u.id,u.name,u.phone,u.active,COALESCE(c.status,'offline') status,
 (SELECT COUNT(*) FROM orders o WHERE o.courier_id=u.id AND o.status NOT IN('delivered','cancelled')) active_orders
 FROM users u LEFT JOIN couriers c ON c.user_id=u.id WHERE u.role='courier' ORDER BY u.active DESC,u.name`).all()).results);
}
if(p==='/api/admin/reports/overview'&&m==='GET'){
 const from=url.searchParams.get('from')||'0000-01-01',to=url.searchParams.get('to')||'9999-12-31';
 if((from!=='0000-01-01'&&!/^\d{4}-\d\d-\d\d$/.test(from))||(to!=='9999-12-31'&&!/^\d{4}-\d\d-\d\d$/.test(to)))return json({error:'invalid_date'},400);
 const store=url.searchParams.get('store_id')||'',courier=url.searchParams.get('courier_id')||'',status=url.searchParams.get('status')||'';
 const where="date(o.created_at) BETWEEN ? AND ? AND (?='' OR o.store_id=?) AND (?='' OR o.courier_id=?) AND (?='' OR o.status=?)";
 const b=[from,to,store,store,courier,courier,status,status];
 const rows=(await db.prepare(`SELECT o.number,o.status,s.name store_name,COALESCE(cu.name,'') courier_name,COALESCE(u.name,c.customer_name,'') customer_name,o.subtotal,o.offer_discount,o.coupon_discount,o.delivery_fee,o.total,o.commission,o.created_at
 FROM orders o JOIN stores s ON s.id=o.store_id LEFT JOIN users cu ON cu.id=o.courier_id LEFT JOIN users u ON u.id=o.customer_id LEFT JOIN checkouts c ON c.id=o.checkout_id WHERE ${where} ORDER BY o.created_at DESC`).bind(...b).all()).results;
 if(url.searchParams.get('format')==='csv')return csv(rows,['number','status','store_name','courier_name','customer_name','total','created_at']);
 const daily=(await db.prepare(`SELECT date(o.created_at) day,COUNT(*) orders,COALESCE(SUM(o.total),0) revenue,COALESCE(SUM(o.commission),0) commissions FROM orders o WHERE ${where} GROUP BY date(o.created_at) ORDER BY day`).bind(...b).all()).results;
 const byStatus=(await db.prepare(`SELECT o.status,COUNT(*) n FROM orders o WHERE ${where} GROUP BY o.status`).bind(...b).all()).results;
 const byStore=(await db.prepare(`SELECT s.id,s.name,COUNT(o.id) orders,COALESCE(SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END),0) revenue,COALESCE(SUM(CASE WHEN o.status='delivered' THEN o.commission ELSE 0 END),0) commissions FROM orders o JOIN stores s ON s.id=o.store_id WHERE ${where} GROUP BY s.id ORDER BY revenue DESC`).bind(...b).all()).results;
 const byCourier=(await db.prepare(`SELECT cu.id,cu.name,COUNT(o.id) orders,COALESCE(SUM(CASE WHEN o.status='delivered' THEN o.delivery_fee ELSE 0 END),0) delivery_fees FROM orders o JOIN users cu ON cu.id=o.courier_id WHERE ${where} GROUP BY cu.id ORDER BY orders DESC`).bind(...b).all()).results;
 const byCustomer=(await db.prepare(`SELECT COALESCE(u.id,'') id,COALESCE(u.name,c.customer_name,'عميل زائر') name,COUNT(o.id) orders,COALESCE(SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END),0) spent FROM orders o LEFT JOIN users u ON u.id=o.customer_id LEFT JOIN checkouts c ON c.id=o.checkout_id WHERE ${where} GROUP BY COALESCE(u.id,c.phone) ORDER BY spent DESC LIMIT 20`).bind(...b).all()).results;
 const storeDues=(await db.prepare(`SELECT s.id,s.name,COALESCE(SUM(CASE WHEN o.status='delivered' THEN o.subtotal-o.offer_discount-o.commission ELSE 0 END),0) gross_due,(SELECT COALESCE(SUM(ms.amount),0) FROM merchant_settlements ms WHERE ms.store_id=s.id AND date(ms.created_at) BETWEEN ? AND ?) settled FROM stores s LEFT JOIN orders o ON o.store_id=s.id AND date(o.created_at) BETWEEN ? AND ? WHERE (?='' OR s.id=?) GROUP BY s.id`).bind(from,to,from,to,store,store).all()).results.map((x:any)=>({...x,due:Math.round((x.gross_due-x.settled)*100)/100}));
 const courierDues=(await db.prepare(`SELECT u.id,u.name,COALESCE(SUM(CASE WHEN e.paid=0 THEN e.amount ELSE 0 END),0) unpaid,COALESCE(SUM(CASE WHEN e.paid=1 THEN e.amount ELSE 0 END),0) paid FROM users u LEFT JOIN courier_earnings e ON e.courier_id=u.id AND date(e.created_at) BETWEEN ? AND ? WHERE u.role='courier' AND (?='' OR u.id=?) GROUP BY u.id`).bind(from,to,courier,courier).all()).results;
 const sums=rows.reduce((a:any,x:any)=>{a.orders++;a.revenue+=Number(x.total)||0;if(x.status==='delivered'){a.delivered++;a.commissions+=Number(x.commission)||0;}return a;},{orders:0,delivered:0,revenue:0,commissions:0});
 return json({from,to,sums,daily,byStatus,byStore,byCourier,byCustomer,storeDues,courierDues,rows:rows.slice(0,500)});
}
if(p==='/api/admin/audit'&&m==='GET'){
 const rows=(await db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 300').all()).results;return json(rows);
}
if(p==='/api/admin/team'){
 const rootCheck=await db.prepare("SELECT permissions FROM users WHERE id=? AND role='admin'").bind(u.id).first<any>();if(rootCheck?.permissions!==null&&rootCheck?.permissions!==undefined)return json({error:'forbidden'},403);
 if(m==='GET')return json((await db.prepare("SELECT id,name,phone,active,permissions,created_at FROM users WHERE role='admin' ORDER BY created_at").all<any>()).results.map(x=>({...x,permissions:x.permissions?JSON.parse(x.permissions):null})));
 if(m==='POST'){
  const name=String(body.name||'').trim(),phone=String(body.phone||''),password=String(body.password||''),permissions=Array.isArray(body.permissions)?[...new Set(body.permissions.filter((x:string)=>['dashboard','orders','customers','reviews','reports','finance','users','settings','audit'].includes(x)))]:[];
  if(!name||!/^\d{10,15}$/.test(phone)||password.length<8||!permissions.length)return json({error:'invalid_input'},400);
  const id=crypto.randomUUID();await db.prepare("INSERT INTO users(id,role,name,phone,password_hash,permissions) VALUES(?,'admin',?,?,?,?)").bind(id,name,phone,await hash(password),JSON.stringify(permissions)).run();
  await audit(db,u,'create','admin',id,{name,permissions});return json({id},201);
 }
}
let tm=p.match(/^\/api\/admin\/team\/([\w-]+)$/);
if(tm&&m==='PUT'){
 const rootCheck=await db.prepare("SELECT permissions FROM users WHERE id=? AND role='admin'").bind(u.id).first<any>();if(rootCheck?.permissions!==null&&rootCheck?.permissions!==undefined)return json({error:'forbidden'},403);
 const perms=Array.isArray(body.permissions)?[...new Set(body.permissions.filter((x:string)=>['dashboard','orders','customers','reviews','reports','finance','users','settings','audit'].includes(x)))]:[];
 const active=body.active===undefined?1:(body.active?1:0);
 if(tm[1]===u.id)return json({error:'cannot_edit_self'},400);
 const x=await db.prepare("UPDATE users SET permissions=?,active=? WHERE id=? AND role='admin'").bind(JSON.stringify(perms),active,tm[1]).run();
 if(!x.meta.changes)return json({error:'not_found'},404);await audit(db,u,'update','admin',tm[1],{permissions:perms,active});return json({ok:true});
}
if(p==='/api/admin/stats'){if(u.role!=='admin')return json({error:'forbidden'},403);
const one=async(q:string)=>(await db.prepare(q).first<any>())?.v??0;
const st=(await db.prepare('SELECT status,COUNT(*) n FROM orders GROUP BY status').all()).results;
return json({byStatus:st,total:await one('SELECT COUNT(*) v FROM orders'),today:await one("SELECT COUNT(*) v FROM orders WHERE date(created_at)=date('now')"),
sales:await one("SELECT COALESCE(SUM(total),0) v FROM orders WHERE status='delivered'"),commissions:await one("SELECT COALESCE(SUM(commission),0) v FROM orders WHERE status='delivered'"),
deliveryFees:await one("SELECT COALESCE(SUM(delivery_fee),0) v FROM orders WHERE status='delivered'"),
stores:await one('SELECT COUNT(*) v FROM stores'),customers:await one("SELECT COUNT(*) v FROM users WHERE role='customer'"),couriers:await one("SELECT COUNT(*) v FROM users WHERE role='courier'"),products:await one('SELECT COUNT(*) v FROM products WHERE available=1')});}
if(p==='/api/admin/settings'){if(u.role!=='admin')return json({error:'forbidden'},403);
if(m==='GET')return json(Object.fromEntries((await db.prepare('SELECT key,value FROM settings').all<any>()).results.map(x=>[x.key,x.value])));
if(m==='PUT'){const e=Object.entries(body).filter(([k])=>/^[\w.]{1,60}$/.test(k));
await db.batch(e.map(([k,v])=>db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(k,String(v))));return json({ok:true});}}
if(p==='/api/admin/finance'&&m==='GET'){if(u.role!=='admin')return json({error:'forbidden'},403);
const sr=(await db.prepare("SELECT s.id,s.name,COALESCE(SUM(o.subtotal-o.offer_discount),0) sales,COALESCE(SUM(o.commission),0) commission,COALESCE(SUM(o.coupon_discount),0) coupons,(SELECT COALESCE(SUM(amount),0) FROM merchant_settlements WHERE store_id=s.id) settled FROM stores s LEFT JOIN orders o ON o.store_id=s.id AND o.status='delivered' GROUP BY s.id").all<any>()).results.map(x=>({...x,due:Math.round((x.sales-x.commission-x.settled)*100)/100}));
const ce=(await db.prepare('SELECT courier_id,SUM(amount) unpaid FROM courier_earnings WHERE paid=0 GROUP BY courier_id').all()).results;
return json({stores:sr,courierUnpaid:ce,officeNet:Math.round(sr.reduce((a,x)=>a+x.commission-x.coupons,0)*100)/100});}
if(p==='/api/admin/settlements'&&m==='POST'){if(u.role!=='admin')return json({error:'forbidden'},403);
const amt=Number(body.amount),idem=String(body.idem||'');if(!(amt>0)||!idem||!body.store_id)return json({error:'invalid_input'},400);
const f=await db.prepare("SELECT COALESCE(SUM(o.subtotal-o.offer_discount-o.commission),0)-(SELECT COALESCE(SUM(amount),0) FROM merchant_settlements WHERE store_id=?) due FROM orders o WHERE o.store_id=? AND o.status='delivered'").bind(body.store_id,body.store_id).first<any>();
if(amt>f.due+0.001)return json({error:'exceeds_due',due:f.due},400);
await db.prepare('INSERT INTO merchant_settlements(id,store_id,amount,note,idem) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),body.store_id,amt,body.note||null,idem).run();await audit(db,u,'settlement','store',String(body.store_id),{amount:amt,note:body.note||null});return json({ok:true},201);}
if(p==='/api/admin/reports/orders'&&m==='GET'){if(u.role!=='admin')return json({error:'forbidden'},403);
const f=url.searchParams.get('from')||'0000-01-01',t=url.searchParams.get('to')||'9999-12-31';if(!/^\d{4}-\d\d-\d\d$/.test(f)&&f!=='0000-01-01'||!/^\d{4}-\d\d-\d\d$/.test(t)&&t!=='9999-12-31')return json({error:'invalid_date'},400);
const rows=(await db.prepare("SELECT o.number,s.name store,o.status,o.subtotal,o.offer_discount,o.coupon_discount,o.delivery_fee,o.total,o.commission,o.created_at FROM orders o JOIN stores s ON s.id=o.store_id WHERE date(o.created_at) BETWEEN ? AND ? ORDER BY o.created_at DESC").bind(f,t).all<any>()).results;
if(url.searchParams.get('format')!=='csv')return json(rows);
const esc=(v:any)=>'"'+String(v??'').replace(/"/g,'""')+'"',h=Object.keys(rows[0]||{number:1});
return new Response('\ufeff'+[h.join(','),...rows.map(r=>h.map(k=>esc(r[k])).join(','))].join('\n'),{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename=orders.csv'}});}
const og=p.match(/^\/api\/admin\/orders\/([\w-]+)$/);
if(og&&m==='GET'){if(u.role!=='admin')return json({error:'forbidden'},403);
const o=await db.prepare('SELECT o.*,s.name store_name,c.customer_name,c.phone,c.address,c.notes,u.name courier_name FROM orders o JOIN stores s ON s.id=o.store_id LEFT JOIN checkouts c ON c.id=o.checkout_id LEFT JOIN users u ON u.id=o.courier_id WHERE o.id=?').bind(og[1]).first();if(!o)return json({error:'not_found'},404);
return json({...o,items:await itemsWithOptions(db,og[1]),history:(await db.prepare('SELECT status,at FROM order_status_history WHERE order_id=? ORDER BY id').bind(og[1]).all()).results});}
if(p==='/api/admin/users'){if(u.role!=='admin')return json({error:'forbidden'},403);
if(m==='GET'){const role=url.searchParams.get('role')||'courier';return json((await db.prepare('SELECT id,role,name,phone,store_id,active,created_at FROM users WHERE role=? ORDER BY created_at DESC LIMIT 200').bind(role).all()).results);}
if(m==='POST'){if(!['merchant','courier'].includes(body.role)||!body.name||!/^\d{10,15}$/.test(String(body.phone))||String(body.password||'').length<8)return json({error:'invalid_input'},400);
if(body.role==='merchant'&&!body.store_id)return json({error:'store_required'},400);
const id=crypto.randomUUID(),st=[env.DB.prepare('INSERT INTO users(id,role,name,phone,password_hash,store_id) VALUES(?,?,?,?,?,?)').bind(id,body.role,body.name,String(body.phone),await hash(body.password),body.role==='merchant'?body.store_id:null)];
if(body.role==='courier')st.push(env.DB.prepare('INSERT INTO couriers(user_id,vehicle,zone) VALUES(?,?,?)').bind(id,body.vehicle||null,body.zone||null));
await db.batch(st);return json({id},201);}}
let g=p.match(/^\/api\/admin\/users\/([\w-]+)$/);
if(g&&m==='PUT'){if(u.role!=='admin')return json({error:'forbidden'},403);
await db.prepare('UPDATE users SET active=? WHERE id=?').bind(body.active?1:0,g[1]).run();return json({ok:true});}
if(g&&m==='DELETE')return json({error:'use_deactivate'},405);
g=p.match(/^\/api\/admin\/(\w+)(?:\/([\w-]+))?$/);
const cfg=g&&R[g[1]];if(!g||!cfg)return null;
if(!cfg.roles.includes(u.role))return json({error:'forbidden'},403);
const scoped=cfg.scope&&u.role==='merchant';
if(scoped&&!u.store_id)return json({error:'forbidden'},403);
const pick=(b:any)=>cfg.c.filter(c=>b[c]!==undefined);
if(!g[2]){
if(m==='GET'){const pg=Math.max(1,Number(url.searchParams.get('page'))||1);
const q=`SELECT * FROM ${cfg.t}${scoped?' WHERE store_id=?':''} ORDER BY rowid DESC LIMIT 50 OFFSET ${(pg-1)*50}`;
return json((await (scoped?db.prepare(q).bind(u.store_id):db.prepare(q)).all()).results);}
if(m==='POST'){if(scoped)body.store_id=u.store_id;
if(g[1]==='stores'&&(body.commission_pct===undefined||body.commission_pct===null||body.commission_pct==='')){const d=await db.prepare("SELECT value FROM settings WHERE key='default_commission'").first<any>();if(d?.value!==undefined&&d.value!==''&&Number.isFinite(Number(d.value)))body.commission_pct=Number(d.value);}
if(g[1]==='zones'&&(body.fee===undefined||body.fee===null||body.fee==='')){const d=await db.prepare("SELECT value FROM settings WHERE key='default_fee'").first<any>();if(d?.value!==undefined&&d.value!==''&&Number.isFinite(Number(d.value)))body.fee=Number(d.value);}
const cols=pick(body);if(!cols.length)return json({error:'invalid_input'},400);
const id=crypto.randomUUID();await db.prepare(`INSERT INTO ${cfg.t}(id,${cols.join(',')}) VALUES(?${',?'.repeat(cols.length)})`).bind(id,...cols.map(c=>body[c])).run();if(u.role==='admin')await audit(db,u,'create',g[1],id,body);return json({id},201);}}
else{const w=scoped?' AND store_id=?':'',ex=scoped?[u.store_id]:[];
if(m==='PUT'){delete body.id;if(scoped)delete body.store_id;const cols=pick(body);if(!cols.length)return json({error:'invalid_input'},400);
const x=await db.prepare(`UPDATE ${cfg.t} SET ${cols.map(c=>c+'=?').join(',')} WHERE id=?${w}`).bind(...cols.map(c=>body[c]),g[2],...ex).run();
if(x.meta.changes&&u.role==='admin')await audit(db,u,'update',g[1],g[2],body);return x.meta.changes?json({ok:true}):json({error:'not_found'},404);}
if(m==='DELETE'){const x=await db.prepare(`DELETE FROM ${cfg.t} WHERE id=?${w}`).bind(g[2],...ex).run();if(x.meta.changes&&u.role==='admin')await audit(db,u,'delete',g[1],g[2],{});return x.meta.changes?json({ok:true}):json({error:'not_found'},404);}}
return null;
}catch(e){return json({error:'conflict_or_invalid',hint:'قد يكون العنصر مرتبطاً ببيانات أخرى أو القيمة مكررة'},409);}}
