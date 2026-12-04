import fs from 'node:fs/promises';
const assets={};
for(const f of await fs.readdir('public')){
 const ext=f.split('.').pop();
 const type={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',webp:'image/webp'}[ext];
 assets['/'+f]=[type,await fs.readFile('public/'+f,ext==='webp'?'base64':'utf8')];
}
await fs.mkdir('dist/server',{recursive:true});
await fs.writeFile('dist/server/index.js','const assets='+JSON.stringify(assets)+';\nconst catalog='+await fs.readFile('catalog.json','utf8')+';\n'+await fs.readFile('worker.mjs','utf8'));
