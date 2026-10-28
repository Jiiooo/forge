import fs from 'node:fs'; import {PineTS} from 'pinets'; import {loadCsv} from './lib.mjs';
const d=loadCsv('XAUUSD_H1_default.csv.gz');
for(const f of fs.readdirSync('scripts').filter(f=>f.endsWith('.pine'))){
  const src=fs.readFileSync('scripts/'+f,'utf8');
  try{
    const t=performance.now();
    const r=await new PineTS(d.bars).run(src);
    const ms=(performance.now()-t).toFixed(0);
    const out=Object.entries(r.plots).filter(([k])=>!k.startsWith('__')).map(([k,x])=>{
      const v=x.data.map(p=>p.value); const nn=v.filter(a=>a!==null&&a!==undefined&&!Number.isNaN(a)).length;
      return `${k}[${x.options?.style??'line'}] nn=${nn} last=${JSON.stringify(v[v.length-1])}`});
    console.log('OK ',f,ms+'ms','warn='+JSON.stringify(r.warnings));out.forEach(o=>console.log('    ',o));
    const dr=['__labels__','__lines__','__boxes__'].map(k=>k+':'+(r.plots[k]?.data?.length??0)).join(' ');console.log('    ',dr);
  }catch(e){console.log('ERR',f,String(e.message||e).slice(0,300))}
}
