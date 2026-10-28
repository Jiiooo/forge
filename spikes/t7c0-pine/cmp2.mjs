import fs from 'node:fs'; import {PineTS} from 'pinets'; import {loadCsv} from './lib.mjs';
const src=fs.readFileSync('scripts/a_ta_compare.pine','utf8');
for(const f of ['XAUUSD_H1_default.csv.gz','EURUSD_H1_default.csv.gz']){
const d=loadCsv(f); const r=await new PineTS(d.bars).run(src);
const sar=r.plots.sar.data.map(p=>p.value), g=d.col('SAR_0.02_0.20_SAR');
let line='';let tol=d.bars[1500].close*1e-6;
let bad=0,first=-1,lastbad=-1;for(let i=1;i<2000;i++){ if(Math.abs(sar[i]-g[i])>tol){bad++;if(first<0)first=i;lastbad=i;}}
console.log(f,'SAR mismatches',bad,'first',first,'last',lastbad);
// samples around mismatch
for(let i=lastbad-2;i<=lastbad+1;i++) console.log(i,sar[i],g[i],d.bars[i].high,d.bars[i].low);
// ADX hypothesis: EMA alpha=2/(n+1)
const n=14,a=2/(n+1);const B=d.bars;let pdm=[],mdm=[],tr=[];
for(let i=0;i<B.length;i++){ if(i==0){pdm.push(0);mdm.push(0);tr.push(B[i].high-B[i].low);continue}
 const up=B[i].high-B[i-1].high, dn=B[i-1].low-B[i].low; pdm.push(up>dn&&up>0?up:0); mdm.push(dn>up&&dn>0?dn:0);
 tr.push(Math.max(B[i].high-B[i].low,Math.abs(B[i].high-B[i-1].close),Math.abs(B[i].low-B[i-1].close)));}
const ema=x=>{const o=[x[0]];for(let i=1;i<x.length;i++)o.push(a*x[i]+(1-a)*o[i-1]);return o};
const P=ema(pdm),M=ema(mdm),T=ema(tr);const dip=P.map((v,i)=>100*v/T[i]),dim=M.map((v,i)=>100*v/T[i]);
const dx=dip.map((v,i)=>100*Math.abs(v-dim[i])/(v+dim[i]));const adx=ema(dx);
const gp=d.col('ADX_14_PLUSDI'),ga=d.col('ADX_14_MAIN');
let m1=0,m2=0;for(let i=1000;i<2000;i++){m1=Math.max(m1,Math.abs(dip[i]-gp[i]));m2=Math.max(m2,Math.abs(adx[i]-ga[i]));}
console.log('EMA-hypothesis DI+ max',m1.toExponential(2),'ADX max',m2.toExponential(2));
}
