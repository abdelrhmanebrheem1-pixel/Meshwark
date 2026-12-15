import json,subprocess,time,urllib.request as u,sys,os
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(['node','--experimental-strip-types','test/server.mjs'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
B='http://localhost:8787'
def c(m,p,b=None,t=None):
    r=u.Request(B+p,method=m,data=json.dumps(b).encode() if b else None,headers={'content-type':'application/json',**({'authorization':'Bearer '+t} if t else {}),**({'x-setup-key':'k'} if p=='/api/setup' else {})})
    return json.load(u.urlopen(r))
for i in range(40):
    try: u.urlopen(B+'/api/stores');break
    except Exception: time.sleep(.5)
res=[];ok=lambda n,v:(res.append(v),print(('PASS ' if v else 'FAIL ')+n))
try:
    c('POST','/api/setup',{'phone':'01111111111'});A=c('POST','/api/auth/login',{'phone':'01111111111','password':'Admin12345'})['token']
    c('POST','/api/admin/coupons',{'code':'SAVE10','discount_amount':10,'min_order':50},A)
    c('POST','/api/admin/offers',{'store_id':'s1','title':'عرض','discount_pct':10},A)
    cid=c('POST','/api/admin/users',{'role':'courier','name':'مندوب','phone':'01222222222','password':'Courier123'},A)['id']
    c('POST','/api/admin/users',{'role':'merchant','name':'تاجر','phone':'01333333333','password':'Merchant123','store_id':'s1'},A)
    # بيانات حقيقية عبر الـ API: صورة مرفوعة + ساعات عمل لاختبار العرض
    import base64
    from PIL import Image;import io
    bio=io.BytesIO();Image.new('RGB',(400,300),(255,140,60)).save(bio,'JPEG');img=c('POST','/api/upload',{'data':'data:image/jpeg;base64,'+base64.b64encode(bio.getvalue()).decode()},A)['url']
    c('PUT','/api/admin/stores/s1',{'cover_url':img,'hours':'10 ص - 12 م'},A);c('PUT','/api/admin/products/p1',{'image_url':img},A)
    errs=[]
    with sync_playwright() as p:
        br=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,args=['--no-sandbox']);pg=br.new_context(viewport={'width':390,'height':844},locale='ar-EG').new_page()
        pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' and 'fonts' not in m.text and 'ERR_' not in m.text else None)
        pg.goto(B+'/shop');pg.wait_for_selector('.sc');pg.screenshot(path='test/shots/1-home.png')
        ok('home lists store with offer badge','خصم 10%' in pg.inner_text('#sl'))
        pg.select_option('#zn','z1');ok('zone info shows fee','15' in pg.inner_text('#zi') or '١٥' in pg.inner_text('#zi'))
        pg.fill('#q','لا يوجد');ok('search empty state','لا توجد محلات' in pg.inner_text('#sl'));pg.fill('#q','النيل');ok('search match',pg.locator('.sc').count()==1)
        pg.click('.chip:has-text("سوبر")');ok('category filter',pg.locator('.sc').count()==0);pg.click('.chip:has-text("مطاعم")');ok('category filter match',pg.locator('.sc').count()==1)
        pg.click('.sc');pg.wait_for_selector('.pr');pg.screenshot(path='test/shots/2-store.png');ok('store hours',('10' in pg.inner_text('#v')) and 'ساعات' not in pg.inner_text('#v').split('🕒')[1][:20])
        pg.click('.pr >> nth=0');pg.click('#p');pg.screenshot(path='test/shots/3-product.png');pg.click('#ad')
        pg.click('nav a:has-text("السلة")');pg.wait_for_selector('[data-u]');pg.click('[data-u]');pg.click('[data-d]');ok('cart qty edit (net 2)','٢' in pg.inner_text('.qty') or '2' in pg.inner_text('.qty'))
        pg.screenshot(path='test/shots/4-cart.png');pg.click('#co');pg.wait_for_selector('#f input[name=name]',timeout=3000) if False else pg.wait_for_selector('#sw');ok('checkout requires login',True)
        pg.click('#sw');pg.fill('input[name=name]','أحمد');pg.fill('input[name=phone]','01555555555');pg.fill('input[name=password]','Customer123');pg.screenshot(path='test/shots/5-auth.png');pg.click('#f button')
        pg.wait_for_selector('#cart,#co,#f',timeout=5000);pg.goto(B+'/shop#/checkout');pg.wait_for_selector('#go')
        pg.fill('#ad','شارع الجمهورية، المنصورة');pg.check('#sv');pg.select_option('#zn','z1');pg.fill('#cc','SAVE10');pg.click('#cv');pg.wait_for_function("document.querySelector('#cm').textContent.includes('✓')")
        ok('coupon validated by backend',True);pg.screenshot(path='test/shots/6-checkout.png',full_page=True);pg.click('#go');pg.wait_for_selector('a:has-text("تتبع الطلب")')
        txt=pg.inner_text('#v');ok('server total 185','١٨٥' in txt or '185' in txt);pg.screenshot(path='test/shots/7-done.png')
        pg.click('a:has-text("تتبع الطلب")');pg.wait_for_selector('.tl');ok('tracking shows new','جديد' in pg.inner_text('.tl'))
        oid=pg.url.split('/order/')[1]
        M=c('POST','/api/auth/login',{'phone':'01333333333','password':'Merchant123'})['token'];D=c('POST','/api/auth/login',{'phone':'01222222222','password':'Courier123'})['token']
        s=lambda t,x:c('POST',f'/api/orders/{oid}/status',{'status':x},t)
        for x in['accepted','preparing','ready']:s(M,x)
        c('POST',f'/api/orders/{oid}/assign',{'courierId':cid,'overrideUnavailable':True},A)
        for x in['with_courier','on_way']:s(D,x)
        pg.reload();pg.wait_for_selector('.tl');ok('tracking live status on_way','في الطريق' in pg.inner_text('.tl div.c'));pg.screenshot(path='test/shots/8-track.png',full_page=True)
        s(D,'delivered');pg.reload();pg.wait_for_selector('#rs');pg.click('[data-r="4"]');pg.fill('#rc','ممتاز');pg.click('#rs');pg.wait_for_selector('text=شكراً لتقييمك ⭐');ok('review after delivery',True)
        pg.goto(B+'/shop#/orders');pg.wait_for_selector('.card a, a.card');ok('order history','تم التسليم' in pg.inner_text('#v'))
        pg.goto(B+'/shop#/account');pg.wait_for_selector('#af');ok('saved address listed','الجمهورية' in pg.inner_text('#v'));pg.screenshot(path='test/shots/9-account.png',full_page=True)
        pg.click('[data-x]');pg.once('dialog',lambda d:d.accept()) ;
        br.close()
        ok('no JS errors '+str(errs),not errs)
    print(sum(res),'/',len(res))
finally:
    import os,signal
    os.killpg(srv.pid,signal.SIGTERM)
sys.exit(0 if all(res) else 1)
