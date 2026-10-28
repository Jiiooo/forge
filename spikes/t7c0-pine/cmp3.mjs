import fs from 'node:fs'; import {PineTS} from 'pinets'; import {loadCsv} from './lib.mjs';
const src=fs.readFileSync('scripts/a_ta_compare.pine','utf8');
const d=loadCsv('XAUUSD_H1_default.csv.gz'); const r=await new PineTS(d.bars).run(src);
const sar=r.plots.sar.data.map(p=>p.value), g=d.col('SAR_0.02_0.20_SAR');const B=d.bars;
let seg=[],s=-1;for(let i=1000;i<2000;i++){const bad=Math.abs(sar[i]-g[i])>4e-3; if(bad&&s<0)s=i; if(!bad&&s>=0){seg.push([s,i-1]);s=-1}}
console.log(seg.length,'segments',JSON.stringify(seg.slice(0,8)));
const [a,b]=seg[0];for(let i=a-2;i<=Math.min(b,a+4);i++)console.log(i,'pine',sar[i].toFixed(3),'mt5',g[i].toFixed(3),'H',B[i].high,'L',B[i].low);
