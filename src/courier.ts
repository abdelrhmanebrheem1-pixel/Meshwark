import type {Env,U} from './index.ts';
const json=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json','cache-control':'no-store, max-age=0'}});
const note=(db:D1Database,uid:string,t:string,b:string)=>db.prepare('INSERT INTO notifications(id,user_id,title,body) VALUES(?,?,?,?)').bind(crypto.randomUUID(),uid,t,b);
const noteAdmins=(db:D1Database,t:string,b:string)=>db.prepare("INSERT INTO notifications(id,user_id,title,body) SELECT lower(hex(randomblob(16))),id,?,? FROM users WHERE role='admin'").bind(t,b);
const PRE="('new','accepted','preparing','ready')"; // قبل الاستلام من المتجر
export async function courier(env:Env,u:U,p:string,m:string,body:any,url:URL):Promise<Response|null>{const db=env.DB;
const one=(q:string,...b:unknown[])=>db.prepare(q).bind(...b).first<any>();
// ===== الإدارة: طلبات صرف المستحقات =====
if(u.role==='admin'){
const me=await db.prepare("SELECT permissions FROM users WHERE id=? AND role='admin'").bind(u.id).first<any>();let perms:string[]|null=null;try{perms=me?.permissions?JSON.parse(me.permissions):null;}catch{perms=[];}if(perms!==null&&!perms.includes('finance')&&p.startsWith('/api/admin/payout-requests'))return json({error:'forbidden',permission:'finance'},403);
if(p==='/api/admin/payout-requests'&&m==='GET')return json((await db.prepare('SELECT r.*,u.name courier_name,u.phone courier_phone FROM payout_requests r JOIN users u ON u.id=r.courier_id ORDER BY r.created_at DESC LIMIT 200').all()).results);
const g=p.match(/^\/api\/admin\/payout-requests\/([\w-]+)\/(approve|reject)$/);
if(g&&m==='POST'){const r=await one('SELECT * FROM payout_requests WHERE id=?',g[1]);if(!r)return json({error:'not_found'},404);if(r.status!=='pending')return json({error:'already_handled'},409);
if(g[2]==='reject'){const x=await db.prepare("UPDATE payout_requests SET status='rejected',note=?,handled_at=datetime('now') WHERE id=? AND status='pending'").bind(String(body.note||'').slice(0,200)||null,r.id).run();
if(!x.meta.changes)return json({error:'already_handled'},409);
await db.batch([note(db,r.courier_id,'تم رفض طلب صرف المستحقات',String(body.note||'تواصل مع الإدارة')),db.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,details) VALUES(?,?,'reject_payout','payout_request',?,?)").bind(crypto.randomUUID(),u.id,r.id,JSON.stringify({courier_id:r.courier_id,note:body.note||''}))]);return json({ok:true});}
const rs=await db.batch([db.prepare("UPDATE payout_requests SET status='approved',handled_at=datetime('now'),paid_amount=(SELECT COALESCE(SUM(amount),0) FROM courier_earnings WHERE courier_id=? AND paid=0 AND created_at<=?) WHERE id=? AND status='pending'").bind(r.courier_id,r.created_at,r.id),
db.prepare("UPDATE courier_earnings SET paid=1,paid_at=(SELECT handled_at FROM payout_requests WHERE id=?) WHERE courier_id=? AND paid=0 AND created_at<=? AND EXISTS(SELECT 1 FROM payout_requests WHERE id=? AND status='approved')").bind(r.id,r.courier_id,r.created_at,r.id),
db.prepare("INSERT INTO notifications(id,user_id,title,body) SELECT lower(hex(randomblob(16))),courier_id,'تم صرف مستحقاتك','تم صرف '||paid_amount||' ج.م' FROM payout_requests WHERE id=? AND status='approved' AND handled_at>=datetime('now','-1 minute')").bind(r.id),
db.prepare("INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,details) SELECT ?,?,'approve_payout','payout_request',id,? FROM payout_requests WHERE id=? AND status='approved'").bind(crypto.randomUUID(),u.id,JSON.stringify({courier_id:r.courier_id}),r.id)]);
return json({ok:true,paidCount:rs[1].meta.changes});}
return null;}
if(u.role!=='courier'||!p.startsWith('/api/courier/'))return null;
if(p==='/api/courier/me'&&m==='GET')return json(await one("SELECT u.name,u.phone,COALESCE(c.status,'offline') status,c.vehicle,c.zone FROM users u LEFT JOIN couriers c ON c.user_id=u.id WHERE u.id=?",u.id));
if(p==='/api/courier/summary'&&m==='GET'){
const a=await one("SELECT COUNT(*) n,COALESCE(SUM(CASE WHEN courier_response='pending' THEN 1 END),0) pending FROM orders WHERE courier_id=? AND status NOT IN('delivered','cancelled')",u.id);
const T="date(created_at)=date('now')",M="strftime('%Y-%m',created_at)=strftime('%Y-%m','now')";
const e=await one(`SELECT COUNT(*) total_n,COALESCE(SUM(amount),0) total,COALESCE(SUM(CASE WHEN ${T} THEN 1 END),0) today_n,COALESCE(SUM(CASE WHEN ${T} THEN amount END),0) today,COALESCE(SUM(CASE WHEN ${M} THEN 1 END),0) month_n,COALESCE(SUM(CASE WHEN ${M} THEN amount END),0) month,COALESCE(SUM(CASE WHEN paid=0 THEN amount END),0) unpaid,COALESCE(SUM(CASE WHEN paid=1 THEN amount END),0) paid FROM courier_earnings WHERE courier_id=?`,u.id);
return json({active:a.n,pending:a.pending,...e,pendingRequest:await one("SELECT id,amount,created_at FROM payout_requests WHERE courier_id=? AND status='pending'",u.id)});}
if(p==='/api/courier/tasks'&&m==='GET'){const hist=url.searchParams.get('scope')==='history';
return json((await db.prepare(`SELECT o.id,o.number,o.status,o.courier_response,o.total,o.delivery_fee,o.created_at,s.name store_name,s.phone store_phone,s.address store_address,c.customer_name,c.phone customer_phone,c.address customer_address,c.notes FROM orders o JOIN stores s ON s.id=o.store_id LEFT JOIN checkouts c ON c.id=o.checkout_id WHERE o.courier_id=? AND o.status ${hist?'':'NOT '}IN('delivered','cancelled') ORDER BY o.created_at DESC LIMIT 100`).bind(u.id).all()).results);}
let g=p.match(/^\/api\/courier\/tasks\/([\w-]+)\/(accept|reject)$/);
if(g&&m==='POST'){const o=await one('SELECT id,number,status,courier_id,courier_response FROM orders WHERE id=?',g[1]);if(!o||o.courier_id!==u.id)return json({error:'not_found'},404);
if(!['new','accepted','preparing','ready'].includes(o.status))return json({error:'transition_not_allowed'},409);
if(g[2]==='accept'){if(o.courier_response!=='pending')return json({error:'transition_not_allowed'},409);
const x=await db.prepare(`UPDATE orders SET courier_response='accepted' WHERE id=? AND courier_id=? AND courier_response='pending' AND status IN ${PRE}`).bind(o.id,u.id).run();if(!x.meta.changes)return json({error:'transition_not_allowed'},409);
await noteAdmins(db,'المندوب قبل المهمة','تم قبول الطلب '+o.number).run();return json({ok:true});}
const reason=String(body.reason||'').trim().slice(0,200);if(reason.length<3)return json({error:'reason_required'},400);
await db.batch([db.prepare(`UPDATE orders SET courier_id=NULL,courier_response=NULL WHERE id=? AND courier_id=? AND status IN ${PRE}`).bind(o.id,u.id),
db.prepare('INSERT INTO courier_rejections(id,order_id,courier_id,reason) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND courier_id IS NULL)').bind(crypto.randomUUID(),o.id,u.id,reason,o.id),
db.prepare("INSERT INTO notifications(id,user_id,title,body) SELECT lower(hex(randomblob(16))),id,'المندوب رفض المهمة',? FROM users WHERE role='admin' AND EXISTS(SELECT 1 FROM orders WHERE id=? AND courier_id IS NULL)").bind('رُفض الطلب '+o.number+' — السبب: '+reason,o.id)]);
return json({ok:true});}
if(p==='/api/courier/payments'&&m==='GET')return json({batches:(await db.prepare('SELECT paid_at,COUNT(*) orders,SUM(amount) amount FROM courier_earnings WHERE courier_id=? AND paid=1 GROUP BY paid_at ORDER BY paid_at DESC LIMIT 50').bind(u.id).all()).results,
requests:(await db.prepare('SELECT id,amount,status,note,paid_amount,created_at,handled_at FROM payout_requests WHERE courier_id=? ORDER BY created_at DESC LIMIT 50').bind(u.id).all()).results});
if(p==='/api/courier/payout-requests'&&m==='POST'){const t=await one('SELECT COALESCE(SUM(amount),0) s FROM courier_earnings WHERE courier_id=? AND paid=0',u.id);if(!(t.s>0))return json({error:'nothing_to_pay'},400);
try{await db.batch([db.prepare('INSERT INTO payout_requests(id,courier_id,amount) VALUES(?,?,?)').bind(crypto.randomUUID(),u.id,t.s),noteAdmins(db,'طلب صرف مستحقات','طلب مندوب صرف '+t.s+' ج.م')]);}
catch(e:any){if(String(e?.message||e).includes('UNIQUE'))return json({error:'pending_exists'},409);throw e;}return json({ok:true,amount:t.s},201);}
return null;}
