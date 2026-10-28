//+------------------------------------------------------------------+
//| TDExportIndicators.mq5                                           |
//| TradeDesk T7B-0 (gerbang G2): ekspor OHLCV + semua buffer 38     |
//| indikator bawaan MT5 ke CSV acuan. BACA-SAJA: tidak ada fungsi   |
//| trading, tidak mengubah chart/setelan.                           |
//| Hasil: MQL5\Files\tdexport\<SIMBOL>_<TF>_<default|alt>.csv       |
//|        MQL5\Files\tdexport\manifest.json                         |
//+------------------------------------------------------------------+
#property script_show_inputs
#property strict

input string InpSymbols  = "EURUSD,XAUUSD";        // simbol (pisah koma)
input string InpAltPairs = "EURUSD:H1,XAUUSD:M15"; // pasangan simbol:TF yang juga diekspor set alternatif
input int    InpBars     = 2000;                   // jumlah bar tertutup
input int    InpWaitSec  = 60;                     // batas tunggu perhitungan tiap indikator
input bool   GatorOnly   = false;                  // true: hanya ekspor 7 set Gator+Alligator (EURUSD H1) -> GATOR_EURUSD_H1.csv

#define NIND 41
const string DIR = "tdexport";

// kolom satu file (array paralel; data rata: c_data[col*InpBars+i])
string c_name[], c_ind[], c_buf[], c_prm[];
int    c_idx[], c_shift[];
double c_data[];
int    ncol = 0;

string manifest_files = "";

string APn(int p)
  {
   switch(p)
     {
      case PRICE_CLOSE:    return "CLOSE";
      case PRICE_OPEN:     return "OPEN";
      case PRICE_HIGH:     return "HIGH";
      case PRICE_LOW:      return "LOW";
      case PRICE_MEDIAN:   return "MEDIAN";
      case PRICE_TYPICAL:  return "TYPICAL";
      case PRICE_WEIGHTED: return "WEIGHTED";
     }
   return "?";
  }
string MMn(int m)
  {
   switch(m)
     {
      case MODE_SMA:  return "SMA";
      case MODE_EMA:  return "EMA";
      case MODE_SMMA: return "SMMA";
      case MODE_LWMA: return "LWMA";
     }
   return "?";
  }
string VOn(int v) { return v==VOLUME_REAL ? "REAL" : "TICK"; }
string TFn(ENUM_TIMEFRAMES tf) { return tf==PERIOD_M15 ? "M15" : (tf==PERIOD_H1 ? "H1" : EnumToString(tf)); }
string JS(string s) { StringReplace(s,"\\","\\\\"); StringReplace(s,"\"","\\\""); return s; }

string INDNAME[NIND] =
  {"AMA","ADX","ADXW","BANDS","DEMA","ENVELOPES","FRAMA","ICHIMOKU","MA_SMA","MA_EMA","MA_SMMA","MA_LWMA",
   "SAR","STDDEV","TEMA","VIDYA","ATR","BEARS","BULLS","CHAIKIN","CCI","DEMARKER","FORCE","MACD","MOMENTUM",
   "OSMA","RSI","RVI","STOCH","TRIX","WPR","AD","MFI","OBV","VOLUMES","AC","ALLIGATOR","AO","FRACTALS","GATOR","BWMFI"};

