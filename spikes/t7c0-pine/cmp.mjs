import fs from 'node:fs'; import {PineTS} from 'pinets'; import {loadCsv} from './lib.mjs';
const out=[];
const sets=['XAUUSD_H1_default.csv.gz','EURUSD_H1_default.csv.gz'];
const map=[ // plot, golden column, note
['sma','MA_SMA_14_CLOSE_MA'],['ema','MA_EMA_14_CLOSE_MA'],['wma','MA_LWMA_14_CLOSE_MA'],['rsi','RSI_14_CLOSE_RSI'],
['atr_rma','ATR_14_ATR'],['atr_sma','ATR_14_ATR'],['macd','MACD_12_26_9_CLOSE_MAIN'],['sig_ema','MACD_12_26_9_CLOSE_SIGNAL'],['sig_sma','MACD_12_26_9_CLOSE_SIGNAL'],
['k_ratio_sma','STOCH_5_3_3_SMA_LH_MAIN'],['k_mt5','STOCH_5_3_3_SMA_LH_MAIN'],['d_mt5','STOCH_5_3_3_SMA_LH_SIGNAL'],
['bb_mid','BANDS_20_2.0_CLOSE_BASE'],['bb_up','BANDS_20_2.0_CLOSE_UPPER'],['bb_lo','BANDS_20_2.0_CLOSE_LOWER'],
['cci','CCI_14_TYPICAL_CCI'],['mfi','MFI_14_TICK_MFI'],['stdev','STDDEV_20_SMA_CLOSE_STDDEV'],['sar','SAR_0.02_0.20_SAR'],
['adx','ADX_14_MAIN'],['dip','ADX_14_PLUSDI'],['dim','ADX_14_MINUSDI']];
const src=fs.readFileSync('scripts/a_ta_compare.pine','utf8');
for(const f of sets){
  const d=loadCsv(f); const r=await new PineTS(d.bars).run(src);
  console.log('##',f);
  for(const [pl,gc] of map){
    const a=r.plots[pl].data.map(p=>p.value), g=d.col(gc);
    let mx=0,mr=0,n=0,rng=0; const gs=g.slice(1000).filter(Number.isFinite); rng=Math.max(...gs)-Math.min(...gs);
    for(let i=1000;i<2000;i++){ if(!Number.isFinite(g[i])||a[i]==null||Number.isNaN(a[i]))continue; const e=Math.abs(a[i]-g[i]); mx=Math.max(mx,e); n++; }
    // also last 200 bars
    let m2=0; for(let i=1800;i<2000;i++){ if(!Number.isFinite(g[i])||a[i]==null)continue; m2=Math.max(m2,Math.abs(a[i]-g[i])); }
    console.log(pl.padEnd(12),gc.padEnd(32),'n='+n,'max|d|='+mx.toExponential(2),'rel/range='+(mx/rng).toExponential(2),'last200='+m2.toExponential(2));
  }
}
