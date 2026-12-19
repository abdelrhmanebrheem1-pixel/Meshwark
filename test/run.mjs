import fs from 'node:fs';import {makeD1} from './d1shim.mjs';
const mod=(await import('../src/index.ts')).default;
const db=makeD1();for(const f of ['schema','002_schema','003_schema','004_schema','005_schema','006_schema','007_schema','008_poultry_market','seed'])db.exec(fs.readFileSync(`db/${f}.sql`,'utf8'));
const env={DB:db,JWT_SECRET:'x'.repeat(32),SETUP_KEY:'k',ADMIN_PASSWORD:'Admin12345'};
let pass=0,fail=0;const ok=(n,c,x='')=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' '+JSON.stringify(x)))};
const call=async(m,p,b,t,h={})=>{const r=await mod.fetch(new Request('http://x'+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{}),...h},body:b?JSON.stringify(b):undefined}),env);
 const ct=r.headers.get('content-type')||'';return{s:r.status,d:ct.includes('json')?await r.json():await r.arrayBuffer(),ct}};
await call('POST','/api/setup',{phone:'01111111111'},null,{'x-setup-key':'k'});
const A=(await call('POST','/api/auth/login',{phone:'01111111111',password:'Admin12345'})).d.token;
const cr=await call('POST','/api/admin/users',{role:'courier',name:'مندوب',phone:'01222222222',password:'Courier123'},A);const cid=cr.d.id;
await call('POST','/api/admin/users',{role:'merchant',name:'تاجر',phone:'01333333333',password:'Merchant123',store_id:'s1'},A);
const C=(await call('POST','/api/auth/register',{name:'عميل',phone:'01444444444',password:'Customer123'})).d.token;
const M=(await call('POST','/api/auth/login',{phone:'01333333333',password:'Merchant123'})).d.token;
const D=(await call('POST','/api/auth/login',{phone:'01222222222',password:'Courier123'})).d.token;await call('PUT','/api/courier/status',{status:'available'},D);
// عام
ok('categories',(await call('GET','/api/categories')).d.length===2);
ok('zones',(await call('GET','/api/zones')).d.length===1);
ok('store detail',(await call('GET','/api/stores/s1')).d.name==='مطعم النيل');
// رفع صورة
const png='data:image/png;base64,'+Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),Buffer.alloc(40)]).toString('base64');
const up=await call('POST','/api/upload',{data:png},M);ok('upload png (merchant)',up.s===201,up);
const im=await call('GET',up.d.url);ok('serve image',im.s===200&&im.ct==='image/png'&&im.d.byteLength===48,im.s);
ok('reject fake image',(await call('POST','/api/upload',{data:'data:image/png;base64,'+Buffer.from('hello world 12345').toString('base64')},M)).s===400);
ok('customer cannot upload',(await call('POST','/api/upload',{data:png},C)).s===403);
// كوبون
await call('POST','/api/admin/coupons',{code:'SAVE10',discount_amount:10,min_order:50},A);
ok('coupon validate',(await call('POST','/api/coupons/validate',{code:'SAVE10',subtotal:200})).d.discount===10);
// طلب
const o=await call('POST','/api/orders',{name:'عميل',phone:'01444444444',address:'المنصورة',zoneId:'z1',coupon:'SAVE10',items:[{productId:'p1',qty:2}]},C);
ok('create order',o.s===201,o);const ord=o.d.orders[0];ok('total=190+... (200-10+15)',ord.total===205,ord);
const id=ord.orderId;
ok('merchant notified',(await call('GET','/api/notifications',null,M)).d.length>=1);
ok('customer sees order',(await call('GET','/api/me/orders',null,C)).d.length===1);
ok('order detail (customer)',(await call('GET','/api/orders/'+id,null,C)).d.items.length===1);
ok('courier cannot see unassigned',(await call('GET','/api/orders/'+id,null,D)).s===404);
const st=async(t,s)=>(await call('POST',`/api/orders/${id}/status`,{status:s},t)).s;
ok('merchant accept',await st(M,'accepted')===200);ok('merchant preparing',await st(M,'preparing')===200);ok('merchant ready',await st(M,'ready')===200);
ok('courier cannot take unassigned',await st(D,'with_courier')===403);
ok('assign',(await call('POST',`/api/orders/${id}/assign`,{courierId:cid},A)).s===200);
ok('courier notified',(await call('GET','/api/notifications',null,D)).d.length===1);
ok('with_courier',await st(D,'with_courier')===200);ok('on_way',await st(D,'on_way')===200);
ok('customer cannot cancel late',(await call('POST',`/api/orders/${id}/cancel`,{},C)).s===409);
ok('delivered',await st(D,'delivered')===200);
ok('customer review',(await call('POST',`/api/orders/${id}/review`,{rating:5},C)).s===201);
ok('courier earnings',(await call('GET','/api/courier/earnings',null,D)).d.unpaid===15);
const ms=(await call('GET','/api/merchant/summary',null,M)).d;ok('merchant due=200-24',Math.abs(ms.due-176)<0.01,ms);
ok('settle > due rejected',(await call('POST','/api/admin/settlements',{store_id:'s1',amount:999,idem:'a'},A)).s===400);
ok('settle ok',(await call('POST','/api/admin/settlements',{store_id:'s1',amount:100,idem:'b'},A)).s===201);
ok('settle dup idem rejected',(await call('POST','/api/admin/settlements',{store_id:'s1',amount:10,idem:'b'},A)).s>=400);
ok('merchant due after',Math.abs((await call('GET','/api/merchant/summary',null,M)).d.due-76)<0.01);
ok('payout courier',(await call('POST','/api/admin/courier-payouts',{courier_id:cid},A)).d.paidCount===1);
ok('earnings paid',(await call('GET','/api/courier/earnings',null,D)).d.paid===15);
ok('store report',(await call('GET','/api/admin/reports/stores',null,A)).d[0].sales===200);
ok('merchant blocked from finance',(await call('GET','/api/admin/finance',null,M)).s===403);
ok('customer blocked from admin',(await call('GET','/api/admin/stats',null,C)).s===403);
// إلغاء
const o2=await call('POST','/api/orders',{name:'ع',phone:'01444444444',address:'x',zoneId:'z1',items:[{productId:'p2',qty:2}]},C);
ok('cancel new order',(await call('POST',`/api/orders/${o2.d.orders[0].orderId}/cancel`,{},C)).s===200);
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