//+------------------------------------------------------------------+
//| Buat handle indikator ke-id; isi bufs ("A|B|C"), tag, prm, shift |
//| a=false: parameter bawaan MT5; a=true: set alternatif            |
//+------------------------------------------------------------------+
int MakeHandle(const int id,const bool a,const string s,const ENUM_TIMEFRAMES tf,const bool realOK,
               string &bufs,string &tag,string &prm,int &shift)
  {
   shift=0;
   int vol = (a && realOK) ? VOLUME_REAL : VOLUME_TICK;
   switch(id)
     {
      case 0:  { int p=a?15:9, f=a?3:2, sl=a?40:30; shift=a?1:0; int ap=a?PRICE_TYPICAL:PRICE_CLOSE;
         bufs="AMA"; tag=StringFormat("%d_%d_%d_%s",p,f,sl,APn(ap));
         prm=StringFormat("ama_period=%d;fast=%d;slow=%d;shift=%d;applied=%s",p,f,sl,shift,APn(ap));
         return iAMA(s,tf,p,f,sl,shift,ap); }
      case 1:  { int p=a?10:14; bufs="MAIN|PLUSDI|MINUSDI"; tag=IntegerToString(p); prm=StringFormat("period=%d",p); return iADX(s,tf,p); }
      case 2:  { int p=a?10:14; bufs="MAIN|PLUSDI|MINUSDI"; tag=IntegerToString(p); prm=StringFormat("period=%d",p); return iADXWilder(s,tf,p); }
      case 3:  { int p=a?25:20; shift=a?3:0; double d=a?2.5:2.0; int ap=a?PRICE_TYPICAL:PRICE_CLOSE;
         bufs="BASE|UPPER|LOWER"; tag=StringFormat("%d_%.1f_%s",p,d,APn(ap));
         prm=StringFormat("period=%d;shift=%d;deviation=%.1f;applied=%s",p,shift,d,APn(ap));
         return iBands(s,tf,p,shift,d,ap); }
      case 4:  { int p=a?21:14; int ap=a?PRICE_TYPICAL:PRICE_CLOSE; bufs="DEMA"; tag=StringFormat("%d_%s",p,APn(ap));
         prm=StringFormat("period=%d;shift=0;applied=%s",p,APn(ap)); return iDEMA(s,tf,p,0,ap); }
      case 5:  { int p=a?20:14; shift=a?2:0; int m=a?MODE_EMA:MODE_SMA; int ap=a?PRICE_MEDIAN:PRICE_CLOSE; double d=a?0.25:0.1;
         bufs="UPPER|LOWER"; tag=StringFormat("%d_%s_%s_%.2f",p,MMn(m),APn(ap),d);
         prm=StringFormat("ma_period=%d;ma_shift=%d;ma_method=%s;applied=%s;deviation=%.2f",p,shift,MMn(m),APn(ap),d);
         return iEnvelopes(s,tf,p,shift,(ENUM_MA_METHOD)m,ap,d); }
      case 6:  { int p=a?20:14; shift=a?1:0; int ap=a?PRICE_TYPICAL:PRICE_CLOSE; bufs="FRAMA"; tag=StringFormat("%d_%s",p,APn(ap));
         prm=StringFormat("ma_period=%d;ma_shift=%d;applied=%s",p,shift,APn(ap)); return iFrAMA(s,tf,p,shift,ap); }
      case 7:  { int t=a?7:9, k=a?22:26, b=a?44:52; bufs="TENKAN|KIJUN|SENKOUA|SENKOUB|CHIKOU"; tag=StringFormat("%d_%d_%d",t,k,b);
         prm=StringFormat("tenkan=%d;kijun=%d;senkou_b=%d",t,k,b); return iIchimoku(s,tf,t,k,b); }
      case 8: case 9: case 10: case 11:
        { int m=id-8; int p=a?21:14; int ap=a?PRICE_TYPICAL:PRICE_CLOSE; shift=(a&&m==MODE_SMMA)?2:0;
         bufs="MA"; tag=StringFormat("%d_%s",p,APn(ap));
         prm=StringFormat("ma_period=%d;ma_shift=%d;ma_method=%s;applied=%s",p,shift,MMn(m),APn(ap));
         return iMA(s,tf,p,shift,(ENUM_MA_METHOD)m,ap); }
      case 12: { double st=a?0.04:0.02, mx=a?0.4:0.2; bufs="SAR"; tag=StringFormat("%.2f_%.2f",st,mx);
         prm=StringFormat("step=%.2f;maximum=%.2f",st,mx); return iSAR(s,tf,st,mx); }
      case 13: { int p=a?14:20; int m=a?MODE_LWMA:MODE_SMA; int ap=a?PRICE_TYPICAL:PRICE_CLOSE; bufs="STDDEV";
         tag=StringFormat("%d_%s_%s",p,MMn(m),APn(ap));
         prm=StringFormat("ma_period=%d;ma_shift=0;ma_method=%s;applied=%s",p,MMn(m),APn(ap)); return iStdDev(s,tf,p,0,(ENUM_MA_METHOD)m,ap); }
      case 14: { int p=a?21:14; int ap=a?PRICE_WEIGHTED:PRICE_CLOSE; bufs="TEMA"; tag=StringFormat("%d_%s",p,APn(ap));
         prm=StringFormat("period=%d;shift=0;applied=%s",p,APn(ap)); return iTEMA(s,tf,p,0,ap); }
      case 15: { int c=a?12:9, e=a?20:12; shift=a?1:0; int ap=a?PRICE_TYPICAL:PRICE_CLOSE; bufs="VIDYA";
         tag=StringFormat("%d_%d_%s",c,e,APn(ap));
         prm=StringFormat("cmo_period=%d;ema_period=%d;ma_shift=%d;applied=%s",c,e,shift,APn(ap)); return iVIDyA(s,tf,c,e,shift,ap); }
      case 16: { int p=a?21:14; bufs="ATR"; tag=IntegerToString(p); prm=StringFormat("period=%d",p); return iATR(s,tf,p); }
      case 17: { int p=a?21:13; bufs="BEARS"; tag=IntegerToString(p); prm=StringFormat("period=%d",p); return iBearsPower(s,tf,p); }
      case 18: { int p=a?21:13; bufs="BULLS"; tag=IntegerToString(p); prm=StringFormat("period=%d",p); return iBullsPower(s,tf,p); }
      case 19: { int f=a?5:3, sl=a?15:10; int m=a?MODE_LWMA:MODE_EMA; bufs="CHAIKIN"; tag=StringFormat("%d_%d_%s_%s",f,sl,MMn(m),VOn(vol));
         prm=StringFormat("fast=%d;slow=%d;ma_method=%s;volume=%s",f,sl,MMn(m),VOn(vol)); return iChaikin(s,tf,f,sl,(ENUM_MA_METHOD)m,(ENUM_APPLIED_VOLUME)vol); }
      case 20: { int p=a?20:14; int ap=a?PRICE_CLOSE:PRICE_TYPICAL; bufs="CCI"; tag=StringFormat("%d_%s",p,APn(ap));
         prm=StringFormat("period=%d;applied=%s",p,APn(ap)); return iCCI(s,tf,p,ap); }
      case 21: { int p=a?21:14; bufs="DEMARKER"; tag=IntegerToString(p); prm=StringFormat("period=%d",p); return iDeMarker(s,tf,p); }
      case 22: { int p=a?8:13; int m=a?MODE_EMA:MODE_SMA; bufs="FORCE"; tag=StringFormat("%d_%s_%s",p,MMn(m),VOn(vol));
         prm=StringFormat("period=%d;ma_method=%s;volume=%s",p,MMn(m),VOn(vol)); return iForce(s,tf,p,(ENUM_MA_METHOD)m,(ENUM_APPLIED_VOLUME)vol); }
      case 23: { int f=a?8:12, sl=a?17:26, sg=a?5:9; int ap=a?PRICE_TYPICAL:PRICE_CLOSE; bufs="MAIN|SIGNAL";
         tag=StringFormat("%d_%d_%d_%s",f,sl,sg,APn(ap));
         prm=StringFormat("fast=%d;slow=%d;signal=%d;applied=%s",f,sl,sg,APn(ap)); return iMACD(s,tf,f,sl,sg,ap); }
      case 24: { int p=a?21:14; int ap=a?PRICE_WEIGHTED:PRICE_CLOSE; bufs="MOMENTUM"; tag=StringFormat("%d_%s",p,APn(ap));
         prm=StringFormat("period=%d;applied=%s",p,APn(ap)); return iMomentum(s,tf,p,ap); }
      case 25: { int f=a?8:12, sl=a?17:26, sg=a?5:9; int ap=a?PRICE_TYPICAL:PRICE_CLOSE; bufs="OSMA";
         tag=StringFormat("%d_%d_%d_%s",f,sl,sg,APn(ap));
         prm=StringFormat("fast=%d;slow=%d;signal=%d;applied=%s",f,sl,sg,APn(ap)); return iOsMA(s,tf,f,sl,sg,ap); }
      case 26: { int p=a?9:14; int ap=a?PRICE_WEIGHTED:PRICE_CLOSE; bufs="RSI"; tag=StringFormat("%d_%s",p,APn(ap));
         prm=StringFormat("period=%d;applied=%s",p,APn(ap)); return iRSI(s,tf,p,ap); }
      case 27: { int p=a?14:10; bufs="MAIN|SIGNAL"; tag=IntegerToString(p); prm=StringFormat("period=%d",p); return iRVI(s,tf,p); }
      case 28: { int k=a?10:5, d=a?5:3, sw=a?4:3; int m=a?MODE_SMMA:MODE_SMA; int pf=a?STO_CLOSECLOSE:STO_LOWHIGH; bufs="MAIN|SIGNAL";
         tag=StringFormat("%d_%d_%d_%s_%s",k,d,sw,MMn(m),pf==STO_CLOSECLOSE?"CC":"LH");
         prm=StringFormat("k=%d;d=%d;slowing=%d;ma_method=%s;price_field=%s",k,d,sw,MMn(m),pf==STO_CLOSECLOSE?"CLOSECLOSE":"LOWHIGH");
         return iStochastic(s,tf,k,d,sw,(ENUM_MA_METHOD)m,(ENUM_STO_PRICE)pf); }
      case 29: { int p=a?21:14; int ap=a?PRICE_TYPICAL:PRICE_CLOSE; bufs="TRIX"; tag=StringFormat("%d_%s",p,APn(ap));
         prm=StringFormat("period=%d;applied=%s",p,APn(ap)); return iTriX(s,tf,p,ap); }
      case 30: { int p=a?21:14; bufs="WPR"; tag=IntegerToString(p); prm=StringFormat("period=%d",p); return iWPR(s,tf,p); }
      case 31: { bufs="AD"; tag=VOn(vol); prm=StringFormat("volume=%s",VOn(vol)); return iAD(s,tf,(ENUM_APPLIED_VOLUME)vol); }
      case 32: { int p=a?21:14; bufs="MFI"; tag=StringFormat("%d_%s",p,VOn(vol)); prm=StringFormat("period=%d;volume=%s",p,VOn(vol));
         return iMFI(s,tf,p,(ENUM_APPLIED_VOLUME)vol); }
      case 33: { bufs="OBV"; tag=VOn(vol); prm=StringFormat("volume=%s",VOn(vol)); return iOBV(s,tf,(ENUM_APPLIED_VOLUME)vol); }
      case 34: { bufs="VOLUMES|COLOR"; tag=VOn(vol); prm=StringFormat("volume=%s",VOn(vol)); return iVolumes(s,tf,(ENUM_APPLIED_VOLUME)vol); }
      case 35: { bufs="AC|COLOR"; tag="x"; prm=""; return iAC(s,tf); }
      case 36: case 39:
        { int jp=a?21:13, js=a?13:8, tp=a?13:8, ts=a?8:5, lp=a?8:5, ls=a?5:3; int m=a?MODE_EMA:MODE_SMMA; int ap=a?PRICE_TYPICAL:PRICE_MEDIAN;
         shift=js; // shift rahang; shift gigi/bibir ada di prm
         tag=StringFormat("%d_%d_%d_%d_%d_%d_%s_%s",jp,js,tp,ts,lp,ls,MMn(m),APn(ap));
         prm=StringFormat("jaw_period=%d;jaw_shift=%d;teeth_period=%d;teeth_shift=%d;lips_period=%d;lips_shift=%d;ma_method=%s;applied=%s",jp,js,tp,ts,lp,ls,MMn(m),APn(ap));
         if(id==36) { bufs="JAW|TEETH|LIPS"; return iAlligator(s,tf,jp,js,tp,ts,lp,ls,(ENUM_MA_METHOD)m,ap); }
         bufs="UPPER|UPPER_COLOR|LOWER|LOWER_COLOR"; return iGator(s,tf,jp,js,tp,ts,lp,ls,(ENUM_MA_METHOD)m,ap); }
      case 37: { bufs="AO|COLOR"; tag="x"; prm=""; return iAO(s,tf); }
      case 38: { bufs="UPPER|LOWER"; tag="x"; prm=""; return iFractals(s,tf); }
      case 40: { bufs="BWMFI|COLOR"; tag=VOn(vol); prm=StringFormat("volume=%s",VOn(vol)); return iBWMFI(s,tf,(ENUM_APPLIED_VOLUME)vol); }
     }
   return INVALID_HANDLE;
  }

