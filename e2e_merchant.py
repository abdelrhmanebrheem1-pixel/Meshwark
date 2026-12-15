import json,subprocess,time,urllib.request as u,sys,io,re
from playwright.sync_api import sync_playwright
from PIL import Image
srv=subprocess.Popen(['node','--experimental-strip-types','test/server.mjs'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
B='http://localhost:8787'
def c(m,p,b=None,t=None):
    r=u.Request(B+p,method=m,data=json.dumps(b).encode() if b else None,headers={'content-type':'application/json',**({'authorization':'Bearer '+t} if t else {}),**({'x-setup-key':'k'} if p=='/api/setup' else {})})
    try: return json.load(u.urlopen(r))
    except u.HTTPError as e: return {'__status':e.code,**json.loads(e.read() or b'{}')}
for i in range(40):
    try: u.urlopen(B+'/api/stores');break
    except Exception: time.sleep(.5)
res=[];ok=lambda n,v,x='':(res.append(bool(v)),print(('PASS ' if v else 'FAIL ')+n+('' if v else ' '+str(x))))
nums=lambda t:t.translate(str.maketrans('٠١٢٣٤٥٦٧٨٩٫٬','0123456789.,'))
img=io.BytesIO();Image.new('RGB',(1600,1200),(220,90,30)).save(img,'JPEG');open('/tmp/p.jpg','wb').write(img.getvalue())
try:
    c('POST','/api/setup',{'phone':'01111111111'});A=c('POST','/api/auth/login',{'phone':'01111111111','password':'Admin12345'})['token']
    c('POST','/api/admin/stores',{'category_id':'c1','name':'متجر ب','commission_pct':10},A)
    s2=[x for x in c('GET','/api/admin/stores',None,A) if x['name']=='متجر ب'][0]['id']
    c('POST','/api/admin/zones',{'name':'حي الجامعة','city':'المنصورة','fee':20,'min_order':0},A)
    z2=[z for z in c('GET','/api/zones') if z['name']=='حي الجامعة'][0]['id']
    c('POST','/api/admin/users',{'role':'merchant','name':'تاجر أ','phone':'01333333333','password':'Merchant123','store_id':'s1'},A)
    c('POST','/api/admin/users',{'role':'merchant','name':'تاجر ب','phone':'01333333334','password':'Merchant123','store_id':s2},A)
    cid=c('POST','/api/admin/users',{'role':'courier','name':'مندوب','phone':'01222222222','password':'Courier123'},A)['id']
    errs=[]
    with sync_playwright() as p:
        br=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,args=['--no-sandbox'])
        def newpage(w,h):
            pg=br.new_context(viewport={'width':w,'height':h},locale='ar-EG',accept_downloads=True).new_page()
            pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' and 'ERR_' not in m.text and 'status of 4' not in m.text else None);return pg
        pg=newpage(1280,800);pg.goto(B+'/merchant.html')
        pg.fill('input[name=phone]','01111111111');pg.fill('input[name=password]','Admin12345');pg.click('.btn');pg.wait_for_selector('#toast .e');ok('non-merchant login rejected','ليس حساب تاجر' in pg.inner_text('#toast'))
        pg.fill('input[name=phone]','01333333333');pg.fill('input[name=password]','Merchant123');pg.click('.btn');pg.wait_for_selector('#v h2');ok('merchant login + store name shown','مطعم النيل' in pg.inner_text('#sn'))
        pg.screenshot(path='test/shots/m1-dashboard.png')
        # منتج مع رفع صورة
        pg.goto(B+'/merchant.html#/products');pg.click('#ad');pg.fill('input[name=name]','برجر');pg.fill('input[name=section]','وجبات');pg.fill('input[name=price]','80');pg.fill('input[name=sale_price]','70');pg.fill('input[name=stock]','5')
        pg.set_input_files('input[data-f=image_url]','/tmp/p.jpg');pg.wait_for_function("document.querySelector('[data-pv=image_url]').src.includes('/api/img/')");ok('image uploaded from device (D1)',True)
        pg.click('.md button:has-text("حفظ")');pg.wait_for_selector('td:has-text("برجر")')
        ok('thumbnail loads from /api/img',pg.evaluate("new Promise(r=>{const i=document.querySelector('img.th');i.complete&&i.naturalWidth?r(true):i.onload=()=>r(true)})"))
        pg.click('button:has-text("حذف")') if False else None
        # إضافة منتج ثانٍ ثم حذفه
        pg.click('#ad');pg.fill('input[name=name]','مؤقت');pg.fill('input[name=price]','10');pg.click('.md button:has-text("حفظ")');pg.wait_for_selector('td:has-text("مؤقت")')
        pg.once('dialog',lambda d:d.accept());pg.click('tr:has-text("مؤقت") [data-d]');pg.wait_for_function("!document.body.innerText.includes('مؤقت')");ok('delete product',True)
        pg.click('tr:has-text("برجر") [data-t]');pg.wait_for_selector('tr:has-text("برجر") .bd.no');ok('toggle availability off',True);pg.click('tr:has-text("برجر") [data-t]');pg.wait_for_selector('tr:has-text("برجر") .bd.ok')
        # خيارات
        pg.click('tr:has-text("برجر") [data-op]');pg.wait_for_selector('#gf')
        pg.fill('#gf input[name=name]','الحجم');pg.check('#gf input[name=required]');pg.click('#gf .btn');pg.wait_for_selector('.grp:has(b:text-is("الحجم"))')
        for n,pr in[('كبير','10'),('وسط','0')]:
            pg.fill('.grp:has(b:text-is("الحجم")) [data-nn]',n);pg.fill('.grp:has(b:text-is("الحجم")) [data-np]',pr);pg.click('.grp:has(b:text-is("الحجم")) [data-na]');pg.wait_for_selector(f'.grp:has(b:text-is("الحجم")) input[value="{n}"]')
        pg.fill('#gf input[name=name]','إضافات');pg.check('#gf input[name=multiple]');pg.fill('#gf input[name=max_select]','2');pg.click('#gf .btn');pg.wait_for_selector('.grp:has(b:text-is("إضافات"))')
        for n,pr in[('جبنة','5'),('صوص','3'),('بصل','1')]:
            pg.fill('.grp:has(b:text-is("إضافات")) [data-nn]',n);pg.fill('.grp:has(b:text-is("إضافات")) [data-np]',pr);pg.click('.grp:has(b:text-is("إضافات")) [data-na]');pg.wait_for_selector(f'.grp:has(b:text-is("إضافات")) input[value="{n}"]')
        pg.screenshot(path='test/shots/m2-options.png');pid=[x for x in c('GET','/api/stores/s1/products') if x['name']=='برجر'][0]['id']
        grp=c('GET','/api/products/'+pid)['groups'];ok('options saved in backend (2 groups, 5 choices)',len(grp)==2 and sum(len(g['choices']) for g in grp)==5 and grp[0]['required']==1 and grp[1]['max_select']==2)
        pg.keyboard.press('Escape');pg.click('.ov [data-x]')
        # عرض
        pg.goto(B+'/merchant.html#/offers');pg.click('#ad');pg.fill('input[name=title]','خصم 10%');pg.fill('input[name=discount_pct]','10');pg.click('.md button:has-text("حفظ")');pg.wait_for_selector('td:has-text("خصم 10%")');ok('offer created',True)
        # بيانات المحل + مناطق
        pg.goto(B+'/merchant.html#/store');pg.wait_for_selector('#sf');pg.fill('input[name=hours]','10 ص - 12 م');pg.set_input_files('input[data-f=cover_url]','/tmp/p.jpg');pg.wait_for_function("document.querySelector('[data-pv=cover_url]').src.includes('/api/img/')")
        pg.click('#sf button.btn.w');pg.wait_for_function("document.querySelector('#toast').innerText.includes('تم حفظ بيانات')")
        pg.uncheck('#za');pg.check('#zl input[value=z1]');pg.click('#zs');pg.wait_for_function("document.querySelector('#toast').innerText.includes('المناطق')")
        st=c('GET','/api/stores/s1');ok('store info + cover persisted',st['hours']=='10 ص - 12 م' and '/api/img/' in st['cover_url'])
        pg.screenshot(path='test/shots/m3-store.png',full_page=True)
        # ===== العميل =====
        cu=newpage(390,844);cu.goto(B+'/shop');cu.wait_for_selector('#zn')
        cu.select_option('#zn',z2);cu.wait_for_function("!document.querySelector('#sl').innerText.includes('مطعم النيل')");ok('zone filter hides store not serving zone',True)
        cu.select_option('#zn','z1');cu.wait_for_selector('.sc:has-text("مطعم النيل")');ok('zone filter shows store serving zone',True)
        cu.click('.sc:has-text("مطعم النيل")');cu.wait_for_selector('.pr');ok('menu grouped by section','وجبات' in cu.inner_text('#v'))
        cu.click('.pr:has-text("برجر")');cu.wait_for_selector('#ad');cu.click('#ad');ok('required option enforced in UI',cu.is_visible('#ad') and 'الحجم' in cu.inner_text('#toast'))
        cu.check('input[data-n="كبير"]');cu.check('input[data-n="جبنة"]');cu.check('input[data-n="صوص"]');cu.click('input[data-n="بصل"]');ok('max selections enforced',not cu.is_checked('input[data-n="بصل"]'))
        cu.click('#p');lab=nums(cu.inner_text('#ad'));ok('live price in modal (88x2=176)','176' in lab,lab);cu.screenshot(path='test/shots/m4-customer-options.png');cu.click('#ad')
        cu.goto(B+'/shop#/auth');cu.click('#sw');cu.fill('input[name=name]','سارة');cu.fill('input[name=phone]','01666666666');cu.fill('input[name=password]','Customer123');cu.click('#f button');cu.wait_for_function("location.hash==='#/'" )
        cu.goto(B+'/shop#/cart');cu.wait_for_selector('[data-u]');ok('cart shows chosen options','كبير' in cu.inner_text('#v'),cu.inner_text('#v')[:300])
        cu.goto(B+'/shop#/checkout');cu.wait_for_selector('#go');cu.fill('#ad','شارع الجلاء');cu.select_option('#zn',z2);cu.click('#go');cu.wait_for_function("document.querySelector('#toast').innerText.includes('لا يخدم')");ok('order from non-serving store blocked',('لا يخدم' in cu.inner_text('#toast')),cu.inner_text('#toast'))
        cu.select_option('#zn','z1');cu.fill('#ad','شارع الجلاء');cu.fill('textarea[name=notes]','بدون بصل رجاءً');cu.click('#go');cu.wait_for_selector('a:has-text("تتبع الطلب")');tot=nums(cu.inner_text('#v'));ok('server total 173.4',('173.4' in tot or '173,4' in tot),tot[:120])
        oid=cu.locator('a:has-text("تتبع الطلب")').get_attribute('href').split('/order/')[1]
        ok('stock decremented 5->3',[x for x in c('GET','/api/stores/s1/products') if x['id']==pid][0]['stock']==3)
        # ===== التاجر يستقبل الطلب =====
        pg.goto(B+'/merchant.html#/orders');pg.wait_for_selector('[data-o]');pg.click('[data-o]');pg.wait_for_selector('[data-s=accepted]')
        t=pg.inner_text('.md');ok('order detail: customer, notes, options','سارة' in t and 'بدون بصل' in t and 'جبنة' in t and '01666666666' in t)
        pg.screenshot(path='test/shots/m5-order.png')
        for s_,lbl in[('accepted','تم القبول'),('preparing','قيد التجهيز'),('ready','جاهز للاستلام')]:
            pg.click(f'[data-s={s_}]');pg.wait_for_selector('.ov',state='detached');pg.click('[data-o]');pg.wait_for_selector('.md .bd:has-text("'+lbl+'")')
        ok('merchant advanced new->accepted->preparing->ready',not pg.locator('[data-s]').count());pg.click('.ov [data-x]')
        cu.goto(B+'/shop#/order/'+oid);cu.wait_for_selector('.tl');ok('customer tracking sees ready','جاهز للاستلام' in cu.inner_text('.tl div.c'))
        # توصيل عبر API ثم المالية
        D=c('POST','/api/auth/login',{'phone':'01222222222','password':'Courier123'})['token'];c('POST',f'/api/orders/{oid}/assign',{'courierId':cid,'overrideUnavailable':True},A)
        for x in['with_courier','on_way','delivered']:c('POST',f'/api/orders/{oid}/status',{'status':x},D)
        pg.goto(B+'/merchant.html#/finance');pg.wait_for_selector('.grid');ft=nums(pg.inner_text('#v'));ok('finance due = 158.4-19.01 = 139.39','139.39' in ft or '139,39' in ft,ft[:200]);pg.screenshot(path='test/shots/m6-finance.png')
        c('POST','/api/admin/settlements',{'store_id':'s1','amount':100,'idem':'k1','note':'دفعة'},A);pg.reload();pg.wait_for_selector('td:has-text("دفعة")');ok('settlement visible to merchant',True)
        pg.goto(B+'/merchant.html#/reports');pg.wait_for_selector('.two');rt=nums(pg.inner_text('#v'));ok('report: sales 158.4 + top product','158.4' in rt.replace(',','.') and 'برجر' in rt)
        with pg.expect_download() as d:pg.click('#cv')
        ok('CSV export downloads',d.value.suggested_filename=='orders.csv')
        pg.goto(B+'/merchant.html#/dashboard');pg.wait_for_selector('.bars');pg.screenshot(path='test/shots/m7-dashboard.png')
        # رفض طلب يعيد المخزون
        Ct=c('POST','/api/auth/login',{'phone':'01666666666','password':'Customer123'})['token']
        o2=c('POST','/api/orders',{'name':'س','phone':'01666666666','address':'x','zoneId':'z1','items':[{'productId':pid,'qty':1,'options':[grp[0]['choices'][1]['id']]}]},Ct)
        ok('second order placed (stock 3->2)',[x for x in c('GET','/api/stores/s1/products') if x['id']==pid][0]['stock']==2)
        pg.goto(B+'/merchant.html#/orders');pg.wait_for_selector('tr:has-text("جديد") [data-o]');pg.click('tr:has-text("جديد") [data-o]');pg.wait_for_selector('[data-s=cancelled]');pg.once('dialog',lambda d:d.accept());pg.click('[data-s=cancelled]');pg.wait_for_selector('.ov',state='detached')
        ok('reject cancels order and restores stock',[x for x in c('GET','/api/stores/s1/products') if x['id']==pid][0]['stock']==3)
        # ===== عزل التاجر ب =====
        pb=newpage(390,844);pb.goto(B+'/merchant.html');pb.fill('input[name=phone]','01333333334');pb.fill('input[name=password]','Merchant123');pb.click('.btn');pb.wait_for_selector('#v h2')
        ok('B sees own store name only','متجر ب' in pb.inner_text('#sn') and 'مطعم النيل' not in pb.inner_text('body'))
        pb.goto(B+'/merchant.html#/products');pb.wait_for_selector('.empty,table');ok('B product list excludes A products','برجر' not in pb.inner_text('#v'))
        pb.goto(B+'/merchant.html#/orders');pb.wait_for_selector('.empty,table');ok('B orders list excludes A orders','لا توجد طلبات' in pb.inner_text('#v'))
        r=pb.evaluate("""async([oid,pid,gid])=>{const t=localStorage.getItem('mt'),h={'content-type':'application/json',authorization:'Bearer '+t},o={};
 o.order=(await fetch('/api/orders/'+oid,{headers:h})).status;o.status=(await fetch('/api/orders/'+oid+'/status',{method:'POST',headers:h,body:'{"status":"cancelled"}'})).status;
 o.optsRead=(await fetch('/api/manage/products/'+pid+'/options',{headers:h})).status;o.optsAdd=(await fetch('/api/manage/products/'+pid+'/option-groups',{method:'POST',headers:h,body:'{"name":"x"}'})).status;
 o.prodPut=(await fetch('/api/admin/products/'+pid,{method:'PUT',headers:h,body:'{"price":1}'})).status;o.prodDel=(await fetch('/api/admin/products/'+pid,{method:'DELETE',headers:h})).status;
 o.zones=(await fetch('/api/manage/stores/s1/zones',{method:'PUT',headers:h,body:'{"all_zones":true}'})).status;o.fin=(await fetch('/api/admin/finance',{headers:h})).status;o.stores=(await fetch('/api/admin/stores/s1',{method:'PUT',headers:h,body:'{"commission_pct":0}'})).status;return o}""",[oid,pid,grp[0]['id']])
        ok('B direct API attacks all denied '+json.dumps(r),r['order']==404 and r['status']==403 and r['optsRead']==404 and r['optsAdd']==404 and r['prodPut']==404 and r['prodDel']==404 and r['zones']==404 and r['fin']==403 and r['stores']==403)
        ok('A product untouched after attacks',[x for x in c('GET','/api/stores/s1/products') if x['id']==pid][0]['price']==80)
        pb.goto(B+'/merchant.html#/dashboard');pb.screenshot(path='test/shots/m8-mobile-dashboard.png')
        br.close();ok('no JS errors '+str(errs),not errs)
    print(sum(res),'/',len(res))
finally:
    import os,signal
    os.killpg(srv.pid,signal.SIGTERM)
sys.exit(0 if all(res) else 1)
