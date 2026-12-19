import fs from 'node:fs';import {makeD1} from './d1shim.mjs';
const mod=(await import('../src/index.ts')).default;
const db=makeD1();for(const f of ['schema','002_schema','003_schema','004_schema','005_schema','006_schema','007_schema','008_poultry_market','seed'])db.exec(fs.readFileSync(`db/${f}.sql`,'utf8'));
const env={DB:db,JWT_SECRET:'x'.repeat(32),SETUP_KEY:'k',ADMIN_PASSWORD:'Admin12345'};
let pass=0,fail=0;const ok=(n,c,x='')=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' '+JSON.stringify(x)))};
const call=async(m,p,b,t,h={})=>{const r=await mod.fetch(new Request('http://x'+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{}),...h},body:b?JSON.stringify(b):undefined}),env);
 const ct=r.headers.get('content-type')||'';return{s:r.status,d:ct.includes('json')?await r.json():await r.text()}};
const q1=(sql,...b)=>db.prepare(sql).bind(...b).first();
await call('POST','/api/setup',{phone:'01111111111'},null,{'x-setup-key':'k'});
const lg=async(ph,pw)=>(await call('POST','/api/auth/login',{phone:ph,password:pw})).d.token;
const A=await lg('01111111111','Admin12345');
const mk=async(role,name,phone,extra={})=>(await call('POST','/api/admin/users',{role,name,phone,password:'Passw0rd123',...extra},A)).d.id;
const k1=await mk('courier','مندوب 1','01220000001'),k2=await mk('courier','مندوب 2','01220000002');await mk('merchant','تاجر','01330000001',{store_id:'s1'});
const k3=await mk('courier','مندوب 3','01220000003');const K1=await lg('01220000001','Passw0rd123'),K2=await lg('01220000002','Passw0rd123'),K3=await lg('01220000003','Passw0rd123'),M=await lg('01330000001','Passw0rd123');for(const k of [K1,K2,K3])await call('PUT','/api/courier/status',{status:'available'},k);
const reg=async(n,p)=>(await call('POST','/api/auth/register',{name:n,phone:p,password:'Customer123'})).d.token;
const C1=await reg('عميل1','01440000001'),C2=await reg('عميل2','01440000002');
const ord=(t,items,x={})=>call('POST','/api/orders',{name:'ع',phone:'01440000001',address:'شارع النصر',zoneId:'z1',notes:'الدور الثاني',items,...x},t);
const stock=id=>q1('SELECT stock FROM products WHERE id=?',id).then(r=>r.stock);
const cnt=(t,w='1=1',...b)=>q1(`SELECT COUNT(*) n FROM ${t} WHERE ${w}`,...b).then(r=>r.n);
const mkp=async(name,price,st)=>(await call('POST','/api/admin/products',{name,price,stock:st,store_id:'s1'},A)).d.id;
// ===== 1) المخزون الذرّي =====
const last=await mkp('آخر وحدة',60,1);
const [r1,r2]=await Promise.all([ord(C1,[{productId:last,qty:1}]),ord(C2,[{productId:last,qty:1}])]);
const st=[r1.s,r2.s].sort();ok('concurrent last unit: exactly one 201 and one 409',st[0]===201&&st[1]===409,[r1.s,r2.s,r1.d,r2.d]);
ok('loser error is out_of_stock',[r1,r2].some(r=>r.d.error==='out_of_stock'));
ok('stock is 0 (never negative)',await stock(last)===0);
ok('only one order contains the last unit',await cnt('order_items','product_id=?',last)===1);
// إثبات على مستوى قاعدة البيانات نفسها (بدون الاعتماد على التوقيت): الدفعة تُجهَض كاملة
await db.prepare('UPDATE products SET stock=1 WHERE id=?').bind(last).run();
let threw='';try{await db.batch([db.prepare("INSERT INTO notifications(id,user_id,title) VALUES('rb1','x','t')"),db.prepare('UPDATE products SET stock=stock-1 WHERE id=?').bind(last),db.prepare('UPDATE products SET stock=stock-1 WHERE id=?').bind(last)])}catch(e){threw=String(e.message)}
ok('DB-level: second decrement aborts whole batch',threw.includes('out_of_stock')&&await stock(last)===1&&await cnt('notifications',"id='rb1'")===0,threw);
// ===== 2) تراجع كامل عند فشل جزء من الطلب (مخزون + كوبون + إشعارات) =====
const pa=await mkp('منتج أ',40,10),pb=await mkp('منتج ب',40,1);
await call('POST','/api/admin/coupons',{code:'RB5',discount_amount:5,min_order:10,max_uses:5},A);
const before={co:await cnt('checkouts'),or:await cnt('orders'),no:await cnt('notifications',"title='طلب جديد'")};
const it=[{productId:pa,qty:2},{productId:pb,qty:1}];
const [x1,x2]=await Promise.all([ord(C1,it,{coupon:'RB5'}),ord(C2,it,{coupon:'RB5'})]);
ok('multi-item concurrent: one wins one 409',[x1.s,x2.s].sort().join()==='201,409',[x1.s,x2.s]);
ok('rollback: product A decremented once only (8, not 6)',await stock(pa)===8);
ok('rollback: product B = 0',await stock(pb)===0);
ok('rollback: coupon used exactly once',(await q1("SELECT used FROM coupons WHERE code='RB5'")).used===1);
ok('rollback: one checkout/order/notification set only',await cnt('checkouts')===before.co+1&&await cnt('orders')===before.or+1&&await cnt('notifications',"title='طلب جديد'")>before.no&&await cnt('order_items','product_id=?',pa)===1);
// حد استخدام الكوبون ذرّي
await call('POST','/api/admin/coupons',{code:'ONE',discount_amount:5,min_order:10,max_uses:1},A);
const [y1,y2]=await Promise.all([ord(C1,[{productId:pa,qty:2}],{coupon:'ONE'}),ord(C2,[{productId:pa,qty:2}],{coupon:'ONE'})]);
ok('coupon max_uses=1 concurrent: exactly one order wins',[y1.s,y2.s].filter(x=>x===201).length===1&&[y1,y2].some(r=>r.d.error==='bad_coupon')&&(await q1("SELECT used FROM coupons WHERE code='ONE'")).used===1&&await stock(pa)===6,[y1.s,y2.s,y1.d,y2.d]);
// ===== 3) الإلغاء/الرفض واستعادة المخزون مرة واحدة =====
const rs=await mkp('للاسترجاع',70,5);
const o=await ord(C1,[{productId:rs,qty:2}]);const oid=o.d.orders[0].orderId;ok('stock 5->3 after order',await stock(rs)===3);
ok('merchant rejects',(await call('POST',`/api/orders/${oid}/status`,{status:'cancelled'},M)).s===200);ok('stock restored to 5',await stock(rs)===5);
ok('second cancel by merchant refused',(await call('POST',`/api/orders/${oid}/status`,{status:'cancelled'},M)).s===409);
ok('second cancel by admin refused',(await call('POST',`/api/orders/${oid}/status`,{status:'cancelled'},A)).s===409);
ok('customer cancel after reject refused',(await call('POST',`/api/orders/${oid}/cancel`,{},C1)).s===409);ok('stock still 5 (no double restore)',await stock(rs)===5);
const o2=await ord(C1,[{productId:rs,qty:2}]);const oid2=o2.d.orders[0].orderId;
await Promise.all([call('POST',`/api/orders/${oid2}/cancel`,{},C1),call('POST',`/api/orders/${oid2}/status`,{status:'cancelled'},M)]);
ok('concurrent customer-cancel + merchant-reject: restored once (5)',await stock(rs)===5&&(await q1('SELECT stock_restored f FROM orders WHERE id=?',oid2)).f===1,await stock(rs));
const o3=await ord(C1,[{productId:rs,qty:3}]);const oid3=o3.d.orders[0].orderId;await call('POST',`/api/orders/${oid3}/status`,{status:'accepted'},M);
ok('admin cancels accepted order',(await call('POST',`/api/orders/${oid3}/status`,{status:'cancelled'},A)).s===200&&await stock(rs)===5);
const o4=await ord(C1,[{productId:rs,qty:1}]);await call('POST',`/api/orders/${o4.d.orders[0].orderId}/cancel`,{},C1);ok('customer cancel restores',await stock(rs)===5);
{const od=await ord(C1,[{productId:rs,qty:1}]);const id=od.d.orders[0].orderId;ok('stock 5->4',await stock(rs)===4);
for(const x of['accepted','preparing','ready'])await call('POST',`/api/orders/${id}/status`,{status:x},M);await call('POST',`/api/orders/${id}/assign`,{courierId:k3},A);
for(const x of['with_courier','on_way','delivered'])await call('POST',`/api/orders/${id}/status`,{status:x},A);
ok('cancel after delivered refused, stock not restored',(await call('POST',`/api/orders/${id}/status`,{status:'cancelled'},A)).s===409&&(await call('POST',`/api/orders/${id}/cancel`,{},C1)).s===409&&await stock(rs)===4);await db.prepare('UPDATE products SET stock=5 WHERE id=?').bind(rs).run();}
ok('negative stock via admin edit rejected',(await call('PUT','/api/admin/products/'+rs,{stock:-3},A)).s!==200&&await stock(rs)===5);
// ===== 4) المندوب =====
const P=await mkp('وجبة المندوب',100,null);const mkOrder=async(t=C1)=>(await ord(t,[{productId:P,qty:1}])).d.orders[0];
const toReady=async id=>{for(const s of['accepted','preparing','ready'])await call('POST',`/api/orders/${id}/status`,{status:s},M)};
const a1=await mkOrder(),a2=await mkOrder(C2);
ok('assign o1 -> K1 pending',(await call('POST',`/api/orders/${a1.orderId}/assign`,{courierId:k1},A)).s===200&&(await q1('SELECT courier_response r FROM orders WHERE id=?',a1.orderId)).r==='pending');
await call('POST',`/api/orders/${a2.orderId}/assign`,{courierId:k2},A);
const n1=(await call('GET','/api/notifications',null,K1)).d;ok('K1 notified with order number',n1.some(n=>n.body.includes(a1.number)));
const t1=(await call('GET','/api/courier/tasks',null,K1)).d,t2=(await call('GET','/api/courier/tasks',null,K2)).d;
ok('K1 sees only own task',t1.length===1&&t1[0].id===a1.orderId);ok('K2 sees only own task',t2.length===1&&t2[0].id===a2.orderId);
ok('task has store+customer+collect data',t1[0].customer_phone==='01440000001'&&t1[0].customer_address==='شارع النصر'&&t1[0].notes==='الدور الثاني'&&t1[0].total===115&&!!t1[0].store_name&&'store_address' in t1[0]);
const d1=(await call('GET','/api/orders/'+a1.orderId,null,K1)).d;ok('detail for own order, no commission',d1.id===a1.orderId&&!('commission' in d1)&&d1.items.length===1&&d1.store_address!==undefined,Object.keys(d1));
ok('K1 list endpoint hides commission',!('commission' in (await call('GET','/api/orders',null,K1)).d[0]));
ok('K1 cannot read K2 order',(await call('GET','/api/orders/'+a2.orderId,null,K1)).s===404);
ok('K1 cannot change K2 order status',(await call('POST',`/api/orders/${a2.orderId}/status`,{status:'with_courier'},K1)).s===403);
ok('K1 cannot accept K2 task',(await call('POST',`/api/courier/tasks/${a2.orderId}/accept`,{},K1)).s===404);
ok('K1 cannot reject K2 task',(await call('POST',`/api/courier/tasks/${a2.orderId}/reject`,{reason:'xxxx'},K1)).s===404);
ok('K1 cannot touch unassigned order',(await call('POST',`/api/orders/${(await mkOrder()).orderId}/status`,{status:'with_courier'},K1)).s===403);
// محاولات مالية
const fin=[await call('POST','/api/admin/settlements',{store_id:'s1',amount:1,idem:'z'},K1),await call('POST','/api/admin/courier-payouts',{courier_id:k1},K1),await call('PUT','/api/admin/orders/'+a1.orderId,{total:1},K1),await call('GET','/api/admin/finance',null,K1),await call('POST',`/api/admin/payout-requests/x/approve`,{},K1),await call('GET','/api/merchant/summary',null,K1),await call('PUT','/api/admin/products/'+P,{price:1},K1)];
ok('courier financial/admin attempts all denied '+fin.map(x=>x.s),fin.every(x=>x.s>=400));
await call('POST',`/api/orders/${a1.orderId}/status`,{status:'accepted',total:1,delivery_fee:0,commission:0},M);
ok('extra money fields in body ignored',(await q1('SELECT total,delivery_fee FROM orders WHERE id=?',a1.orderId)).total===115);
// قواعد الانتقال
const S=(t,id,s)=>call('POST',`/api/orders/${id}/status`,{status:s},t).then(r=>r.s);
ok('cannot pick up before ready',await S(K1,a1.orderId,'with_courier')===409);await call('POST',`/api/orders/${a1.orderId}/status`,{status:'preparing'},M);await call('POST',`/api/orders/${a1.orderId}/status`,{status:'ready'},M);
ok('K1 notified order ready',(await call('GET','/api/notifications',null,K1)).d.some(n=>n.title.includes('جاهز')));
ok('cannot deliver from ready',await S(K1,a1.orderId,'delivered')===409);ok('cannot jump to on_way from ready',await S(K1,a1.orderId,'on_way')===409);
ok('pickup ok (implicit accept)',await S(K1,a1.orderId,'with_courier')===200&&(await q1('SELECT courier_response r FROM orders WHERE id=?',a1.orderId)).r==='accepted');
ok('cannot deliver from with_courier',await S(K1,a1.orderId,'delivered')===409);ok('cannot go back to ready',await S(K1,a1.orderId,'ready')===409);
ok('cannot reject after pickup',(await call('POST',`/api/courier/tasks/${a1.orderId}/reject`,{reason:'لا أستطيع'},K1)).s===409);
ok('on_way ok',await S(K1,a1.orderId,'on_way')===200);ok('cannot cancel own order',await S(K1,a1.orderId,'cancelled')===409);
ok('delivered ok',await S(K1,a1.orderId,'delivered')===200);ok('delivered twice refused',await S(K1,a1.orderId,'delivered')===409);
ok('customer notified in Arabic',(await call('GET','/api/notifications',null,C1)).d.some(n=>n.body.includes('تم التسليم')));
ok('earning created once = delivery fee 15',await cnt('courier_earnings','courier_id=?',k1)===1&&(await q1('SELECT amount a FROM courier_earnings WHERE courier_id=?',k1)).a===15);
// قبول/رفض
const b1=await mkOrder();await call('POST',`/api/orders/${b1.orderId}/assign`,{courierId:k1},A);
ok('accept task',(await call('POST',`/api/courier/tasks/${b1.orderId}/accept`,{},K1)).s===200);ok('accept twice refused',(await call('POST',`/api/courier/tasks/${b1.orderId}/accept`,{},K1)).s===409);
ok('reject requires reason',(await call('POST',`/api/courier/tasks/${b1.orderId}/reject`,{reason:'x'},K1)).s===400);
const an=await cnt('notifications',"title='المندوب رفض المهمة'");
ok('reject accepted task before pickup',(await call('POST',`/api/courier/tasks/${b1.orderId}/reject`,{reason:'بعيد عن منطقتي'},K1)).s===200);
const rb=await q1('SELECT courier_id c,courier_response r FROM orders WHERE id=?',b1.orderId);ok('rejected order returns to unassigned',rb.c===null&&rb.r===null);
ok('rejection logged + admin notified',await cnt('courier_rejections','order_id=?',b1.orderId)===1&&await cnt('notifications',"title='المندوب رفض المهمة'")===an+1);
ok('rejected task gone from K1 list & detail',!(await call('GET','/api/courier/tasks',null,K1)).d.some(x=>x.id===b1.orderId)&&(await call('GET','/api/orders/'+b1.orderId,null,K1)).s===404);
await call('POST',`/api/orders/${b1.orderId}/assign`,{courierId:k2},A);await call('POST',`/api/orders/${b1.orderId}/assign`,{courierId:k1},A);
ok('reassign notifies previous courier',(await call('GET','/api/notifications',null,K2)).d.some(n=>n.title.includes('سحب')));
ok('reassign resets to pending',(await q1('SELECT courier_response r FROM orders WHERE id=?',b1.orderId)).r==='pending');
await call('POST',`/api/orders/${b1.orderId}/status`,{status:'cancelled'},A);ok('admin cancel notifies assigned courier',(await call('GET','/api/notifications',null,K1)).d.some(n=>n.title.includes('إلغاء')));
ok('cannot assign delivered/cancelled order',(await call('POST',`/api/orders/${b1.orderId}/assign`,{courierId:k1},A)).s===409);
ok('history shows delivered+cancelled',(await call('GET','/api/courier/tasks?scope=history',null,K1)).d.length===2);
// ملخص وأرباح
const sm=(await call('GET','/api/courier/summary',null,K1)).d;ok('summary today/month/total/unpaid',sm.today===15&&sm.today_n===1&&sm.month===15&&sm.total===15&&sm.unpaid===15&&sm.paid===0&&sm.active===0,sm);
ok('earnings API per-order list',(await call('GET','/api/courier/earnings',null,K1)).d.list.length===1);
ok('K2 summary isolated',(await call('GET','/api/courier/summary',null,K2)).d.total===0);
// حالة المندوب
ok('availability set',(await call('PUT','/api/courier/status',{status:'available'},K1)).s===200&&(await call('GET','/api/courier/me',null,K1)).d.status==='available');
ok('invalid availability rejected',(await call('PUT','/api/courier/status',{status:'flying'},K1)).s===400);ok('merchant blocked from courier API',(await call('GET','/api/courier/summary',null,M)).s>=400);
// صرف المستحقات
ok('no request when nothing owed (K2)',(await call('POST','/api/courier/payout-requests',{},K2)).s===400);
const [q1r,q2r]=await Promise.all([call('POST','/api/courier/payout-requests',{},K1),call('POST','/api/courier/payout-requests',{},K1)]);
ok('concurrent payout requests: exactly one created',[q1r.s,q2r.s].sort().join()==='201,409',[q1r.s,q2r.s]);
const pr=(await call('GET','/api/admin/payout-requests',null,A)).d;ok('admin sees request',pr.length===1&&pr[0].amount===15&&pr[0].courier_name==='مندوب 1');
ok('courier cannot approve own request',(await call('POST',`/api/admin/payout-requests/${pr[0].id}/approve`,{},K1)).s>=400);
ok('approve pays earnings',(await call('POST',`/api/admin/payout-requests/${pr[0].id}/approve`,{},A)).d.paidCount===1);
ok('approve twice refused',(await call('POST',`/api/admin/payout-requests/${pr[0].id}/approve`,{},A)).s===409);
const pm=(await call('GET','/api/courier/payments',null,K1)).d;ok('payments history',pm.batches.length===1&&pm.batches[0].amount===15&&pm.requests[0].status==='approved'&&pm.requests[0].paid_amount===15);
ok('summary after payout (unpaid 0 paid 15)',(await call('GET','/api/courier/summary',null,K1)).d.unpaid===0&&(await call('GET','/api/courier/summary',null,K1)).d.paid===15);
ok('courier notified of payout',(await call('GET','/api/notifications',null,K1)).d.some(n=>n.title.includes('صرف')));
const e2=await mkOrder();await call('POST',`/api/orders/${e2.orderId}/assign`,{courierId:k1},A);await toReady(e2.orderId);for(const s of['with_courier','on_way','delivered'])await S(K1,e2.orderId,s);
ok('new request after new earning',(await call('POST','/api/courier/payout-requests',{},K1)).s===201);
const pr2=(await call('GET','/api/admin/payout-requests',null,A)).d.find(x=>x.status==='pending');ok('admin rejects request with note',(await call('POST',`/api/admin/payout-requests/${pr2.id}/reject`,{note:'راجع الإدارة'},A)).s===200&&(await call('GET','/api/courier/summary',null,K1)).d.unpaid===15);
ok('rejected request notifies courier',(await call('GET','/api/notifications',null,K1)).d.some(n=>n.body.includes('راجع الإدارة')));
ok('legacy admin payout still works & closes pending',(await call('POST','/api/courier/payout-requests',{},K1)).s===201&&(await call('POST','/api/admin/courier-payouts',{courier_id:k1},A)).d.paidCount===1&&await cnt('payout_requests',"status='pending'")===0);
await call('POST','/api/admin/coupons',{code:'DB1',discount_amount:1,min_order:1,max_uses:1},A);let tc='';
try{await db.batch([db.prepare("INSERT INTO notifications(id,user_id,title) VALUES('rb2','x','t')"),db.prepare("UPDATE coupons SET used=used+1 WHERE code='DB1'"),db.prepare("UPDATE coupons SET used=used+1 WHERE code='DB1'")])}catch(e){tc=String(e.message)}
ok('DB-level: coupon over-use aborts whole batch',tc.includes('coupon_exhausted')&&(await q1("SELECT used FROM coupons WHERE code='DB1'")).used===0&&await cnt('notifications',"id='rb2'")===0,tc);
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