void AddCol(const string name,const string ind,const string buf,const int idx,const string prm,const int shift,const double &src[],const int n)
  {
   ArrayResize(c_name,ncol+1); ArrayResize(c_ind,ncol+1); ArrayResize(c_buf,ncol+1);
   ArrayResize(c_prm,ncol+1);  ArrayResize(c_idx,ncol+1); ArrayResize(c_shift,ncol+1);
   ArrayResize(c_data,(ncol+1)*n);
   c_name[ncol]=name; c_ind[ncol]=ind; c_buf[ncol]=buf; c_idx[ncol]=idx; c_prm[ncol]=prm; c_shift[ncol]=shift;
   for(int i=0;i<n;i++) c_data[ncol*n+i]=src[i];
   ncol++;
  }

string Num(const double v)
  {
   if(v==EMPTY_VALUE || v>=DBL_MAX/2 || !MathIsValidNumber(v)) return "";
   return StringFormat("%.17g",v);
  }

//+------------------------------------------------------------------+
//| Ekspor satu kombinasi simbol x TF x set                          |
//+------------------------------------------------------------------+
bool ExportCombo(const string s,const ENUM_TIMEFRAMES tf,const bool alt)
  {
   const int N=InpBars;
   ncol=0;
   ArrayResize(c_name,0); ArrayResize(c_ind,0); ArrayResize(c_buf,0); ArrayResize(c_prm,0);
   ArrayResize(c_idx,0); ArrayResize(c_shift,0); ArrayResize(c_data,0);
   string fname=StringFormat("%s_%s_%s.csv",s,TFn(tf),alt?"alt":"default");

   MqlRates r[];
   ArraySetAsSeries(r,false);
   int got=CopyRates(s,tf,1,N,r); // mulai bar 1 (bar 0 sedang terbentuk tidak ikut), urut lama -> baru
   if(got!=N) { PrintFormat("TDEXPORT ERROR %s: CopyRates dapat %d dari %d bar tertutup",fname,got,N); return false; }
   bool realOK=false;
   for(int i=0;i<N;i++) if(r[i].real_volume!=0) { realOK=true; break; }

   for(int id=0;id<NIND;id++)
     {
      string bufs="",tag="",prm="";
      int shift=0;
      int h=MakeHandle(id,alt,s,tf,realOK,bufs,tag,prm,shift);
      if(h==INVALID_HANDLE) { PrintFormat("TDEXPORT ERROR %s: handle %s gagal (err %d)",fname,INDNAME[id],GetLastError()); return false; }
      uint t0=GetTickCount();
      int total=Bars(s,tf);
      while(BarsCalculated(h)<total && (GetTickCount()-t0)<(uint)(InpWaitSec*1000)) Sleep(100);
      if(BarsCalculated(h)<total)
        { PrintFormat("TDEXPORT ERROR %s: %s BarsCalculated=%d < %d",fname,INDNAME[id],BarsCalculated(h),total); IndicatorRelease(h); return false; }
      string parts[];
      int nb=StringSplit(bufs,'|',parts);
      for(int b=0;b<nb;b++)
        {
         double buf[];
         ArraySetAsSeries(buf,false);
         int c=CopyBuffer(h,b,1,N,buf);
         if(c!=N) { PrintFormat("TDEXPORT ERROR %s: %s buffer %d CopyBuffer=%d (err %d)",fname,INDNAME[id],b,c,GetLastError()); IndicatorRelease(h); return false; }
         AddCol(StringFormat("%s_%s_%s",INDNAME[id],tag,parts[b]),INDNAME[id],parts[b],b,prm,shift,buf,N);
        }
      IndicatorRelease(h);
     }

   // tulis file hanya bila semua indikator sukses
   int fh=FileOpen(DIR+"\\"+fname,FILE_WRITE|FILE_ANSI|FILE_BIN);
   if(fh==INVALID_HANDLE) { PrintFormat("TDEXPORT ERROR %s: FileOpen err %d",fname,GetLastError()); return false; }
   string head="time,open,high,low,close,tick_volume,real_volume,spread";
   for(int c=0;c<ncol;c++) head+=","+c_name[c];
   FileWriteString(fh,head+"\n");
   for(int i=0;i<N;i++)
     {
      string line=StringFormat("%I64d,%s,%s,%s,%s,%I64d,%I64d,%d",(long)r[i].time,
                               Num(r[i].open),Num(r[i].high),Num(r[i].low),Num(r[i].close),
                               r[i].tick_volume,r[i].real_volume,r[i].spread);
      for(int c=0;c<ncol;c++) line+=","+Num(c_data[c*N+i]);
      FileWriteString(fh,line+"\n");
     }
   FileClose(fh);

   string m="    {\"file\":\""+fname+"\",\"symbol\":\""+s+"\",\"timeframe\":\""+TFn(tf)+"\",\"set\":\""+(alt?"alt":"default")+
            "\",\"rows\":"+IntegerToString(N)+",\"first_time\":"+IntegerToString((long)r[0].time)+",\"last_time\":"+IntegerToString((long)r[N-1].time)+
            ",\"real_volume_nonzero\":"+(realOK?"true":"false")+",\"columns\":[\n";
   for(int c=0;c<ncol;c++)
      m+="      {\"name\":\""+JS(c_name[c])+"\",\"indicator\":\""+c_ind[c]+"\",\"buffer\":\""+c_buf[c]+"\",\"buffer_index\":"+IntegerToString(c_idx[c])+
         ",\"params\":\""+JS(c_prm[c])+"\",\"shift\":"+IntegerToString(c_shift[c])+"}"+(c<ncol-1?",":"")+"\n";
   m+="    ]}";
   manifest_files+=(manifest_files==""?"":",\n")+m;
   PrintFormat("TDEXPORT OK %s: %d kolom indikator, %d baris",fname,ncol,N);
   return true;
  }

