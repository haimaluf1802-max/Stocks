import fs from 'fs';

const TICKERS=['NVDA','INTC','AMD','TSM','AAPL','MSFT','GOOGL','META','AVGO','QCOM','TER','ROK','ADSK','AMAT','LRCX','KLAC','ASML','MU','EMR','HON','CAT','DE','GE','PTC','MOG-A','MP','JBL','FLEX','CIEN','ANT'];
const BENCH='^GSPC';
const START=1000, MAXPICKS=3, COST=0.001;
const UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const round=(x,d=2)=>Math.round(x*10**d)/10**d;

const POS=['surge','beat','beats','record','growth','upgrade','soar','strong','profit','wins','approval','partnership','boost','rally','breakthrough','demand'];
const NEG=['plunge','miss','misses','cut','downgrade','fall','falls','weak','loss','lawsuit','ban','probe','recall','delay','slump','warning','layoff'];
const MACRO=[
 {k:['tariff','export control','sanction','chip ban','restriction'],w:-2},
 {k:['taiwan','china tension','invasion'],w:-2},
 {k:['rate cut','rate cuts','soft landing','inflation cools'],w:2},
 {k:['rate hike','inflation rises','recession','hot inflation'],w:-2},
 {k:['chips act','subsidy','ai investment','ai boom','data center'],w:2}
];
function newsScore(titles){
 let s=0;
 titles.forEach(t=>{const x=t.toLowerCase();POS.forEach(w=>{if(x.includes(w))s+=1});NEG.forEach(w=>{if(x.includes(w))s-=1})});
 return Math.max(-3,Math.min(3,s));
}
function macroScore(titles){
 let total=0;
 const text=titles.join(' ').toLowerCase();
 MACRO.forEach(m=>{if(m.k.some(w=>text.includes(w)))total+=m.w});
 return Math.max(-3,Math.min(3,total));
}

const avg=(a,n)=>a.slice(-n).reduce((x,y)=>x+y,0)/Math.min(n,a.length);
function rsi(c,n=14){
 let g=0,l=0;
 for(let i=c.length-n;i<c.length;i++){const d=c[i]-c[i-1];if(d>=0)g+=d;else l-=d}
 if(l===0)return 100;
 return 100-100/(1+(g/n)/(l/n));
}
function trend(w){
 if(w.length<51)return null;
 let s=0;
 const last=w[w.length-1],m20=avg(w,20),m50=avg(w,50);
 s+=last>m20?1:-1;
 s+=m20>m50?1:-1;
 const r=rsi(w);
 if(r>70)s-=1;else if(r<30)s+=1;
 return s;
}

