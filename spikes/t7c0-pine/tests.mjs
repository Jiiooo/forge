// Perbandingan (b): skrip bahasa vs hitungan JS independen pada data emas XAUUSD H1 (2000 bar).
import fs from 'node:fs'; import {PineTS} from 'pinets'; import {loadCsv} from './lib.mjs';
const d=loadCsv('XAUUSD_H1_default.csv.gz'); const B=d.bars, N=B.length;
const C=B.map(b=>b.close),O=B.map(b=>b.open),H=B.map(b=>b.high),L=B.map(b=>b.low),V=B.map(b=>b.volume);
const nan=()=>Array(N).fill(NaN);
const roll=(x,n,f)=>x.map((_,i)=>{if(i<n-1)return NaN;const w=x.slice(i-n+1,i+1);return w.some(Number.isNaN)?NaN:f(w)});
const sma=(x,n)=>roll(x,n,w=>w.reduce((a,b)=>a+b,0)/n);
const wma=(x,n)=>roll(x,n,w=>w.reduce((a,v,j)=>a+v*(j+1),0)/(n*(n+1)/2));
const first=x=>x.findIndex(v=>!Number.isNaN(v));
const ema=(x,n)=>{const o=nan(),k=2/(n+1);let s=first(x);if(s<0||s+n>N)return o;let a=0;for(let i=s;i<s+n;i++)a+=x[i];o[s+n-1]=a/n;for(let i=s+n;i<N;i++)o[i]=k*x[i]+(1-k)*o[i-1];return o};
const rma=(x,n)=>{const o=nan();let s=first(x);let a=0;for(let i=s;i<s+n;i++)a+=x[i];o[s+n-1]=a/n;for(let i=s+n;i<N;i++)o[i]=(o[i-1]*(n-1)+x[i])/n;return o};
const hi=(x,n)=>roll(x,n,w=>Math.max(...w)), lo=(x,n)=>roll(x,n,w=>Math.min(...w));
const sh=(x,k)=>x.map((_,i)=>i-k>=0?x[i-k]:NaN);
const tr=B.map((b,i)=>i?Math.max(b.high-b.low,Math.abs(b.high-C[i-1]),Math.abs(b.low-C[i-1])):b.high-b.low);
const nz=v=>Number.isNaN(v)?0:v;
const xover=(a,b)=>a.map((v,i)=>i&&v>b[i]&&sh(a,1)[i]<=sh(b,1)[i]);
const xunder=(a,b)=>a.map((v,i)=>i&&v<b[i]&&sh(a,1)[i]>=sh(b,1)[i]);
const R={}; // ref per script: {plotName: array}
const hl2=B.map(b=>(b.high+b.low)/2), ohlc4=B.map(b=>(b.open+b.high+b.low+b.close)/4), hlc3=B.map(b=>(b.high+b.low+b.close)/3);
R.s01={MA:ema(hl2,14)}; // default: kind "close" -> base=src(close) ; override dilakukan di bawah
R.s01={MA:ema(C,14),MAx:ema(C,14).map(v=>v*1.5),WMA:wma(C,14)};
{const m=ema(C,12).map((v,i)=>v-ema(C,26)[i]);R.s02={MACD:m,Signal:ema(m,9),Hist:m.map((v,i)=>v-ema(m,9)[i])};}
{const k=sma(C.map((c,i)=>{const l=lo(L,5)[i],h=hi(H,5)[i];return (c-l)/(h-l)*100}),3);R.s03={K:k,D:sma(k,3)};}
{const m=sma(C,20),sd=roll(C,20,w=>{const mu=w.reduce((a,b)=>a+b)/20;return Math.sqrt(w.reduce((a,b)=>a+(b-mu)**2,0)/20)});
 R.s04={mid:m,up:m.map((v,i)=>v+2*sd[i]),lo:m.map((v,i)=>v-2*sd[i]),ATR:rma(tr,14),SD:sd};}
{let acc=0;const A=[],Cn=[],F=[],Wv=[],Sw=[];for(let i=0;i<N;i++){acc+=C[i]>O[i]?1:-1;A.push(acc);Cn.push(i+1);
 let s=0;for(let k=0;k<5;k++)s+=nz(i-k>=0?C[i-k]:NaN);F.push(s/5);Wv.push(6);
 Sw.push(C[i]>O[i]&&i>0&&C[i]>C[i-1]?2:C[i]>O[i]?1:C[i]<O[i]?-1:0)}
 R.s05={acc:A,cnt:Cn,avg5:F,w:Wv,sw:Sw,lag:sh(C,3),isna:C.map((_,i)=>i<3?1:0)};}
{const s20=sma(C,20),ph=nan(),vwArr=nan();
 const piv=(x,cmp)=>x.map((_,i)=>{if(i<10)return NaN;const c=x[i-5];for(let k=i-10;k<=i;k++)if(k!==i-5&&!cmp(c,x[k]))return NaN;return c});
 const PH=piv(H,(c,v)=>c>=v);
 let last=NaN;const vw=PH.map((p,i)=>{if(!Number.isNaN(p))last=H[i-5];return last});
 const xo=xover(C,s20);let bsn=NaN;const bs=xo.map(v=>{if(v)bsn=0;else if(!Number.isNaN(bsn))bsn++;return bsn});
 R.s06={HH:hi(H,20),LL:lo(L,20),vw,bs};R.s06.PH=PH.map(v=>!Number.isNaN(v));}
{let o=0;const ob=C.map((c,i)=>{if(i)o+=Math.sign(c-C[i-1])*V[i];return o});let cu=0;
 R.s07={OBV:ob,CUM:V.map(v=>cu+=v),up:C.map((c,i)=>i&&c>C[i-1]?1:0)};}
{const atr=rma(tr,10);let fub=nan(),flb=nan(),dir=nan(),st=nan();const fac=3;
 for(let i=0;i<N;i++){if(Number.isNaN(atr[i]))continue;const mid=(H[i]+L[i])/2;let ub=mid+fac*atr[i],lb=mid-fac*atr[i];
  if(i>0&&!Number.isNaN(flb[i-1])){lb=(lb>flb[i-1]||C[i-1]<flb[i-1])?lb:flb[i-1];ub=(ub<fub[i-1]||C[i-1]>fub[i-1])?ub:fub[i-1];}
  flb[i]=lb;fub[i]=ub;
  if(Number.isNaN(dir[i-1]??NaN))dir[i]=1; else if(st[i-1]===fub[i-1])dir[i]=C[i]>ub?-1:1; else dir[i]=C[i]<lb?1:-1;
  st[i]=dir[i]===-1?lb:ub;}
 R.s08={ST:st};}
{R.s09={lr:roll(C,20,w=>{const n=20,sx=n*(n-1)/2,sxx=(n-1)*n*(2*n-1)/6;const sy=w.reduce((a,b)=>a+b),sxy=w.reduce((a,v,j)=>a+v*j,0);const b=(n*sxy-sx*sy)/(n*sxx-sx*sx),a=(sy-b*sx)/n;return a+b*(n-1)}),
 abs:C.map((c,i)=>Math.abs(c-O[i])),mm:C.map((c,i)=>Math.abs(c-O[i])),sq:C.map((c,i)=>Math.abs(c-O[i])),rnd:C.map(c=>Math.round(c*10)/10),
 lr1:C.map((c,i)=>i?Math.log(c)-Math.log(C[i-1]):NaN),rma:rma(C,14),ch2:C.map((c,i)=>i>=2?c-C[i-2]:NaN),roc:C.map((c,i)=>i>=5?100*(c-C[i-5])/C[i-5]:NaN),tr};}
{const f=ema(C,9),s=ema(C,21);R.s10={fast:f,slow:s,hi:hi(C,10),buy:xover(f,s),sell:xunder(f,s)};}
{const n=16,w1=wma(C,8),w2=wma(C,16);const x=C.map((_,i)=>2*w1[i]-w2[i]);R.s11={HMA:wma(x,4),body:C.map((c,i)=>Math.abs(c-O[i])),t:C.map((c,i)=>c>O[i]?1:c<O[i]?-1:0)};}
{const h=hi(H,10),l=lo(L,10),pos=C.map((c,i)=>(h[i]-l[i])===0?50:(c-l[i])/(h[i]-l[i])*100);R.s12={pos,sm:ema(pos,3)};}
let pass=0,total=0;const rep=[];
for(const f of fs.readdirSync('scripts').filter(f=>/^s\d+/.test(f))){
  const key=f.slice(0,3);const r=await new PineTS(B).run(fs.readFileSync('scripts/'+f,'utf8'));
  let maxrel=0,bad=[],cmpN=0;
  for(const [name,ref] of Object.entries(R[key])){
    const got=r.plots[name]?.data.map(p=>p.value);if(!got){bad.push(name+':HILANG');continue}
    let mx=0,mism=0;
    for(let i=0;i<N;i++){let g=got[i];const e=ref[i];
      const gnan=g==null||Number.isNaN(g),enan=Number.isNaN(e);
      if(typeof e==='boolean'){if(!!g!==e)mism++;continue}
      if(gnan&&enan)continue; if(gnan!==enan){mism++;continue}
      const rel=Math.abs(g-e)/Math.max(1,Math.abs(e));mx=Math.max(mx,rel);cmpN++;}
    maxrel=Math.max(maxrel,mx);if(mism||mx>1e-8)bad.push(`${name}:max=${mx.toExponential(1)} nanBeda=${mism}`);
  }
  const ok=bad.length===0;total++;pass+=ok;rep.push(`${ok?'LULUS':'BEDA '} ${f.padEnd(22)} maxRel=${maxrel.toExponential(1)} ${bad.join('; ')}`);
}
rep.forEach(l=>console.log(l));console.log(`\n${pass}/${total} skrip cocok dengan referensi JS`);
