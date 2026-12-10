// Developer-only static menu synchronization. No browser or Apps Script dependency.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
function sync(index,prof,config){
 const rowRx=/const formRows=(\[[\s\S]*?\]);/;
 const linksRx=/  const links=(\{[\s\S]*?\n  \});/;
 const dutiesRx=/  const duties=(\{[^\n]*\});/;
 const get=(s,r)=>{const m=s.match(r);if(!m)throw Error("Expected menu section is missing");return m[1]};
 const parseLinks=s=>JSON.parse(s.replace(/'([^'\n]*)'/g,(_,v)=>JSON.stringify(v)).replace(/([{,]\s*)(url|label):/g,'$1"$2":'));
 const currentRows=JSON.parse(get(index,rowRx)),currentLinks=parseLinks(get(index,linksRx)),currentDuties=JSON.parse(get(index,dutiesRx));
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const validUrl=s=>typeof s==="string"&&(/^(https:\/\/|\.\/)/.test(s))&&!/[\s<>"']/.test(s);
 const checkAction=a=>{if(!a||!validUrl(a.url)||typeof a.label!=="string"||!a.label.trim()||/[<>]/.test(a.label))throw Error("Invalid action");};
 if(config.version!==1||!Array.isArray(config.forms)||!Array.isArray(config.professor))throw Error("Invalid catalog");
 const by=new Map(config.forms.map(x=>[x.number,x]));
 if(by.size!==config.forms.length||config.forms.length!==currentRows.length||currentRows.some(x=>!by.has(x.number)))throw Error("Form additions/deletions require layout review");
 for(const r of config.forms){if(typeof r.name!=="string"||!r.name.trim()||/[<>]/.test(r.name))throw Error("Invalid form name");for(const v of Object.values(r.roles||{})){if(v.links)v.links.forEach(checkAction);else if(v.url)checkAction(v)}}
 for(const [n,v] of Object.entries(config.adminLinks)){if(!by.has(n))throw Error("Unknown admin form: "+n);(Array.isArray(v)?v:[v]).forEach(checkAction)}
 for(const [n,v] of Object.entries(config.adminDuties)){if(!by.has(n)||typeof v!=="string")throw Error("Invalid admin duty: "+n)}
 const escape=s=>s.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
 const safeJson=x=>JSON.stringify(x).replace(/</g,"\\u003c");
 let next=index;
 if(!equal(currentRows,config.forms))next=next.replace(rowRx,()=>`const formRows=${safeJson(config.forms)};`);
 if(!equal(currentLinks,config.adminLinks))next=next.replace(linksRx,()=>`  const links=${JSON.stringify(config.adminLinks,null,2).replace(/</g,"\\u003c").replace(/\n/g,"\n  ")};`);
 if(!equal(currentDuties,config.adminDuties))next=next.replace(dutiesRx,()=>`  const duties=${safeJson(config.adminDuties)};`);
 const blockRx=/<div class="prof-flow-form" data-number="([^"]+)"[\s\S]*?<div class="prof-flow-actions">([\s\S]*?)<\/div><\/div>/g;
 const actionRx=/<a class="open" href="([^"]+)"([^>]*)>([^<]*)<\/a>/g;
 const counts={};let matched=0;
 const pp=prof.replace(blockRx,(block,n,actions)=>{
   const occ=counts[n]=(counts[n]||0)+1;
   const arr=config.professor.filter(x=>x.number===n&&x.occurrence===occ);
   if(arr.length!==1)throw Error("Missing/duplicate professor workflow: "+n+" #"+occ);
   matched++;
   const target=arr[0].actions;target.forEach(checkAction);
   let pos=0;
   const updated=actions.replace(actionRx,(all,url,attrs,label)=>{
      if(pos>=target.length)throw Error("Removing action requires layout review");
      const a=target[pos++];return url===escape(a.url)&&label===escape(a.label)?all:`<a class="open" href="${escape(a.url)}"${attrs}>${escape(a.label)}</a>`;
   });
   if(pos!==target.length)throw Error("Adding action requires layout review");
   const old=currentRows.find(r=>r.number===n),newRow=by.get(n);
   let result=block.replace(actions,()=>updated);
   if(old&&newRow&&old.name!==newRow.name){
     const oldName=escape(old.name),newName=escape(newRow.name);
     const exact=`<span>${oldName}</span>`;
     if(result.includes(exact))result=result.replace(exact,()=>`<span>${newName}</span>`);
   }
   return result;
 });
 if(matched!==config.professor.length)throw Error("Professor workflow count changed");
 return {index:next,professor:pp};
}
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const paths={index:path.join(root,'index.html'),professor:path.join(root,'professor.html')};
const config=JSON.parse(fs.readFileSync(path.join(root,'config','form-menu.json'),'utf8'));
const before={index:fs.readFileSync(paths.index,'utf8'),professor:fs.readFileSync(paths.professor,'utf8')};
const after=sync(before.index,before.professor,config);
const changed=Object.keys(paths).filter(k=>before[k]!==after[k]);
if(process.argv.includes('--write')){for(const k of changed)fs.writeFileSync(paths[k],after[k],'utf8');console.log('Updated: '+(changed.join(', ')||'none'));}else{console.log(changed.length?'Menu differences: '+changed.join(', '):'PASS: menu matches catalog');process.exitCode=changed.length?1:0;}
