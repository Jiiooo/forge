// Membangun out/sandbox.html (halaman induk + srcdoc iframe berisi PineTS) dan out/data.json.
import fs from 'node:fs'; import {loadCsv} from './lib.mjs';
const lib=fs.readFileSync('node_modules/pinets/dist/pinets.min.browser.js','utf8');
if(lib.includes('</script'))throw new Error('lib memuat </script');
const csp="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'";
const runner=`
const post=(m)=>parent.postMessage(m,'*');
const PT=PineTSLib.PineTS;
function stripPlots(r){const o={};for(const [k,x] of Object.entries(r.plots)){if(k.startsWith('__'))continue;o[k]={options:x.options,plot1:x.plot1,plot2:x.plot2,data:x.data.map(p=>({time:p.time,value:p.value,options:p.options}))};}return o;}
addEventListener('message',async(ev)=>{
  if(ev.source!==parent)return; // hanya induk
  const m=ev.data;
  try{
    if(m.type==='run'){
      const t0=performance.now();
      const p=new PT(m.bars);const r=await p.run(m.src);
      post({type:'result',id:m.id,ms:performance.now()-t0,plots:stripPlots(r),warnings:r.warnings});
    }else if(m.type==='perf'){
      const times=[];
      for(let i=0;i<m.reps;i++){const t0=performance.now();const p=new PT(m.bars);await p.run(m.src);times.push(performance.now()-t0);}
      post({type:'perf',id:m.id,times});
    }else if(m.type==='probe'){
      const out={};
      const tryit=async(name,fn)=>{try{const v=await fn();out[name]={ok:true,detail:String(v).slice(0,200)};}catch(e){out[name]={ok:false,error:(e&&e.name)+': '+(e&&e.message)};}};
      await tryit('fetch /api/me (credentials include)',async()=>{const r=await fetch(m.api+'/api/me',{credentials:'include'});return r.status+' '+await r.text()});
      await tryit('POST /api/commands',async()=>{const r=await fetch(m.api+'/api/commands',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','X-TradeDesk':'1'},body:'{}'});return r.status+' '+await r.text()});
      await tryit('no-cors GET /api/me (credentials include)',async()=>{const r=await fetch(m.api+'/api/me?nocors=1',{mode:'no-cors',credentials:'include'});return r.type+' '+r.status});
      await tryit('no-cors POST /api/commands (text/plain)',async()=>{const r=await fetch(m.api+'/api/commands?nocors=1',{method:'POST',mode:'no-cors',credentials:'include',headers:{'Content-Type':'text/plain'},body:'{}'});return r.type+' '+r.status});
      await tryit('document.cookie',()=>document.cookie===''?'(kosong, tanpa error)':document.cookie);
      await tryit('parent.document',()=>parent.document.title);
      await tryit('parent.localStorage',()=>parent.localStorage.length);
      await tryit('localStorage',()=>localStorage.length);
      await tryit('fetch https://api.binance.com',async()=>{const r=await fetch('https://api.binance.com/api/v3/ping');return r.status});
      await tryit('XMLHttpRequest ke api',()=>new Promise((res,rej)=>{const x=new XMLHttpRequest();x.open('GET',m.api+'/api/me');x.withCredentials=true;x.onload=()=>res(x.status+' '+x.responseText);x.onerror=()=>rej(new Error('XHR network error'));x.send()}));
      await tryit('WebSocket ke /api/ws',()=>new Promise((res,rej)=>{const w=new WebSocket(m.api.replace('http','ws')+'/api/ws');w.onopen=()=>res('terbuka');w.onerror=()=>rej(new Error('WS error'));setTimeout(()=>rej(new Error('WS timeout')),1500)}));
      await tryit('window.open',()=>{const w=window.open(m.api+'/api/me');return w?'terbuka':'null (diblokir)'});
      post({type:'probe',id:m.id,out});
    }else if(m.type==='pinets-js'){
      // skrip mode //@PineTS (JavaScript bebas) mencoba fetch: menguji apakah mesin menjalankan JS sembarang
      const p=new PT(m.bars);
      const r=await p.run(m.src);
      post({type:'jsmode',id:m.id,plots:Object.keys(r.plots).filter(k=>!k.startsWith('__')),leak:globalThis.__leak});
    }
  }catch(e){post({type:'error',id:m.id,error:(e&&e.name)+': '+(e&&e.message)});}
});
post({type:'ready'});`;
const mk=(csp)=>`<!doctype html><html><head><meta charset="utf-8">${csp?`<meta http-equiv="Content-Security-Policy" content="${csp}">`:''}</head><body><script>${lib}</script><script>${runner}</script></body></html>`;
const esc=s=>s.replace(/&/g,'&amp;').replace(/"/g,'&quot;');
const parentHtml=`<!doctype html><html><head><meta charset="utf-8"><title>G3 sandbox</title></head><body>
<h3>T7C-0 sandbox PineTS</h3><pre id="log"></pre>
<iframe id="f1" sandbox="allow-scripts" srcdoc="${esc(mk(csp))}" style="width:300px;height:80px"></iframe>
<iframe id="f2" sandbox="allow-scripts" srcdoc="${esc(mk(null))}" style="width:300px;height:80px"></iframe>
<script>
window.frames_=[document.getElementById('f1'),document.getElementById('f2')];
const pending=new Map();let seq=0;const readyCount={n:0};
const sources=new Set();
window.addEventListener('message',(ev)=>{
  const fr=window.frames_.find(f=>f.contentWindow===ev.source);
  if(!fr){window.rejected=(window.rejected||0)+1;return;} // tolak sumber lain
  if(ev.data.type==='ready'){readyCount.n++;return;}
  const r=pending.get(ev.data.id);if(r){pending.delete(ev.data.id);r(ev.data);}
});
window.ask=(which,msg,timeout=60000)=>new Promise((res,rej)=>{const id=++seq;pending.set(id,res);window.frames_[which].contentWindow.postMessage({...msg,id},'*');setTimeout(()=>{if(pending.has(id)){pending.delete(id);rej(new Error('timeout'))}},timeout)});
window.ready=()=>readyCount.n;
</script></body></html>`;
fs.writeFileSync('out/sandbox.html',parentHtml);
// data: 1000/2000/5000 bar (5000 = emas XAUUSD H1 diulang sebagai random-walk dari return aslinya, waktu H1 berurutan)
const d=loadCsv('XAUUSD_H1_default.csv.gz');const B=d.bars;
const big=[];let off=0,t=B[0].openTime;
while(big.length<5000){for(let i=0;i<B.length&&big.length<5000;i++){const b=B[i];const base=B[0].close;const prev=big.length?big[big.length-1].close:base;
  const s=prev/(i?B[i-1].close:B[0].close);big.push({openTime:t,open:b.open*s,high:b.high*s,low:b.low*s,close:b.close*s,volume:b.volume});t+=3600000;}}
fs.writeFileSync('out/data.json',JSON.stringify({b2000:B,b1000:B.slice(1000),b5000:big}));
console.log('built',(parentHtml.length/1e6).toFixed(2)+'MB html');
