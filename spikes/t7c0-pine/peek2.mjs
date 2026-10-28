import fs from 'node:fs'; import {PineTS} from 'pinets'; import {loadCsv} from './lib.mjs';
const d=loadCsv('XAUUSD_H1_default.csv.gz');
const src=fs.readFileSync('scripts/s01_inputs_ma.pine','utf8');
const p=new PineTS(d.bars);
const a=await p.run(src);
const fn=p.transpiledCode; console.log(typeof fn, String(fn).slice(0,1500));
const last=r=>r.plots.MA.data.at(-1).value;
for(const inp of [{len:5},{len:5,useEma:false},{in_0:5},{Length:5}]){
 const b=await new PineTS(d.bars).runPretranspiled(fn,inp); console.log(JSON.stringify(inp),last(b));}
