import fs from 'node:fs';import {makeD1} from './d1shim.mjs';
const mod=(await import('../src/index.ts')).default;
const db=makeD1();for(const f of ['schema','002_schema','003_schema','004_schema','005_schema','006_schema','007_schema','008_poultry_market','seed'])db.exec(fs.readFileSync(`db/${f}.sql`,'utf8'));
const env={DB:db,JWT_SECRET:'x'.repeat(32),SETUP_KEY:'k',ADMIN_PASSWORD:'Admin12345'};
let pass=0,fail=0;const ok=(n,c,x='')=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' '+JSON.stringify(x)))};
const call=async(m,p,b,t,h={})=>{const r=await mod.fetch(new Request('http://x'+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{}),...h},body:b?JSON.stringify(b):undefined}),env);const ct=r.headers.get('content-type')||'';return{s:r.status,d:ct.includes('json')?await r.json():await r.text(),ct}};
await call('POST','/api/setup',{phone:'01111111111'},null,{'x-setup-key':'k'});
const login=async(phone,password)=>(await call('POST','/api/auth/login',{phone,password})).d;
const A=(await login('01111111111','Admin12345')).token;
const customer=(await call('POST','/api/auth/register',{name:'عميل تجريبي',phone:'01444444444',password:'Customer123'})).d;const customerId=(await db.prepare("SELECT id FROM users WHERE phone='01444444444'").first()).id;
const courier=(await call('POST','/api/admin/users',{role:'courier',name:'مندوب اختبار',phone:'01222222222',password:'Courier123'},A)).d;
const D=(await login('01222222222','Courier123')).token;
const order=await call('POST','/api/orders',{name:'عميل تجريبي',phone:'01444444444',address:'شارع النصر',zoneId:'z1',items:[{productId:'p1',qty:1}]},customer.token);
const oid=order.d.orders[0].orderId;
// assignment: availability guard + available path
ok('offline courier blocked from assignment',(await call('POST',`/api/orders/${oid}/assign`,{courierId:courier.id},A)).s===409);
await call('PUT','/api/courier/status',{status:'available'},D);
ok('available courier assigned',(await call('POST',`/api/orders/${oid}/assign`,{courierId:courier.id},A)).s===200);ok('order assignment audited',(await call('GET','/api/admin/audit',null,A)).d.some(x=>x.action==='assign_order'&&x.entity_id===oid));
// customer/review reporting data
await db.prepare("INSERT INTO reviews(id,order_id,store_id,user_id,rating,comment) VALUES('rv1',?,'s1',?,5,'خدمة ممتازة')").bind(oid,customerId).run();
ok('admin customer search',(await call('GET','/api/admin/customers?q=عميل',null,A)).d.some(x=>x.phone==='01444444444'));
ok('admin reviews list',(await call('GET','/api/admin/reviews?rating=5',null,A)).d.some(x=>x.id==='rv1'));
ok('public store reviews',(await call('GET','/api/stores/s1/reviews')).d.some(x=>x.comment==='خدمة ممتازة'));
ok('assignment courier status',(await call('GET','/api/admin/assignment-couriers',null,A)).d.some(x=>x.status==='available'));
ok('report overview',(await call('GET','/api/admin/reports/overview',null,A)).s===200);
ok('report CSV',(await call('GET','/api/admin/reports/overview?format=csv',null,A)).ct.includes('text/csv'));
// permissions / team
const t=await call('POST','/api/admin/team',{name:'مشرف العملاء',phone:'01555555555',password:'TeamPass123',permissions:['customers']},A);
ok('create restricted admin',t.s===201,t.d);
const sub=(await login('01555555555','TeamPass123')).token;
ok('session returns explicit permissions',(await call('GET','/api/admin/session',null,sub)).d.permissions.join(',')==='customers');
ok('restricted admin can view customers',(await call('GET','/api/admin/customers',null,sub)).s===200);ok('restricted admin cannot upload images',(await call('POST','/api/upload',{data:'x'},sub)).s===403);ok('customer order history hides commission',!Object.hasOwn((await call('GET','/api/me/orders',null,customer.token)).d[0],'commission'));
ok('restricted admin blocked from reports',(await call('GET','/api/admin/reports/overview',null,sub)).s===403);ok('restricted admin blocked from legacy courier report',(await call('GET','/api/admin/reports/couriers',null,sub)).s===403);ok('restricted admin blocked from content CRUD',(await call('POST','/api/admin/banners',{title:'x',image_url:'x'},sub)).s===403);
ok('restricted admin blocked from payout list',(await call('GET','/api/admin/payout-requests',null,sub)).s===403);ok('restricted admin cannot manage admin team',(await call('GET','/api/admin/team',null,sub)).s===403);
ok('root can deactivate subadmin',(await call('PUT','/api/admin/team/'+t.d.id,{permissions:['customers'],active:false},A)).s===200);ok('disabled subadmin token revoked immediately',(await call('GET','/api/admin/customers',null,sub)).s===401);
ok('root admin full permissions',(await call('GET','/api/admin/session',null,A)).d.permissions===null);
// audit logs
ok('team creation audited',(await call('GET','/api/admin/audit',null,A)).d.some(x=>x.action==='create'&&x.entity_type==='admin'));
// admin image upload
const png='data:image/png;base64,'+Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),Buffer.alloc(40)]).toString('base64');
ok('admin image upload',(await call('POST','/api/upload',{data:png},A)).s===201);
// customer detail hides commission
const det=await call('GET','/api/orders/'+oid,null,customer.token);ok('customer order detail hides commission',!Object.hasOwn(det.d,'commission'));
console.log(`\n${pass} passed, ${fail} failed`);if(fail)process.exitCode=1;