//+------------------------------------------------------------------+
//| Mode GatorOnly (T7B-2a): 7 set parameter Gator + Alligator sama  |
//| pada EURUSD H1 -> GATOR_EURUSD_H1.csv + gator_manifest.json      |
//+------------------------------------------------------------------+
const string GSET[7]   = {"A","B","C","D","E","F","G"};
const int    GJP[7]    = {13,21,13,13,13,13,30};
const int    GJS[7]    = {8,13,0,8,12,3,10};
const int    GTP[7]    = {8,13,8,8,8,8,20};
const int    GTS[7]    = {5,8,0,5,7,8,5};
const int    GLP[7]    = {5,8,5,5,5,5,10};
const int    GLS[7]    = {3,5,0,3,1,5,5};
const int    GMM[7]    = {MODE_SMMA,MODE_SMMA,MODE_SMMA,MODE_EMA,MODE_SMMA,MODE_SMMA,MODE_SMMA};
const int    GAP[7]    = {PRICE_MEDIAN,PRICE_MEDIAN,PRICE_MEDIAN,PRICE_CLOSE,PRICE_MEDIAN,PRICE_MEDIAN,PRICE_MEDIAN};

bool GatorGrab(const int h,const string setname,const string ind,const string bufs,const string prm,const int shift,const int n)
  {
   uint t0=GetTickCount();
   int total=Bars("EURUSD",PERIOD_H1);
   while(BarsCalculated(h)<total && (GetTickCount()-t0)<(uint)(InpWaitSec*1000)) Sleep(100);
   if(BarsCalculated(h)<total) { PrintFormat("TDEXPORT ERROR gator %s %s BarsCalculated=%d < %d",setname,ind,BarsCalculated(h),total); return false; }
   string parts[];
   int nb=StringSplit(bufs,'|',parts);
   for(int b=0;b<nb;b++)
     {
      double buf[];
      ArraySetAsSeries(buf,false);
      int c=CopyBuffer(h,b,1,n,buf);
      if(c!=n) { PrintFormat("TDEXPORT ERROR gator %s %s buffer %d CopyBuffer=%d (err %d)",setname,ind,b,c,GetLastError()); return false; }
      AddCol(StringFormat("%s_%s_%s",setname,ind,parts[b]),ind,parts[b],b,prm,shift,buf,n);
     }
   return true;
  }

