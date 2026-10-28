import {loadCsv} from './lib.mjs';
const d=loadCsv('XAUUSD_H1_default.csv.gz');const B=d.bars;const gp=d.col('ADX_14_PLUSDI'),ga=d.col('ADX_14_MAIN');
const n=14,a=2/(n+1);
const ema=x=>{const o=[x[0]];for(let i=1;i<x.length;i++)o.push(a*x[i]+(1-a)*o[i-1]);return o};
const pr=[0],mr=[0];
for(let i=1;i<B.length;i++){const up=B[i].high-B[i-1].high,dn=B[i-1].low-B[i].low;const pd=up>dn&&up>0?up:0,md=dn>up&&dn>0?dn:0;
 const tr=Math.max(B[i].high-B[i].low,Math.abs(B[i].high-B[i-1].close),Math.abs(B[i].low-B[i-1].close));pr.push(100*pd/tr);mr.push(100*md/tr);}
const P=ema(pr),M=ema(mr);const dx=P.map((v,i)=>v+M[i]?100*Math.abs(v-M[i])/(v+M[i]):0);const A=ema(dx);
let m1=0,m2=0;for(let i=1000;i<2000;i++){m1=Math.max(m1,Math.abs(P[i]-gp[i]));m2=Math.max(m2,Math.abs(A[i]-ga[i]));}
console.log('per-bar-ratio EMA: DI+ max',m1.toExponential(2),'ADX max',m2.toExponential(2));
