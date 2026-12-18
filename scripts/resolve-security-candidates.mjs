import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const p=JSON.parse(fs.readFileSync('package.json','utf8'));
const versions=(name,range)=>{
 const v=JSON.parse(execFileSync('npm',['view',name+'@'+range,'version','--json'],{encoding:'utf8',maxBuffer:8*1024*1024}));
 return (Array.isArray(v)?v:[v]).filter(x=>/^\d+\.\d+\.\d+$/.test(x));
};
const cmp=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2]};
function group(names,range){
 const sets=names.map(name=>versions(name,range));
 const common=sets[0].filter(v=>sets.every(s=>s.includes(v))).sort(cmp);
 const chosen=common.at(-1);
 if(!chosen) throw Error('No common stable version: '+names.join(','));
 for(const name of names){
  const section=name in p.dependencies?'dependencies':'devDependencies';
  if(cmp(chosen,p[section][name])<0)throw Error('Unexpected downgrade '+name);
  p[section][name]=chosen;
 }
}
group(['@aws-sdk/client-s3','@aws-sdk/s3-request-presigner'],'3');
group(['@nestjs/common','@nestjs/core','@nestjs/platform-express','@nestjs/platform-socket.io','@nestjs/websockets','@nestjs/testing'],'11');
group(['@nestjs/swagger'],'11');
group(['@nestjs/cli'],'11');
group(['@prisma/client','prisma'],'6');
group(['sharp'],'0.35');
fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n');
console.log('SEC_MANIFEST|'+JSON.stringify(p));