bool ExportGator()
  {
   const string s="EURUSD";
   const ENUM_TIMEFRAMES tf=PERIOD_H1;
   const int N=InpBars;
   ncol=0;
   ArrayResize(c_name,0); ArrayResize(c_ind,0); ArrayResize(c_buf,0); ArrayResize(c_prm,0);
   ArrayResize(c_idx,0); ArrayResize(c_shift,0); ArrayResize(c_data,0);
   string fname="GATOR_EURUSD_H1.csv";
   if(!SymbolSelect(s,true)) { PrintFormat("TDEXPORT ERROR simbol %s tidak ada",s); return false; }
   MqlRates r[];
   ArraySetAsSeries(r,false);
   int got=CopyRates(s,tf,1,N,r);
   if(got!=N) { PrintFormat("TDEXPORT ERROR %s: CopyRates dapat %d dari %d bar tertutup",fname,got,N); return false; }

   for(int k=0;k<7;k++)
     {
      int m=GMM[k], ap=GAP[k];
      string prm=StringFormat("jaw_period=%d;jaw_shift=%d;teeth_period=%d;teeth_shift=%d;lips_period=%d;lips_shift=%d;ma_method=%s;applied=%s",
                              GJP[k],GJS[k],GTP[k],GTS[k],GLP[k],GLS[k],MMn(m),APn(ap));
      int h=iAlligator(s,tf,GJP[k],GJS[k],GTP[k],GTS[k],GLP[k],GLS[k],(ENUM_MA_METHOD)m,ap);
      if(h==INVALID_HANDLE) { PrintFormat("TDEXPORT ERROR gator %s: iAlligator gagal (err %d)",GSET[k],GetLastError()); return false; }
      bool ok=GatorGrab(h,GSET[k],"ALLIGATOR","JAW|TEETH|LIPS",prm,GJS[k],N);
      IndicatorRelease(h);
      if(!ok) return false;
      h=iGator(s,tf,GJP[k],GJS[k],GTP[k],GTS[k],GLP[k],GLS[k],(ENUM_MA_METHOD)m,ap);
      if(h==INVALID_HANDLE) { PrintFormat("TDEXPORT ERROR gator %s: iGator gagal (err %d)",GSET[k],GetLastError()); return false; }
      ok=GatorGrab(h,GSET[k],"GATOR","UPPER|UPPER_COLOR|LOWER|LOWER_COLOR",prm,GJS[k],N);
      IndicatorRelease(h);
      if(!ok) return false;
     }

   int fh=FileOpen(DIR+"\\"+fname,FILE_WRITE|FILE_ANSI|FILE_BIN);
   if(fh==INVALID_HANDLE) { PrintFormat("TDEXPORT ERROR %s: FileOpen err %d",fname,GetLastError()); return false; }
   string head="time,open,high,low,close,tick_volume,real_volume,spread";
   for(int c=0;c<ncol;c++) head+=","+c_name[c];
   FileWriteString(fh,head+"\n");
   for(int i=0;i<N;i++)
     {
      string line=StringFormat("%I64d,%s,%s,%s,%s,%I64d,%I64d,%d",(long)r[i].time,
                               Num(r[i].open),Num(r[i].high),Num(r[i].low),Num(r[i].close),
                               r[i].tick_volume,r[i].real_volume,r[i].spread);
      for(int c=0;c<ncol;c++) line+=","+Num(c_data[c*N+i]);
      FileWriteString(fh,line+"\n");
     }
   FileClose(fh);

   string mj="{\n  \"generated_server_time\":"+IntegerToString((long)TimeTradeServer())+
             ",\"terminal_build\":"+IntegerToString(TerminalInfoInteger(TERMINAL_BUILD))+
             ",\"bars\":"+IntegerToString(N)+
             ",\n  \"file\":\""+fname+"\",\"symbol\":\""+s+"\",\"timeframe\":\"H1\",\"first_time\":"+IntegerToString((long)r[0].time)+
             ",\"last_time\":"+IntegerToString((long)r[N-1].time)+",\n  \"columns\":[\n";
   for(int c=0;c<ncol;c++)
      mj+="    {\"name\":\""+JS(c_name[c])+"\",\"indicator\":\""+c_ind[c]+"\",\"buffer\":\""+c_buf[c]+"\",\"buffer_index\":"+IntegerToString(c_idx[c])+
          ",\"params\":\""+JS(c_prm[c])+"\",\"shift\":"+IntegerToString(c_shift[c])+"}"+(c<ncol-1?",":"")+"\n";
   mj+="  ]\n}\n";
   fh=FileOpen(DIR+"\\gator_manifest.json",FILE_WRITE|FILE_ANSI|FILE_BIN);
   if(fh==INVALID_HANDLE) { PrintFormat("TDEXPORT ERROR gator_manifest.json: FileOpen err %d",GetLastError()); return false; }
   FileWriteString(fh,mj); FileClose(fh);
   PrintFormat("TDEXPORT OK %s: %d kolom, %d baris",fname,ncol,N);
   return true;
  }

