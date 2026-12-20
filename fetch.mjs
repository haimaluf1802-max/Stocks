import fs from 'fs';

const TICKERS=['NVDA','INTC','AMD','TSM','AAPL','MSFT','GOOGL','META','AVGO','QCOM','TER','ROK','ADSK','AMAT','LRCX','KLAC','ASML','MU','EMR','HON','CAT','DE','GE','PTC','MOG-A','MP','JBL','FLEX','CIEN','ANT'];
const INDEXES=['^GSPC','^IXIC','^DJI','^SOX','^VIX'];
const UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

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

async function prices(sym){
 const j=await getJSON('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(sym)+'?range=6mo&interval=1d');
 try{
  const q=j.chart.result[0].indicators.quote[0];
  const closes=[],vols=[];
  q.close.forEach((c,i)=>{if(c!=null){closes.push(Math.round(c*100)/100);vols.push(q.volume[i]||0)}});
  return {closes,vols};
 }catch(e){return null}
}

async function news(sym){
 const j=await getJSON('https://query1.finance.yahoo.com/v1/finance/search?q='+encodeURIComponent(sym)+'&newsCount=8&quotesCount=0');
 return j&&j.news?j.news.map(n=>n.title):null;
}

let old={prices:{},news:{}};
try{old=JSON.parse(fs.readFileSync('data.json','utf8'))}catch(e){}

const out={updated:new Date().toISOString(),prices:{},news:{}};
let ok=0;
for(const s of [...TICKERS,...INDEXES]){
 const p=await prices(s);
 if(p){out.prices[s]=p;ok++}
 else if(old.prices&&old.prices[s]){out.prices[s]=old.prices[s];console.log('kept old prices for',s)}
 if(!s.startsWith('^')){
  const n=await news(s);
  if(n)out.news[s]=n;
  else if(old.news&&old.news[s])out.news[s]=old.news[s];
 }
 await sleep(400);
}
console.log('Prices fetched fresh for',ok,'of',TICKERS.length+INDEXES.length);
if(ok===0){console.log('Nothing could be fetched, keeping the old file');process.exit(1)}
fs.writeFileSync('data.json',JSON.stringify(out));
