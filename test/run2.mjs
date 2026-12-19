import fs from 'node:fs';import {makeD1} from './d1shim.mjs';
const mod=(await import('../src/index.ts')).default;
const db=makeD1();for(const f of ['schema','002_schema','003_schema','004_schema','005_schema','006_schema','007_schema','008_poultry_market','seed'])db.exec(fs.readFileSync(`db/${f}.sql`,'utf8'));
const env={DB:db,JWT_SECRET:'x'.repeat(32),SETUP_KEY:'k',ADMIN_PASSWORD:'Admin12345'};
let pass=0,fail=0;const ok=(n,c,x='')=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' '+JSON.stringify(x)))};
const call=async(m,p,b,t,h={})=>{const r=await mod.fetch(new Request('http://x'+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{}),...h},body:b?JSON.stringify(b):undefined}),env);
 const ct=r.headers.get('content-type')||'';return{s:r.status,d:ct.includes('json')?await r.json():await r.text(),ct}};
await call('POST','/api/setup',{phone:'01111111111'},null,{'x-setup-key':'k'});
const lg=async(ph,pw)=>(await call('POST','/api/auth/login',{phone:ph,password:pw})).d.token;
const A=await lg('01111111111','Admin12345');
// متجر ثانٍ + تاجران + منطقة ثانية
await call('POST','/api/admin/stores',{category_id:'c1',name:'متجر ب',commission_pct:10},A);
const s2=(await call('GET','/api/admin/stores',null,A)).d.find(x=>x.name==='متجر ب').id;
await call('POST','/api/admin/zones',{name:'حي الجامعة',city:'المنصورة',fee:20,min_order:0},A);
const zs=(await call('GET','/api/zones')).d;const z1=zs.find(z=>z.id==='z1').id,z2=zs.find(z=>z.name==='حي الجامعة').id;
await call('POST','/api/admin/users',{role:'merchant',name:'تاجر أ',phone:'01333333333',password:'Merchant123',store_id:'s1'},A);
await call('POST','/api/admin/users',{role:'merchant',name:'تاجر ب',phone:'01333333334',password:'Merchant123',store_id:s2},A);
const MA=await lg('01333333333','Merchant123'),MB=await lg('01333333334','Merchant123');
const C=(await call('POST','/api/auth/register',{name:'عميل',phone:'01444444444',password:'Customer123'})).d.token;
// منتج ب
const pb=(await call('POST','/api/admin/products',{name:'منتج ب',price:50,stock:5},MB)).d.id;
ok('merchant creates product in own store',!!pb);
// ===== الخيارات =====
const g1=(await call('POST','/api/manage/products/p1/option-groups',{name:'الحجم',required:true},MA)).d.id;
const gS=(await call('POST','/api/manage/option-groups/'+g1+'/choices',{name:'كبير',price_delta:15},MA)).d.id;
const gM=(await call('POST','/api/manage/option-groups/'+g1+'/choices',{name:'وسط',price_delta:0},MA)).d.id;
const g2=(await call('POST','/api/manage/products/p1/option-groups',{name:'إضافات',multiple:true,max_select:2},MA)).d.id;
const e1=(await call('POST','/api/manage/option-groups/'+g2+'/choices',{name:'جبنة',price_delta:5},MA)).d.id;
const e2=(await call('POST','/api/manage/option-groups/'+g2+'/choices',{name:'صوص',price_delta:3},MA)).d.id;
const e3=(await call('POST','/api/manage/option-groups/'+g2+'/choices',{name:'بصل',price_delta:1},MA)).d.id;
ok('negative price rejected',(await call('POST','/api/manage/option-groups/'+g2+'/choices',{name:'x',price_delta:-5},MA)).s===400);
const pd=(await call('GET','/api/products/p1')).d;ok('public product has 2 groups',pd.groups.length===2&&pd.groups[1].choices.length===3);
// عزل: تاجر ب لا يصل لخيارات منتج أ
ok('merchant B cannot read A options',(await call('GET','/api/manage/products/p1/options',null,MB)).s===404);
ok('merchant B cannot add group to A',(await call('POST','/api/manage/products/p1/option-groups',{name:'x'},MB)).s===404);
ok('merchant B cannot edit A choice',(await call('PUT','/api/manage/option-choices/'+e1,{price_delta:0},MB)).s===404);
ok('merchant B cannot delete A choice',(await call('DELETE','/api/manage/option-choices/'+e1,null,MB)).s===404);
ok('customer blocked from manage',(await call('GET','/api/manage/products/p1/options',null,C)).s===403);
const ord=(items,extra={})=>call('POST','/api/orders',{name:'ع',phone:'01444444444',address:'x',zoneId:'z1',items,...extra},C);
ok('required option missing -> 400',(await ord([{productId:'p1',qty:1}])).d.error==='option_required');
ok('too many extras -> 400',(await ord([{productId:'p1',qty:1,options:[gM,e1,e2,e3]}])).d.error==='too_many_options');
ok('two from single-choice group -> 400',(await ord([{productId:'p1',qty:1,options:[gM,gS]}])).d.error==='too_many_options');
ok('foreign option id -> 400',(await ord([{productId:'p1',qty:1,options:[gM,'nope']}])).d.error==='bad_option');
ok('client price ignored',(await ord([{productId:'p1',qty:1,options:[gM],price:1,unit_price:1}])).s===201);
// سعر: p1=100(بعد الخصم) + كبير 15 + جبنة 5 + صوص 3 = 123 ×2 = 246 ، + توصيل 15 = 261 ؛ عمولة 12% على 246 = 29.52
const o=await ord([{productId:'p1',qty:2,options:[gS,e1,e2]}]);const od=o.d.orders[0];
ok('options priced on server (246+15=261)',od.total===261&&od.subtotal===246,od);
const det=(await call('GET','/api/orders/'+od.orderId,null,C)).d;
ok('snapshot saved with order',det.items[0].options.length===3&&det.items[0].unit_price===123,det.items);
ok('customer order detail hides internal commission',!Object.hasOwn(det,'commission'),det.commission);
await call('PUT','/api/manage/option-choices/'+gS,{price_delta:99},MA);await call('DELETE','/api/manage/option-choices/'+e1,null,MA);
const det2=(await call('GET','/api/orders/'+od.orderId,null,C)).d;ok('invoice unchanged after menu edit',det2.items[0].unit_price===123&&det2.total===261&&det2.items[0].options.some(x=>x.name==='جبنة'&&x.price_delta===5),det2.items);
ok('merchant sees options in order',(await call('GET','/api/orders/'+od.orderId,null,MA)).d.items[0].options.length===3);
ok('merchant B cannot see A order',(await call('GET','/api/orders/'+od.orderId,null,MB)).s===404);
ok('merchant B cannot change A order status',(await call('POST',`/api/orders/${od.orderId}/status`,{status:'accepted'},MB)).s===403);
ok('merchant B list excludes A orders',!(await call('GET','/api/orders',null,MB)).d.some(x=>x.id===od.orderId));
await call('PUT','/api/manage/option-choices/'+e2,{available:false},MA);ok('unavailable choice rejected',(await ord([{productId:'p1',qty:1,options:[gM,e2]}])).d.error==='bad_option');
// ===== المخزون =====
await call('PUT','/api/admin/products/p2',{stock:3},MA);
ok('stock: over-order rejected',(await ord([{productId:'p2',qty:4}])).d.error==='out_of_stock');
const so=await ord([{productId:'p2',qty:3}]);ok('stock: order ok',so.s===201);
ok('stock decremented to 0',(await call('GET','/api/admin/products',null,MA)).d.find(x=>x.id==='p2').stock===0);
ok('stock: now out',(await ord([{productId:'p2',qty:1}])).d.error==='out_of_stock');
ok('cancel restores stock',(await call('POST',`/api/orders/${so.d.orders[0].orderId}/cancel`,{},C)).s===200&&(await call('GET','/api/admin/products',null,MA)).d.find(x=>x.id==='p2').stock===3);
// ===== العزل: المنتجات/العروض/الإعدادات =====
ok('B cannot edit A product',(await call('PUT','/api/admin/products/p1',{price:1},MB)).s===404);
ok('B cannot delete A product',(await call('DELETE','/api/admin/products/p1',null,MB)).s===404);
ok('A product intact',(await call('GET','/api/admin/products',null,MA)).d.find(x=>x.id==='p1').price===120);
ok('B list has no A products',(await call('GET','/api/admin/products',null,MB)).d.every(x=>x.id!=='p1'));
const fk=await call('POST','/api/admin/products',{name:'تسلل',price:1,store_id:'s1'},MB);ok('store_id forced to own',(await call('GET','/api/admin/products',null,MB)).d.find(x=>x.id===fk.d.id).store_id===s2);
ok('B cannot touch A zones',(await call('PUT','/api/manage/stores/s1/zones',{all_zones:true},MB)).s===404);
ok('merchant cannot reach stores admin CRUD',(await call('PUT','/api/admin/stores/s1',{commission_pct:0},MB)).s===403);
ok('merchant store PUT ignores commission',(await call('PUT','/api/merchant/store',{commission_pct:0,hours:'9-5'},MB)).s===200&&(await call('GET','/api/merchant/store',null,MB)).d.commission_pct===10);
ok('merchant summary scoped',(await call('GET','/api/merchant/summary',null,MB)).d.orders===0);
ok('merchant report scoped',(await call('GET','/api/merchant/reports',null,MB)).d.top.length===0);
ok('merchant blocked from admin reports',(await call('GET','/api/admin/reports/stores',null,MA)).s!==200);
// ===== المناطق =====
ok('no restriction by default (serves all)',(await call('GET','/api/stores?zone='+z2)).d.length===2);
ok('A zones set only z1',(await call('PUT','/api/manage/stores/s1/zones',{all_zones:false,zone_ids:[z1]},MA)).s===200);
ok('filter z2 excludes A',!(await call('GET','/api/stores?zone='+z2)).d.some(x=>x.id==='s1'));
ok('filter z1 includes A',(await call('GET','/api/stores?zone='+z1)).d.some(x=>x.id==='s1'));
const bad=await call('POST','/api/orders',{name:'ع',phone:'01444444444',address:'x',zoneId:z2,items:[{productId:'p2',qty:1}]},C);ok('order blocked from unserved zone',bad.d.error==='zone_not_served',bad.d);
ok('mixed cart with unserved store blocked',(await call('POST','/api/orders',{name:'ع',phone:'01444444444',address:'x',zoneId:z2,items:[{productId:'p2',qty:1},{productId:pb,qty:1}]},C)).d.error==='zone_not_served');
const ok2=await call('POST','/api/orders',{name:'ع',phone:'01444444444',address:'x',zoneId:z2,items:[{productId:pb,qty:1}]},C);ok('unrestricted store still serves z2 (fee 20 kept)',ok2.s===201&&ok2.d.orders[0].total===70,ok2.d);
ok('empty zone list rejected',(await call('PUT','/api/manage/stores/s1/zones',{all_zones:false,zone_ids:[]},MA)).d.error==='no_zones');
ok('unknown zone rejected',(await call('PUT','/api/manage/stores/s1/zones',{all_zones:false,zone_ids:['zzz']},MA)).d.error==='bad_zone');
ok('zones GET flags',(await call('GET','/api/manage/stores/s1/zones',null,MA)).d.zones.find(z=>z.id===z1).served===true);
await call('PUT','/api/admin/zones/z1',{min_order:500},A);ok('min order rule kept',(await call('POST','/api/orders',{name:'ع',phone:'01444444444',address:'x',zoneId:z1,items:[{productId:'p2',qty:1}]},C)).d.error==='below_min_order');
// ===== تقارير التاجر =====
const rp=(await call('GET','/api/merchant/reports',null,MA)).d;ok('report shape',Array.isArray(rp.daily)&&Array.isArray(rp.top)&&Array.isArray(rp.byStatus));
ok('csv report',(await call('GET','/api/merchant/reports?format=csv',null,MA)).ct.includes('text/csv'));
ok('product delete cleans options',(await call('DELETE','/api/admin/products/p1',null,MA)).s===200&&(await call('GET','/api/products/p1')).s===404);
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
