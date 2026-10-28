import {PineTS} from 'pinets'; import {loadCsv} from './lib.mjs';
const d=loadCsv('XAUUSD_H1_default.csv.gz');
const p=new PineTS(d.bars);
const r=await p.run(`//@version=5
indicator("t")
plot(ta.sma(close,14),"sma")
plot(close>open?1:0,"c",style=plot.style_histogram)
plotshape(ta.crossover(close,ta.sma(close,14)),"sh",shape.triangleup)
hline(50)`);
console.log(Object.keys(r), Object.keys(r.plots));
for(const k in r.plots){const x=r.plots[k];console.log(k,JSON.stringify({...x,data:x.data.slice(12,15)}), x.data.length)}
for(const k of ['c','sh','#2']){const x=r.plots[k];console.log(k,JSON.stringify({...x,data:x.data.slice(14,16)}))}
console.log(r.warnings, r.indicator&&JSON.stringify(r.indicator).slice(0,300));
