import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path';
export const GOLD='../../frontend/src/indicators/mt5/__golden__';
export function loadCsv(name){
  const t=zlib.gunzipSync(fs.readFileSync(path.join(GOLD,name))).toString().trim().split('\n');
  const h=t[0].split(',');
  const rows=t.slice(1).map(l=>l.split(','));
  const col=n=>rows.map(r=>{const v=r[h.indexOf(n)];return v===''||v===undefined?NaN:Number(v)});
  const bars=rows.map(r=>({openTime:Number(r[0])*1000,open:+r[1],high:+r[2],low:+r[3],close:+r[4],volume:+r[5]}));
  return {h,rows,col,bars};
}
