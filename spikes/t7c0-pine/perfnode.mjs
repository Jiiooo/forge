import fs from 'node:fs'; import {PineTS} from 'pinets'; import {loadCsv} from './lib.mjs';
const D=JSON.parse(fs.readFileSync('out/data.json','utf8'));
for(const [k,f] of Object.entries({light:'s01_inputs_ma',medium:'s04_bb_atr',heavy:'p_heavy',all_ta:'a_ta_compare'}))for(const [n,b] of [['1000',D.b1000],['5000',D.b5000]]){
 const src=fs.readFileSync(`scripts/${f}.pine`,'utf8');const t=[];for(let i=0;i<9;i++){const a=performance.now();await new PineTS(b).run(src);t.push(performance.now()-a)}
 t.shift();t.sort((a,b)=>a-b);console.log(k,n,'median',t[3].toFixed(1),'max',t.at(-1).toFixed(1));}
