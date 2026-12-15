import os,signal,json,subprocess,time,sys,urllib.request as u
from playwright.sync_api import sync_playwright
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
try:
    c('POST','/api/setup',{'phone':'01111111111'});A=c('POST','/api/auth/login',{'phone':'01111111111','password':'Admin12345'})['token']
    mk=lambda role,n,ph,**k:c('POST','/api/admin/users',{'role':role,'name':n,'phone':ph,'password':'Passw0rd123',**k},A)['id']
    ka=mk('courier','أحمد المندوب','01220000001');kb=mk('courier','بلال المندوب','01220000002');mk('merchant','تاجر','01330000001',store_id='s1')
    M=c('POST','/api/auth/login',{'phone':'01330000001','password':'Passw0rd123'})['token']
    C=c('POST','/api/auth/register',{'name':'منى','phone':'01440000001','password':'Customer123'})['token']
    def order(note):
        return c('POST','/api/orders',{'name':'منى','phone':'01440000001','address':'شارع الجمهورية، المنصورة','zoneId':'z1','notes':note,'items':[{'productId':'p1','qty':1}]},C)['orders'][0]
    o1,o2,o3,o4=order('الدور الثالث'),order('رن مرتين'),order('طلب بلال'),order('طلب جديد')
    asg=lambda o,k:c('POST',f"/api/orders/{o['orderId']}/assign",{'courierId':k,'overrideUnavailable':True},A)
    asg(o1,ka);asg(o2,ka);asg(o3,kb)
    errs=[]
    with sync_playwright() as p:
        br=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,args=['--no-sandbox'])
        def newpage(w,h):
            pg=br.new_context(viewport={'width':w,'height':h},locale='ar-EG').new_page()
            pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' and 'ERR_' not in m.text and 'status of 4' not in m.text else None);return pg
        pg=newpage(390,844);pg.goto(B+'/courier.html')
        pg.fill('input[name=phone]','01330000001');pg.fill('input[name=password]','Passw0rd123');pg.click('.btn');pg.wait_for_selector('#toast div');ok('merchant account rejected on courier app','ليس حساب مندوب' in pg.inner_text('#toast'))
        pg.fill('input[name=phone]','01220000001');pg.fill('input[name=password]','Passw0rd123');pg.click('.btn');pg.wait_for_selector('.grid');ok('courier login shows name','أحمد المندوب' in pg.inner_text('header'))
        ok('starts unavailable',not pg.is_checked('#av'));pg.check('#av');pg.wait_for_function("document.querySelector('#avl').textContent==='متاح'");ok('availability persisted in backend',c('GET','/api/courier/me',None,c('POST','/api/auth/login',{'phone':'01220000001','password':'Passw0rd123'})['token'])['status']=='available')
        pg.wait_for_selector('.card.new');t=pg.inner_text('#v');ok('home: 2 pending tasks, only own orders',pg.locator('.card.new').count()==2 and o1['number'] in t and o2['number'] in t and o3['number'] not in t)
        s=nums(pg.inner_text('.grid'));ok('home stats present','مهام نشطة' in s and 'أرباح اليوم' in s and 'مستحقاتك' in s)
        card=f".card[data-id='{o1['orderId']}']";ok('call + map links',pg.locator(card+" a[href='tel:01440000001']").count()==1 and 'google.com/maps' in pg.locator(card+" a[target=_blank]").nth(1).get_attribute('href') and '%D8%B4' in pg.locator(card+" a[target=_blank]").nth(1).get_attribute('href'))
        ok('collect amount + notes shown','115' in nums(pg.inner_text(card)) and 'الدور الثالث' in pg.inner_text(card));pg.screenshot(path='test/shots/k1-home-mobile.png')
        pg.click(card+' [data-a=accept]');pg.wait_for_function(f"document.querySelector(\"{card}\").innerText.includes('بانتظار جاهزية')");ok('accept task',True)
        # رفض
        c2=f".card[data-id='{o2['orderId']}']";pg.click(c2+' [data-a=reject]');pg.click('#go');pg.wait_for_function("document.querySelector('#toast').innerText.includes('سبب')");ok('reject needs reason',True)
        pg.fill('#rr','المنطقة بعيدة عني');pg.click('#go');pg.wait_for_function(f"!document.body.innerText.includes('{o2['number']}')");ok('reject removes task',True)
        ok('rejected order back to admin pool (unassigned)',[x for x in c('GET','/api/orders',None,A) if x['id']==o2['orderId']][0]['courier_id'] is None)
        ok('admin notified of rejection',any('رفض' in n['title'] for n in c('GET','/api/notifications',None,A)))
        # جاهزية المتجر -> إشعار تلقائي
        for st in['accepted','preparing','ready']:c('POST',f"/api/orders/{o1['orderId']}/status",{'status':st},M)
        pg.wait_for_function("document.querySelector('#toast').innerText.includes('جاهز')",timeout=25000);ok('live notification toast on ready (polling)',True)
        pg.wait_for_selector(card+' [data-a=with_courier]',timeout=25000);ok('task view auto-refreshed to pickup state',True);pg.screenshot(path='test/shots/k2-task-mobile.png')
        pg.click(card+' [data-a=with_courier]');pg.wait_for_selector(card+' [data-a=on_way]');pg.click(card+' [data-a=on_way]');pg.wait_for_selector(card+' [data-a=delivered]')
        ok('status steps: pickup -> on way -> deliver available in order',pg.locator(card+' [data-a=with_courier]').count()==0)
        pg.once('dialog',lambda d:d.accept());pg.click(card+' [data-a=delivered]');pg.wait_for_function(f"!document.body.innerText.includes('{o1['number']}')");ok('delivery confirmed in UI',True)
        K=c('POST','/api/auth/login',{'phone':'01220000001','password':'Passw0rd123'})['token']
        ok('backend status delivered + customer notified',c('GET','/api/orders/'+o1['orderId'],None,C)['status']=='delivered' and any('تم التسليم' in n['body'] for n in c('GET','/api/notifications',None,C)))
        pg.goto(B+'/courier.html#/history');pg.wait_for_selector('.card[data-id]');ok('history lists delivered order',o1['number'] in pg.inner_text('#v') and 'تم التسليم' in pg.inner_text('#v'))
        pg.click('[data-a=detail]');pg.wait_for_selector('.md');mt=nums(pg.inner_text('.md'));ok('history detail: items, collect, earning',('115' in mt) and 'وجبة' in pg.inner_text('.md') and '15' in mt);pg.click('.md [data-x]')
        pg.goto(B+'/courier.html#/earnings');pg.wait_for_selector('#rq');et=nums(pg.inner_text('#v'));ok('earnings: today 15 / unpaid 15',et.count('15')>=3 and not pg.is_disabled('#rq'));pg.screenshot(path='test/shots/k3-earnings-mobile.png',full_page=True)
        pg.once('dialog',lambda d:d.accept());pg.click('#rq');pg.wait_for_function("document.querySelector('#rq').innerText.includes('قيد المراجعة')");ok('payout request via UI',True)
        pr=c('GET','/api/admin/payout-requests',None,A);ok('admin sees request',len(pr)==1 and pr[0]['amount']==15)
        c('POST',f"/api/admin/payout-requests/{pr[0]['id']}/approve",{},A);pg.reload();pg.wait_for_selector('#rq');pt=nums(pg.inner_text('#v'));ok('payments history + approved request after approval','تم الصرف' in pg.inner_text('#v') and 'مصروف' in pg.inner_text('#v') and 'لا توجد مستحقات' in pg.inner_text('#rq'))
        # إسناد جديد أثناء فتح الصفحة
        pg.goto(B+'/courier.html#/tasks');pg.wait_for_selector('.empty');asg(o4,ka)
        pg.wait_for_function("document.querySelector('#toast').innerText.includes('مسند')",timeout=25000);ok('assignment notification toast',True)
        pg.wait_for_selector(f".card[data-id='{o4['orderId']}']",timeout=25000);ok('new task appears automatically',True)
        ok('bell badge shows unread count',not pg.locator('#bc').is_hidden() and int(nums(pg.inner_text('#bc')))>=1);pg.click('#bell');pg.wait_for_selector('#mr')
        ok('notifications page lists assignment','مسند' in pg.inner_text('#v'));pg.click('#mr');pg.wait_for_function("document.querySelector('#bc').hidden");ok('mark all read clears badge',True);pg.screenshot(path='test/shots/k4-notes-mobile.png')
        pg.uncheck('#av');pg.wait_for_function("document.querySelector('#avl').textContent==='غير متاح'");ok('availability off persisted',c('GET','/api/courier/me',None,K)['status']=='offline')
        # ===== الكمبيوتر =====
        dk=newpage(1280,800);dk.goto(B+'/courier.html');dk.fill('input[name=phone]','01220000001');dk.fill('input[name=password]','Passw0rd123');dk.click('.btn');dk.wait_for_selector('.grid')
        ok('desktop: nav visible in flow (not fixed overlay)',dk.evaluate("getComputedStyle(document.querySelector('nav')).position")=='static');dk.screenshot(path='test/shots/k5-home-desktop.png')
        dk.goto(B+'/courier.html#/tasks');dk.wait_for_selector(f".card[data-id='{o4['orderId']}']");dk.click(f".card[data-id='{o4['orderId']}'] [data-a=detail]");dk.wait_for_selector('.md');ok('desktop: detail modal opens + centered',dk.is_visible('.md'));dk.screenshot(path='test/shots/k6-detail-desktop.png')
        # ===== عزل المندوب ب =====
        pb=newpage(390,844);pb.goto(B+'/courier.html');pb.fill('input[name=phone]','01220000002');pb.fill('input[name=password]','Passw0rd123');pb.click('.btn');pb.wait_for_selector('.grid')
        bt=pb.inner_text('#v');ok('B sees only own task, none of A',o3['number'] in bt and o1['number'] not in bt and o4['number'] not in bt)
        r=pb.evaluate("""async([o1,o4,o3])=>{const t=localStorage.getItem('kt'),h={'content-type':'application/json',authorization:'Bearer '+t},o={};const g=async(u,m='GET',b)=>(await fetch('/api'+u,{method:m,headers:h,body:b?JSON.stringify(b):undefined})).status;
 o.detail1=await g('/orders/'+o1);o.detail4=await g('/orders/'+o4);o.status=await g(`/orders/${o4}/status`,'POST',{status:'with_courier'});o.accept=await g(`/courier/tasks/${o4}/accept`,'POST');o.reject=await g(`/courier/tasks/${o4}/reject`,'POST',{reason:'اختبار'});
 o.price=await g('/admin/orders/'+o3,'PUT',{total:1});o.settle=await g('/admin/settlements','POST',{store_id:'s1',amount:5,idem:'q'});o.payout=await g('/admin/courier-payouts','POST',{courier_id:'x'});o.approve=await g('/admin/payout-requests/zzz/approve','POST');
 o.skip=await g(`/orders/${o3}/status`,'POST',{status:'delivered'});o.sum=(await (await fetch('/api/courier/summary',{headers:h})).json()).total;o.list=(await (await fetch('/api/orders',{headers:h})).json()).map(x=>x.id);return o}""",[o1['orderId'],o4['orderId'],o3['orderId']])
        ok('B direct API attacks denied '+json.dumps(r),r['detail1']==404 and r['detail4']==404 and r['status']==403 and r['accept']==404 and r['reject']==404 and all(r[k]>=400 for k in['price','settle','payout','approve','skip']) and r['sum']==0 and r['list']==[o3['orderId']])
        ok('A order untouched after B attacks',c('GET','/api/orders/'+o4['orderId'],None,K)['courier_id']==ka)
        br.close();ok('no JS errors '+str(errs),not errs)
    print(sum(res),'/',len(res))
finally: os.killpg(srv.pid,signal.SIGTERM)
sys.exit(0 if all(res) else 1)
