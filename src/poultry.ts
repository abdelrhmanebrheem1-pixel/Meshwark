import type { Env, U } from './index.ts';
const json=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json','cache-control':'no-store'}});
const id=()=>crypto.randomUUID();
const phone=(v:any)=>/^\d{10,15}$/.test(String(v||''));
const date=(v:any)=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const clean=(v:any,n=180)=>String(v??'').trim().slice(0,n);
const role=(u:U)=>String((u as any).market_role||'');
export async function poultry(env:Env,u:U|null,p:string,m:string,b:any,url:URL,hash:(p:string)=>Promise<string>,sign:(u:U)=>Promise<string>):Promise<Response|null>{
 const db=env.DB;
 // Public farmer/trader registration. Both use the existing customer auth role, with a separate market_role.
 if(p==='/api/market/register'&&m==='POST'){
  const r=b.role==='farmer'?'farmer':b.role==='trader'?'trader':'';
  const name=clean(b.name,100),ph=clean(b.phone,20),pw=String(b.password||'');
  if(!r||!name||!phone(ph)||pw.length<8)return json({error:'invalid_input'},400);
  if(await db.prepare('SELECT 1 FROM users WHERE phone=?').bind(ph).first())return json({error:'phone_exists'},409);
  const uid=id();await db.prepare("INSERT INTO users(id,role,market_role,name,phone,password_hash) VALUES(?,'customer',?,?,?,?)").bind(uid,r,name,ph,await hash(pw)).run();
  return json({token:await sign({id:uid,role:'customer',store_id:null,market_role:r} as U),role:r},201);
 }
 if(p==='/api/market/farms'&&m==='GET'){
  const q=clean(url.searchParams.get('q'),80),gov=clean(url.searchParams.get('governorate'),80),breed=clean(url.searchParams.get('breed'),80);
  let sql="SELECT f.id,f.name,f.governorate,f.city,f.address,f.bird_count,f.avg_weight_kg,f.breed,f.housing_type,f.sale_date,f.asking_price_kg,f.images_json,f.manager_phone,f.area_m2,CASE WHEN f.area_m2>0 THEN ROUND(f.bird_count/f.area_m2,1) END density_per_m2,u.name owner_name FROM farms f JOIN users u ON u.id=f.owner_id WHERE f.status='approved' AND f.active=1";
  const args:any[]=[];if(q){sql+=' AND (f.name LIKE ? OR f.city LIKE ? OR f.governorate LIKE ?)';args.push('%'+q+'%','%'+q+'%','%'+q+'%');}if(gov){sql+=' AND f.governorate=?';args.push(gov);}if(breed){sql+=' AND f.breed=?';args.push(breed);}
  sql+=' ORDER BY f.sale_date IS NULL,f.sale_date ASC,f.created_at DESC LIMIT 100';
  return json((await db.prepare(sql).bind(...args).all()).results);
 }
 if(!u)return null;
 if(p==='/api/market/farms'&&m==='POST'){
  if(!u||role(u)!=='farmer')return json({error:'forbidden'},403);
  const name=clean(b.name,120),ph=clean(b.manager_phone,20),addr=clean(b.address,240),birds=Number(b.bird_count),weight=Number(b.avg_weight_kg),area=Number(b.area_m2),sale=clean(b.sale_date,10),housing=['ارضى','بطاريات'].includes(b.housing_type)?b.housing_type:'';
  if(!name||!phone(ph)||!addr||!Number.isInteger(birds)||birds<1||birds>10000000||!(weight>0&&weight<20)||!(area>0&&area<1000000)||!housing||!date(sale)||!clean(b.breed,80))return json({error:'invalid_input'},400);
  const fid=id();await db.prepare("INSERT INTO farms(id,owner_id,name,manager_phone,governorate,city,address,bird_count,avg_weight_kg,breed,housing_type,sale_date,asking_price_kg,notes,images_json,area_m2) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(fid,u.id,name,ph,clean(b.governorate,80),clean(b.city,80),addr,birds,weight,clean(b.breed,80),housing,sale,Number(b.asking_price_kg)||null,clean(b.notes,1000),JSON.stringify(Array.isArray(b.images)?b.images.slice(0,8):[]),area).run();
  return json({ok:true,id:fid,status:'pending'},201);
 }
 if(p==='/api/market/farm-inquiries'&&m==='GET'){
  if(!u||role(u)!=='farmer')return json({error:'forbidden'},403);
  return json((await db.prepare('SELECT i.*,f.name farm_name,u.name trader_name,u.phone trader_phone FROM market_inquiries i JOIN farms f ON f.id=i.farm_id JOIN users u ON u.id=i.trader_id WHERE f.owner_id=? ORDER BY i.created_at DESC').bind(u.id).all()).results);
 }
 if(p==='/api/market/my-farms'&&m==='GET'){
  if(!u||role(u)!=='farmer')return json({error:'forbidden'},403);
  return json((await db.prepare('SELECT * FROM farms WHERE owner_id=? ORDER BY created_at DESC').bind(u.id).all()).results);
 }
 let mt=p.match(/^\/api\/market\/farms\/([\w-]+)$/);
 if(mt&&m==='PATCH'){
  if(!u||role(u)!=='farmer')return json({error:'forbidden'},403);
  const f=await db.prepare('SELECT id FROM farms WHERE id=? AND owner_id=?').bind(mt[1],u.id).first();if(!f)return json({error:'not_found'},404);
  const allowed=['name','manager_phone','governorate','city','address','bird_count','avg_weight_kg','breed','housing_type','sale_date','asking_price_kg','notes'];
  const vals:any[]=[];const sets:string[]=[];for(const k of allowed)if(b[k]!==undefined){sets.push(k+'=?');vals.push(['name','manager_phone','governorate','city','address','breed','housing_type','sale_date','notes'].includes(k)?clean(b[k],k==='notes'?1000:240):Number(b[k])||null);}
  if(!sets.length)return json({error:'invalid_input'},400);
  sets.push("status='pending'","updated_at=CURRENT_TIMESTAMP");vals.push(mt[1],u.id);
  await db.prepare('UPDATE farms SET '+sets.join(',')+' WHERE id=? AND owner_id=?').bind(...vals).run();return json({ok:true,status:'pending'});
 }
 if(mt&&m==='GET'){
  const f=await db.prepare("SELECT * FROM farms WHERE id=? AND (status='approved' OR owner_id=?)").bind(mt[1],u?.id||'').first<any>();if(!f)return json({error:'not_found'},404);
  const cycles=(await db.prepare('SELECT * FROM farm_cycles WHERE farm_id=? ORDER BY cycle_no DESC').bind(mt[1]).all()).results;
  return json({...f,cycles});
 }
 if(p==='/api/market/inquiries'&&m==='POST'){
  if(!u||role(u)!=='trader')return json({error:'forbidden'},403);
  const fid=clean(b.farm_id,64),qty=Number(b.quantity);if(!Number.isInteger(qty)||qty<1||qty>10000000)return json({error:'invalid_input'},400);
  const f=await db.prepare("SELECT id,bird_count FROM farms WHERE id=? AND status='approved' AND active=1").bind(fid).first<any>();if(!f)return json({error:'not_found'},404);if(qty>f.bird_count)return json({error:'quantity_exceeds_farm'},400);
  const iid=id();await db.prepare('INSERT INTO market_inquiries(id,farm_id,trader_id,quantity,target_price_kg,message) VALUES(?,?,?,?,?,?)').bind(iid,fid,u.id,qty,Number(b.target_price_kg)||null,clean(b.message,1000)).run();return json({ok:true,id:iid},201);
 }
 if(p==='/api/market/my-inquiries'&&m==='GET'){
  if(!u||role(u)!=='trader')return json({error:'forbidden'},403);
  return json((await db.prepare('SELECT i.*,f.name farm_name,f.city,f.governorate FROM market_inquiries i JOIN farms f ON f.id=i.farm_id WHERE i.trader_id=? ORDER BY i.created_at DESC').bind(u.id).all()).results);
 }
 if(p==='/api/market/favorites'&&m==='POST'){
  if(!u||role(u)!=='trader')return json({error:'forbidden'},403);
  const fid=clean(b.farm_id,64);const exists=await db.prepare('SELECT 1 FROM farm_favorites WHERE trader_id=? AND farm_id=?').bind(u.id,fid).first();
  if(exists)await db.prepare('DELETE FROM farm_favorites WHERE trader_id=? AND farm_id=?').bind(u.id,fid).run();else await db.prepare("INSERT INTO farm_favorites(trader_id,farm_id) SELECT ?,id FROM farms WHERE id=? AND status='approved'").bind(u.id,fid).run();
  return json({ok:true,favorite:!exists});
 }
 // Farm cycle management
 if(p==='/api/farm/cycles'&&m==='POST'){
  if(!u||role(u)!=='farmer')return json({error:'forbidden'},403);
  const fid=clean(b.farm_id,64),start=clean(b.start_date,10),birds=Number(b.initial_birds),weight=Number(b.initial_weight_g);
  const f=await db.prepare('SELECT id FROM farms WHERE id=? AND owner_id=?').bind(fid,u.id).first();if(!f||!date(start)||!Number.isInteger(birds)||birds<1||!(weight>0&&weight<200))return json({error:'invalid_input'},400);
  const n=Number((await db.prepare('SELECT COALESCE(MAX(cycle_no),0)+1 n FROM farm_cycles WHERE farm_id=?').bind(fid).first<any>())?.n||1),cid=id();
  await db.prepare('INSERT INTO farm_cycles(id,farm_id,cycle_no,title,breed,start_date,initial_birds,current_birds,initial_weight_g) VALUES(?,?,?,?,?,?,?,?,?)').bind(cid,fid,n,clean(b.title,100)||'دورة '+n,clean(b.breed,80),start,birds,birds,weight).run();return json({ok:true,id:cid,cycle_no:n},201);
 }
 mt=p.match(/^\/api\/farm\/cycles\/([\w-]+)\/logs$/);
 if(mt&&m==='POST'){
  if(!u||role(u)!=='farmer')return json({error:'forbidden'},403);
  const c=await db.prepare('SELECT c.* FROM farm_cycles c JOIN farms f ON f.id=c.farm_id WHERE c.id=? AND f.owner_id=?').bind(mt[1],u.id).first<any>();if(!c)return json({error:'not_found'},404);
  const d=clean(b.log_date,10),age=Number(b.age_days),weight=Number(b.avg_weight_g),feed=Number(b.feed_kg)||0,water=Number(b.water_liters)||0;
  if(!date(d)||!Number.isInteger(age)||age<0||age>100||!(weight>0&&weight<10000)||feed<0||water<0)return json({error:'invalid_input'},400);
  const mortality=Math.max(0,Math.floor(Number(b.mortality_count)||0));
  const previous=await db.prepare('SELECT mortality_count FROM cycle_daily_logs WHERE cycle_id=? AND log_date=?').bind(mt[1],d).first<any>();
  const delta=mortality-Number(previous?.mortality_count||0);
  await db.batch([
   db.prepare('INSERT INTO cycle_daily_logs(id,cycle_id,log_date,age_days,avg_weight_g,feed_kg,water_liters,light_hours,dark_hours,fan_hours,temperature_c,mortality_count,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(cycle_id,log_date) DO UPDATE SET age_days=excluded.age_days,avg_weight_g=excluded.avg_weight_g,feed_kg=excluded.feed_kg,water_liters=excluded.water_liters,light_hours=excluded.light_hours,dark_hours=excluded.dark_hours,fan_hours=excluded.fan_hours,temperature_c=excluded.temperature_c,mortality_count=excluded.mortality_count,notes=excluded.notes').bind(id(),mt[1],d,age,weight,feed,water,Number(b.light_hours)||null,Number(b.dark_hours)||null,Number(b.fan_hours)||null,Number(b.temperature_c)||null,mortality,clean(b.notes,1000)),
   db.prepare('UPDATE farm_cycles SET current_birds=MAX(0,COALESCE(current_birds,initial_birds)-?) WHERE id=?').bind(delta,mt[1])
  ]);return json({ok:true});
 }
 mt=p.match(/^\/api\/farm\/cycles\/([\w-]+)\/summary$/);
 if(mt&&m==='GET'){
  if(!u||role(u)!=='farmer')return json({error:'forbidden'},403);
  const c=await db.prepare('SELECT c.* FROM farm_cycles c JOIN farms f ON f.id=c.farm_id WHERE c.id=? AND f.owner_id=?').bind(mt[1],u.id).first<any>();if(!c)return json({error:'not_found'},404);
  const logs=(await db.prepare('SELECT * FROM cycle_daily_logs WHERE cycle_id=? ORDER BY log_date').bind(mt[1]).all<any>()).results;
  const last=logs.at(-1),first=logs[0],avgGrowth=last&&first&&Number(last.age_days)>Number(first.age_days)?Math.round((Number(last.avg_weight_g)-Number(first.avg_weight_g))/(Number(last.age_days)-Number(first.age_days))*10)/10:null,feed=logs.reduce((a:any,x:any)=>a+Number(x.feed_kg||0),0),gain=last&&first?Math.max(0,(Number(last.avg_weight_g)-Number(c.initial_weight_g))*Number(c.current_birds||c.initial_birds)/1000):0;
  const vaccinations=(await db.prepare('SELECT * FROM cycle_vaccinations WHERE cycle_id=? ORDER BY scheduled_date').bind(mt[1]).all()).results;const diseases=(await db.prepare('SELECT * FROM cycle_diseases WHERE cycle_id=? ORDER BY reported_date DESC').bind(mt[1]).all()).results;return json({cycle:c,logs,vaccinations,diseases,avg_daily_growth_g:avgGrowth,fcr:gain>0?Math.round(feed/gain*100)/100:null,total_feed_kg:feed,total_water_liters:logs.reduce((a:any,x:any)=>a+Number(x.water_liters||0),0),last});
 }
 mt=p.match(/^\/api\/farm\/cycles\/([\w-]+)\/(vaccinations|diseases)$/);
 if(mt&&m==='POST'){
  if(!u||role(u)!=='farmer')return json({error:'forbidden'},403);
  const c=await db.prepare('SELECT c.id FROM farm_cycles c JOIN farms f ON f.id=c.farm_id WHERE c.id=? AND f.owner_id=?').bind(mt[1],u.id).first();if(!c)return json({error:'not_found'},404);
  if(mt[2]==='vaccinations'){
   if(!clean(b.vaccine_name,100)||!date(b.scheduled_date))return json({error:'invalid_input'},400);
   await db.prepare('INSERT INTO cycle_vaccinations(id,cycle_id,scheduled_date,age_days,vaccine_name,status,notes) VALUES(?,?,?,?,?,?,?)').bind(id(),mt[1],b.scheduled_date,Number(b.age_days)||null,clean(b.vaccine_name,100),['scheduled','done','skipped'].includes(b.status)?b.status:'scheduled',clean(b.notes,500)).run();
  }else{
   if(!clean(b.disease_name,100)||!date(b.reported_date))return json({error:'invalid_input'},400);
   await db.prepare('INSERT INTO cycle_diseases(id,cycle_id,reported_date,age_days,disease_name,symptoms,treatment,status,notes) VALUES(?,?,?,?,?,?,?,?,?)').bind(id(),mt[1],b.reported_date,Number(b.age_days)||null,clean(b.disease_name,100),clean(b.symptoms,500),clean(b.treatment,500),['open','monitoring','closed'].includes(b.status)?b.status:'open',clean(b.notes,500)).run();
  }return json({ok:true},201);
 }
 // Administrator endpoints
 if(p.startsWith('/api/admin/poultry/')){
  if(!u||u.role!=='admin')return json({error:'forbidden'},403);
  if(p==='/api/admin/poultry/stats'&&m==='GET'){
   const [farms,pending,farmers,traders,cycles,inquiries]=await Promise.all([
    db.prepare('SELECT COUNT(*) n FROM farms').first<any>(),db.prepare("SELECT COUNT(*) n FROM farms WHERE status='pending'").first<any>(),
    db.prepare("SELECT COUNT(*) n FROM users WHERE market_role='farmer'").first<any>(),db.prepare("SELECT COUNT(*) n FROM users WHERE market_role='trader'").first<any>(),
    db.prepare("SELECT COUNT(*) n FROM farm_cycles WHERE status='active'").first<any>(),db.prepare("SELECT COUNT(*) n FROM market_inquiries WHERE status='new'").first<any>()]);
   return json({farms:farms?.n||0,pending:pending?.n||0,farmers:farmers?.n||0,traders:traders?.n||0,active_cycles:cycles?.n||0,new_inquiries:inquiries?.n||0});
  }
  if(p==='/api/admin/poultry/farms'&&m==='GET')return json((await db.prepare('SELECT f.*,u.name owner_name,u.phone owner_phone FROM farms f JOIN users u ON u.id=f.owner_id ORDER BY f.created_at DESC LIMIT 300').all()).results);
  mt=p.match(/^\/api\/admin\/poultry\/farms\/([\w-]+)\/status$/);
  if(mt&&m==='POST'&&['approved','rejected'].includes(b.status)){await db.prepare('UPDATE farms SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(b.status,mt[1]).run();return json({ok:true});}
  if(p==='/api/admin/poultry/inquiries'&&m==='GET')return json((await db.prepare('SELECT i.*,f.name farm_name,u.name trader_name,u.phone trader_phone FROM market_inquiries i JOIN farms f ON f.id=i.farm_id JOIN users u ON u.id=i.trader_id ORDER BY i.created_at DESC LIMIT 300').all()).results);
  mt=p.match(/^\/api\/admin\/poultry\/inquiries\/([\w-]+)$/);
  if(mt&&m==='PATCH'&&['new','contacted','accepted','rejected','closed'].includes(b.status)){await db.prepare('UPDATE market_inquiries SET status=? WHERE id=?').bind(b.status,mt[1]).run();return json({ok:true});}
  return json({error:'not_found'},404);
 }
 return null;
}