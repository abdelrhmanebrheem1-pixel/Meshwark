import fs from 'node:fs';
let pass=0,fail=0;
for(const file of ['public/poultry.html','public/poultry-admin.html','public/shop.html']){
 const html=fs.readFileSync(file,'utf8');
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map(x=>x[1]);
 try{if(!scripts.length)throw new Error('no inline script');for(const js of scripts)new Function(js);pass++;console.log('PASS inline JavaScript syntax: '+file)}catch(e){fail++;console.error('FAIL '+file+': '+e.message)}
}
console.log(pass+' passed, '+fail+' failed');if(fail)process.exit(1);