void OnStart()
  {
   uint t0=GetTickCount();
   FolderCreate(DIR);
   if(GatorOnly)
     {
      bool g=ExportGator();
      PrintFormat("TDEXPORT SELESAI (GatorOnly): %s, %u ms",g?"ok":"GAGAL",GetTickCount()-t0);
      return;
     }
   string syms[]; int ns=StringSplit(InpSymbols,',',syms);
   string alts[]; int na=StringSplit(InpAltPairs,',',alts);
   ENUM_TIMEFRAMES tfs[2]={PERIOD_M15,PERIOD_H1};
   int ok=0,bad=0;
   for(int i=0;i<ns;i++)
     {
      string s=syms[i]; StringTrimLeft(s); StringTrimRight(s);
      if(!SymbolSelect(s,true)) { PrintFormat("TDEXPORT ERROR simbol %s tidak ada",s); bad+=2; continue; }
      for(int k=0;k<2;k++)
        {
         if(ExportCombo(s,tfs[k],false)) ok++; else bad++;
         bool wantAlt=false;
         for(int j=0;j<na;j++) if(alts[j]==s+":"+TFn(tfs[k])) wantAlt=true;
         if(wantAlt) { if(ExportCombo(s,tfs[k],true)) ok++; else bad++; }
        }
     }
   string mj="{\n  \"generated_server_time\":"+IntegerToString((long)TimeTradeServer())+
             ",\"generated_gmt\":"+IntegerToString((long)TimeGMT())+
             ",\"terminal_build\":"+IntegerToString(TerminalInfoInteger(TERMINAL_BUILD))+
             ",\"bars\":"+IntegerToString(InpBars)+
             ",\n  \"notes\":\"time = detik jam server broker. Bar tertutup saja (bar 0 dibuang), urut lama ke baru. Nilai buffer = CopyBuffer pada bar yang sama, shift indikator sudah termasuk (nilai di baris t = yang digambar MT5 pada bar t). Sel kosong = EMPTY_VALUE.\",\n  \"files\":[\n"+
             manifest_files+"\n  ]\n}\n";
   int fh=FileOpen(DIR+"\\manifest.json",FILE_WRITE|FILE_ANSI|FILE_BIN);
   if(fh!=INVALID_HANDLE) { FileWriteString(fh,mj); FileClose(fh); }
   PrintFormat("TDEXPORT SELESAI: %d file ok, %d gagal, %u ms",ok,bad,GetTickCount()-t0);
  }