async function getJSON(url){
 for(let i=0;i<3;i++){
  try{
   const r=await fetch(url,{headers:UA});
   if(r.ok)return await r.json();
   console.log('HTTP',r.status,url);
  }catch(e){console.log('ERROR',e.message,url)}
  await sleep(1500*(i+1));
 }
 return null;
}
async function bars(sym,range){
 const j=await getJSON('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(sym)+'?range='+range+'&interval=1d');
 try{
  const r=j.chart.result[0],q=r.indicators.quote[0],out=[];
  r.timestamp.forEach((t,i)=>{if(q.close[i]!=null)out.push({d:new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'}),c:q.close[i]})});
  return out;
 }catch(e){return null}
}
function etNow(){
 const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date());
 const g=k=>p.find(x=>x.type===k).value;
 return {date:g('year')+'-'+g('month')+'-'+g('day'),mins:(parseInt(g('hour'))%24)*60+parseInt(g('minute'))};
}

// ---------- paper trading: same rules as the app, once per trading day ----------
async function paper(){
 let data={news:{}};
 try{data=JSON.parse(fs.readFileSync('data.json','utf8'))}catch(e){}
 const news=data.news||{};
 const all={};
 for(const t of [...TICKERS,BENCH]){const b=await bars(t,'6mo');if(b)all[t]=b;await sleep(400)}
 if(!all[BENCH]){console.log('No benchmark data, skipping paper trading');return}
 const et=etNow();
 const cut=b=>et.mins<970?b.filter(x=>x.d<et.date):b;
 const spx=cut(all[BENCH]);
 const day=spx[spx.length-1].d;
 let st=null;
 try{st=JSON.parse(fs.readFileSync('paper.json','utf8'))}catch(e){}
 if(st&&st.lastDate&&day<=st.lastDate){console.log('Already done for',day);return}
 const spxClose=spx[spx.length-1].c;
 if(!st)st={start:START,startDate:day,spx0:spxClose,cash:START,hold:{},lastDate:null,log:[],equity:[]};
 const mac=macroScore(Object.values(news).flat());
 const px={},scored=[];
 for(const t of TICKERS){
  if(!all[t])continue;
  const b=cut(all[t]);
  if(!b.length||b[b.length-1].d!==day)continue;
  px[t]=b[b.length-1].c;
  const tr=trend(b.map(x=>x.c).slice(-51));
  if(tr==null)continue;
  const ns=newsScore(news[t]||[]);
  scored.push({t,trend:tr,news:ns,total:tr+ns+mac});
 }
 scored.sort((a,b)=>b.total-a.total);
 const picks=scored.filter(x=>x.total>=2).slice(0,MAXPICKS).map(x=>x.t);
 const acts=[];
 for(const t of Object.keys(st.hold)){
  if(!picks.includes(t)){
   const h=st.hold[t],p=px[t]||h.buy;
   st.cash+=h.sh*p*(1-COST);
   acts.push('SELL '+t+' at '+round(p)+' ('+(p>=h.buy?'+':'')+round((p/h.buy-1)*100,1)+'%)');
   delete st.hold[t];
  }
 }
 const buys=picks.filter(t=>!st.hold[t]);
 if(buys.length&&st.cash>1){
  const each=st.cash/buys.length;
  buys.forEach(t=>{st.hold[t]={sh:each*(1-COST)/px[t],buy:px[t]};acts.push('BUY '+t+' at '+round(px[t])+' with $'+round(each))});
  st.cash=0;
 }
 picks.filter(t=>st.hold[t]&&!buys.includes(t)).forEach(t=>acts.push('HOLD '+t));
 if(!picks.length)acts.push('No stock scored +2 or more. Stay in cash.');
 let v=st.cash;
 for(const t in st.hold)v+=st.hold[t].sh*(px[t]||st.hold[t].buy);
 st.lastDate=day;
 st.world=mac;
 st.top=scored.slice(0,8).map(x=>({t:x.t,total:x.total,trend:x.trend,news:x.news}));
 st.log.push({date:day,value:round(v),actions:acts});
 st.log=st.log.slice(-60);
 st.equity.push({d:day,v:round(v),b:round(START*spxClose/st.spx0)});
 fs.writeFileSync('paper.json',JSON.stringify(st));
 console.log('Paper trading done for',day,'value',round(v));
}

// ---------- backtest: trend rules only, 5 years of daily prices ----------
function maxDD(c){let pk=c[0],dd=0;for(const v of c){if(v>pk)pk=v;dd=Math.min(dd,v/pk-1)}return dd*100}
function stats(c,trades){const f=c[c.length-1];return {final:round(f),ret:round((f/START-1)*100,1),maxdd:round(maxDD(c),1),trades}}

async function backtest(){
 const raw={};
 for(const t of [...TICKERS,BENCH]){const b=await bars(t,'5y');if(b&&b.length>300)raw[t]=b;await sleep(400)}
 if(!raw[BENCH]){console.log('Backtest skipped: no benchmark data');return}
 const dates=raw[BENCH].map(x=>x.d);
 const names=TICKERS.filter(t=>raw[t]);
 const ser={};
 names.forEach(t=>{const m=new Map(raw[t].map(x=>[x.d,x.c]));let last=null;ser[t]=dates.map(d=>{if(m.has(d))last=m.get(d);return last})});
 const s0=60;
 let cash=START,trades=0;
 const hold={};
 const strat=[];
 for(let i=s0;i<dates.length;i++){
  const scored=[];
  for(const t of names){const s=ser[t];if(s[i-50]==null)continue;const sc=trend(s.slice(i-50,i+1));if(sc!=null)scored.push({t,sc})}
  scored.sort((a,b)=>b.sc-a.sc);
  const picks=scored.filter(x=>x.sc>=2).slice(0,MAXPICKS).map(x=>x.t);
  for(const t of Object.keys(hold)){if(!picks.includes(t)){cash+=hold[t]*ser[t][i]*(1-COST);delete hold[t];trades++}}
  const buys=picks.filter(t=>!hold[t]);
  if(buys.length&&cash>1){const each=cash/buys.length;buys.forEach(t=>{hold[t]=each*(1-COST)/ser[t][i];trades++});cash=0}
  let v=cash;for(const t in hold)v+=hold[t]*ser[t][i];
  strat.push(v);
 }
 const spxS=raw[BENCH].map(x=>x.c);
 const spx=spxS.slice(s0).map(c=>START*c/spxS[s0]);
 const inv=names.filter(t=>ser[t][s0]!=null);
 const ew=dates.slice(s0).map((_,k)=>inv.reduce((a,t)=>a+(START/inv.length)*ser[t][s0+k]/ser[t][s0],0));
 const d2=dates.slice(s0);
 const thin=a=>a.filter((_,i)=>i%5===0||i===a.length-1).map(x=>round(x));
 const out={updated:new Date().toISOString(),from:d2[0],to:d2[d2.length-1],years:d2.length/252,strat:stats(strat,trades),spx:stats(spx,0),ew:stats(ew,0),curve:{dates:d2.filter((_,i)=>i%5===0||i===d2.length-1),strat:thin(strat),spx:thin(spx),ew:thin(ew)}};
 fs.writeFileSync('backtest.json',JSON.stringify(out));
 console.log('Backtest done',JSON.stringify(out.strat),JSON.stringify(out.spx),JSON.stringify(out.ew));
}

await paper();
let doBT=process.argv.includes('--backtest');
try{const b=JSON.parse(fs.readFileSync('backtest.json','utf8'));if(Date.now()-new Date(b.updated)>7*864e5)doBT=true}catch(e){doBT=true}
if(doBT)await backtest();
