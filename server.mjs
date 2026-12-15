import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {makeD1} from './d1shim.mjs';
const mod=(await import('../src/index.ts')).default;const db=makeD1();
for(const f of ['schema','002_schema','003_schema','004_schema','005_schema','006_schema','007_schema','seed'])db.exec(fs.readFileSync(`db/${f}.sql`,'utf8'));
const env={DB:db,JWT_SECRET:'x'.repeat(32),SETUP_KEY:'k',ADMIN_PASSWORD:'Admin12345'};
const MT={'.html':'text/html;charset=utf-8','.js':'text/javascript','.jpg':'image/jpeg','.css':'text/css'};
http.createServer(async(q,s)=>{const u=new URL(q.url,'http://x');
if(u.pathname.startsWith('/api/')){const ch=[];for await(const c of q)ch.push(c);const r=await mod.fetch(new Request(u,{method:q.method,headers:q.headers,body:['GET','HEAD'].includes(q.method)?undefined:Buffer.concat(ch)}),env);
s.writeHead(r.status,Object.fromEntries(r.headers));return s.end(Buffer.from(await r.arrayBuffer()))}
let f=path.join('public',u.pathname==='/'?'index.html':u.pathname==='/shop'?'shop.html':u.pathname);
if(!fs.existsSync(f)){s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':MT[path.extname(f)]||'application/octet-stream'});s.end(fs.readFileSync(f))}).listen(8787,()=>console.log('up'));
