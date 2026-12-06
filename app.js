/* Multi-market Setup Terminal: Binance USD-M crypto, Hyperliquid gold, and public forex feed.
   Public market data only. No API key and no order execution. */
const BINANCE='https://fapi.binance.com';
const HL='https://api.hyperliquid.xyz/info';
const BINANCE_WS='wss://fstream.binance.com/stream?streams=';
const HL_WS='wss://api.hyperliquid.xyz/ws';
const FX_API='https://biquote.io/api';
const GOLD={symbol:'XAUUSD',coin:'xyz:GOLD',name:'Gold (XAU/USD)',source:'Hyperliquid'};
let chart,candleSeries,ema9Series,ema21Series,ema50Series,volumeSeries,ws;
let candles=[],currentPrice=NaN,previousLivePrice=NaN,ticker24=null,lines=[],lockedSetup=null,marketList=[],forexMarketList=[];
let drawingTool='cursor',drawings=[],drawingDraft=null;
let pricePoll=null,reconnectTimer=null,manualDisconnect=false,loadToken=0,stats24h=null,lastWsTickAt=0,wsPingTimer=null,indicatorUpdateTimer=null,statsRefreshTimer=null,priceDecimals=3,priceTick=0.001,lastAnalyzedCandleTime=0,tradeResultLocked=false,serverTimeOffset=0,candleCountdownTimer=null;
const $=id=>document.getElementById(id);
const fmt=n=>Number.isFinite(n)?n.toLocaleString('en-US',{maximumFractionDigits:n<1?8:2}):'—';
const fmtPrice=n=>Number.isFinite(n)?Number(n).toLocaleString('en-US',{minimumFractionDigits:priceDecimals,maximumFractionDigits:priceDecimals}):'—';
function setPricePrecision(tick){const v=Number(tick);priceTick=Number.isFinite(v)&&v>0?v:0.001;const raw=(String(priceTick).split('.')[1]||'').replace(/0+$/,'').length;priceDecimals=Math.min(8,Math.max(3,raw));if(candleSeries)candleSeries.applyOptions({priceFormat:{type:'price',precision:priceDecimals,minMove:10**(-priceDecimals)}})}
const SL_TZ='Asia/Colombo';
const slTime=()=>new Date().toLocaleTimeString('en-GB',{timeZone:SL_TZ,hour12:false});
const chartTime=t=>{const d=typeof t==='number'?new Date(t*1000):new Date(Date.UTC(t.year,t.month-1,t.day));return d.toLocaleString('en-GB',{timeZone:SL_TZ,hour12:false,day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})};
function updateSriLankaClock(){const el=$('localClock');if(el)el.textContent=slTime()+'  UTC+05:30';}
const symbol=()=>$('symbol').value;
const interval=()=>$('interval').value;
const isGold=()=>symbol()==='XAUUSD';
const isForexSymbol=s=>s!=='XAUUSD'&&/^[A-Z]{6}$/.test(s);
const isForex=()=>symbol()!=='XAUUSD' && (forexMarketList.includes(symbol()) || /^[A-Z]{6}$/.test(symbol()));
const forexFallback=['EURUSD','GBPUSD','USDJPY','USDCHF','USDCAD','AUDUSD','NZDUSD','EURGBP','EURJPY','EURCHF','EURAUD','EURCAD','EURNZD','GBPJPY','GBPCHF','GBPAUD','GBPCAD','GBPNZD','AUDJPY','AUDCAD','AUDCHF','AUDNZD','CADJPY','CADCHF','CHFJPY','NZDJPY','NZDCAD','NZDCHF'];
const intervalMap={'1m':'1m','5m':'5m','15m':'15m','30m':'30m','1h':'1h','4h':'4h','1d':'1d'};
function initChart(){
 chart=LightweightCharts.createChart($('chart'),{width:$('chart').clientWidth,height:460,layout:{background:{color:'#0d1523'},textColor:'#9aabc1'},grid:{vertLines:{color:'#172337'},horzLines:{color:'#172337'}},rightPriceScale:{borderColor:'#26364b'},timeScale:{borderColor:'#26364b',timeVisible:true,secondsVisible:false,tickMarkFormatter:(time)=>chartTime(time)},crosshair:{mode:LightweightCharts.CrosshairMode.Normal},localization:{timeFormatter:chartTime}});
 candleSeries=chart.addCandlestickSeries({upColor:'#20c997',downColor:'#f05b70',borderUpColor:'#20c997',borderDownColor:'#f05b70',wickUpColor:'#20c997',wickDownColor:'#f05b70',priceLineVisible:true,lastValueVisible:true,priceFormat:{type:'price',precision:3,minMove:0.001}});
 ema9Series=chart.addLineSeries({color:'#f4ca55',lineWidth:1,priceLineVisible:false});
 ema21Series=chart.addLineSeries({color:'#55a9ff',lineWidth:1,priceLineVisible:false});
 ema50Series=chart.addLineSeries({color:'#b18cff',lineWidth:1,priceLineVisible:false});
 volumeSeries=chart.addHistogramSeries({priceFormat:{type:'volume'},priceScaleId:'volume',scaleMargins:{top:.82,bottom:0}});
 chart.priceScale('volume').applyOptions({scaleMargins:{top:.82,bottom:0}});
 new ResizeObserver(()=>{chart.applyOptions({width:$('chart').clientWidth});renderDrawings();positionCandleCountdown()}).observe($('chart'));
 chart.timeScale().subscribeVisibleLogicalRangeChange(()=>{renderDrawings();positionCandleCountdown()});
 chart.timeScale().subscribeVisibleTimeRangeChange(()=>{renderDrawings();positionCandleCountdown()});
 initDrawingTools();
}
function formatCandleTime(seconds){
 const s=Math.max(0,seconds);
 if(interval()==='1h'||interval()==='4h'||interval()==='1d'){
  const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=s%60;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
 }
 const m=Math.floor(s/60),sec=s%60;
 return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}
function positionCandleCountdown(){
 const badge=$('candleCountdownBadge');
 if(!badge||!chart||!candleSeries)return;
 const price=Number.isFinite(currentPrice)?currentPrice:(candles.at(-1)?.close);
 if(!Number.isFinite(price)){badge.style.display='none';return;}
 const y=candleSeries.priceToCoordinate(price);
 if(!Number.isFinite(y)){badge.style.display='none';return;}
 const h=$('chart').clientHeight;
 badge.style.display='flex';
 badge.style.top=`${Math.max(12,Math.min(h-30,y-13))}px`;
}
function renderCandleCountdown(){
 const badge=$('candleCountdownBadge'),label=$('candleCountdown');
 if(!badge||!label)return;
 const duration=intervalMs(interval()),now=Date.now()+serverTimeOffset;
 // Crypto candle boundaries are UTC-aligned. The offset is calibrated against
 // Binance Futures server time, avoiding drift from the computer's local clock.
 const elapsed=((now%duration)+duration)%duration;
 const remainingMs=duration-elapsed;
 const left=remainingMs<1000?0:Math.ceil(remainingMs/1000);
 label.textContent=formatCandleTime(left);
 // Compare the live price with the previous completed candle's close.
 // This keeps the timer green while price is above that close and red while below.
 const previousClose=candles.length>=2?Number(candles[candles.length-2].close):NaN;
 const livePrice=Number.isFinite(currentPrice)?currentPrice:(candles.at(-1)?.close);
 badge.classList.remove('direction-up','direction-down','direction-flat');
 if(Number.isFinite(previousClose)&&Number.isFinite(livePrice)){
  const epsilon=Math.max(priceTick/2,Number.EPSILON);
  badge.classList.add(livePrice>previousClose+epsilon?'direction-up':livePrice<previousClose-epsilon?'direction-down':'direction-flat');
 }else badge.classList.add('direction-flat');
 positionCandleCountdown();
}
function startCandleCountdown(){
 if(candleCountdownTimer)clearInterval(candleCountdownTimer);
 renderCandleCountdown();
 candleCountdownTimer=setInterval(renderCandleCountdown,200);
}
const SVG_NS='http://www.w3.org/2000/svg';
function epochTime(t){if(typeof t==='number')return t;if(t&&typeof t==='object'&&'year'in t)return Math.floor(Date.UTC(t.year,t.month-1,t.day)/1000);return null}
function setDrawingTool(tool){drawingTool=tool;drawingDraft=null;document.querySelectorAll('.draw-tool[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===tool));const overlay=$('drawingOverlay');overlay.classList.toggle('drawing-active',tool!=='cursor');$('drawHint').textContent=tool==='cursor'?'Chart navigation':tool==='horizontal'?'Click chart to place price line':tool==='vertical'?'Click chart to mark time':'Drag from start to end';renderDrawings()}
function svgLine(x1,y1,x2,y2,type,preview=false){const el=document.createElementNS(SVG_NS,'line');el.setAttribute('x1',x1);el.setAttribute('y1',y1);el.setAttribute('x2',x2);el.setAttribute('y2',y2);el.setAttribute('class',type+(preview?' preview':''));return el}
function drawingCoords(d){const w=$('drawingOverlay').clientWidth,h=$('drawingOverlay').clientHeight,plotRight=Math.max(0,w-65),plotBottom=Math.max(0,h-25);if(d.type==='horizontal'){const y=candleSeries.priceToCoordinate(d.p1);return Number.isFinite(y)?[0,y,plotRight,y]:null}if(d.type==='vertical'){const x=chart.timeScale().timeToCoordinate(d.t1);return Number.isFinite(x)?[x,0,x,plotBottom]:null}const x1=chart.timeScale().timeToCoordinate(d.t1),x2=chart.timeScale().timeToCoordinate(d.t2),y1=candleSeries.priceToCoordinate(d.p1),y2=candleSeries.priceToCoordinate(d.p2);return [x1,y1,x2,y2].every(Number.isFinite)?[x1,y1,x2,y2]:null}
function renderDrawings(){const svg=$('drawingOverlay');if(!svg||!chart||!candleSeries)return;const w=svg.clientWidth,h=svg.clientHeight;svg.setAttribute('viewBox',`0 0 ${w} ${h}`);svg.replaceChildren();for(const d of drawings){const c=drawingCoords(d);if(c)svg.appendChild(svgLine(...c,d.type))}if(drawingDraft){const d=drawingDraft;if(d.type==='trend'){const c=drawingCoords(d);if(c)svg.appendChild(svgLine(...c,'trend',true))}else if(d.type==='horizontal'){const y=candleSeries.priceToCoordinate(d.p1);if(Number.isFinite(y))svg.appendChild(svgLine(0,y,Math.max(0,w-65),y,'horizontal',true))}else if(d.type==='vertical'){const x=chart.timeScale().timeToCoordinate(d.t1);if(Number.isFinite(x))svg.appendChild(svgLine(x,0,x,Math.max(0,h-25),'vertical',true))}}}
function chartPoint(e){const r=$('drawingOverlay').getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;const time=epochTime(chart.timeScale().coordinateToTime(x)),price=candleSeries.coordinateToPrice(y);return {x,y,time,price}}
function initDrawingTools(){document.querySelectorAll('.draw-tool[data-tool]').forEach(b=>b.addEventListener('click',()=>setDrawingTool(b.dataset.tool)));$('undoDrawing').addEventListener('click',()=>{drawings.pop();renderDrawings()});$('clearDrawings').addEventListener('click',()=>{drawings=[];drawingDraft=null;renderDrawings()});const svg=$('drawingOverlay');svg.addEventListener('pointerdown',e=>{if(drawingTool==='cursor')return;const p=chartPoint(e);if(drawingTool==='horizontal'){if(Number.isFinite(p.price)){drawings.push({type:'horizontal',p1:p.price});renderDrawings()}e.preventDefault();return}if(drawingTool==='vertical'){if(Number.isFinite(p.time)){drawings.push({type:'vertical',t1:p.time});renderDrawings()}e.preventDefault();return}if(drawingTool==='trend'&&Number.isFinite(p.time)&&Number.isFinite(p.price)){drawingDraft={type:'trend',t1:p.time,p1:p.price,t2:p.time,p2:p.price};svg.setPointerCapture(e.pointerId);renderDrawings();e.preventDefault()}});svg.addEventListener('pointermove',e=>{if(!drawingDraft)return;const p=chartPoint(e);if(Number.isFinite(p.time)&&Number.isFinite(p.price)){drawingDraft.t2=p.time;drawingDraft.p2=p.price;renderDrawings()}});svg.addEventListener('pointerup',e=>{if(!drawingDraft)return;const p=chartPoint(e);if(Number.isFinite(p.time)&&Number.isFinite(p.price)){drawingDraft.t2=p.time;drawingDraft.p2=p.price;drawings.push(drawingDraft)}drawingDraft=null;renderDrawings()});svg.addEventListener('pointercancel',()=>{drawingDraft=null;renderDrawings()});window.addEventListener('keydown',e=>{if(e.key==='Escape')setDrawingTool('cursor')});setDrawingTool('cursor')}
function setStatus(ok,msg){$('dot').className=ok?'on':'';$('connection').textContent=msg}
function clearLines(){lines.forEach(l=>candleSeries.removePriceLine(l));lines=[]}
function addLine(price,color,title){if(Number.isFinite(price))lines.push(candleSeries.createPriceLine({price,color,lineWidth:2,lineStyle:LightweightCharts.LineStyle.Dashed,axisLabelVisible:true,title}))}
function clearSetup(message='Setup cleared. Click Recalculate Setup to analyse again.'){
 lockedSetup=null;tradeResultLocked=false;$('tradeResult').textContent='—';$('tradeResult').style.color='';$('tradeResultDetails').textContent='A simulated result appears only after entry and SL/TP1 is reached.';clearLines();
 ['entry','sl','tp1','tp2','tp3','rr'].forEach(id=>$(id).textContent='—');$('entryStatus').textContent='Waiting for entry';$('timerStatus').textContent='No trade starts before price reaches the entry level.';
 $('signal').textContent='WAIT';$('signal').className='pill wait';$('setupStatus').textContent=message;$('reason').textContent='No locked trade plan. Live market price continues updating.';calcRisk();
}
function ema(values,period){const out=[];const k=2/(period+1);let prev=null;values.forEach(v=>{prev=prev===null?v:v*k+prev*(1-k);out.push(prev)});return out}
function rsi(values,p=14){if(values.length<=p)return NaN;let gain=0,loss=0;for(let i=values.length-p;i<values.length;i++){const d=values[i]-values[i-1];if(d>0)gain+=d;else loss-=d}if(loss===0)return 100;return 100-100/(1+gain/loss)}
function macd(values){if(values.length<35)return 0;const a=ema(values,12),b=ema(values,26),dif=values.map((_,i)=>a[i]-b[i]),sig=ema(dif,9);return dif.at(-1)-sig.at(-1)}
function atr(cs,p=14){if(cs.length<=p)return 0;const trs=[];for(let i=1;i<cs.length;i++){const c=cs[i],prev=cs[i-1];trs.push(Math.max(c.high-c.low,Math.abs(c.high-prev.close),Math.abs(c.low-prev.close)))}return trs.slice(-p).reduce((x,y)=>x+y,0)/p}
function updateIndicators(){if(candles.length<60)return;const closes=candles.map(c=>c.close),e9=ema(closes,9),e21=ema(closes,21),e50=ema(closes,50);ema9Series.setData(candles.map((c,i)=>({time:c.time,value:e9[i]})));ema21Series.setData(candles.map((c,i)=>({time:c.time,value:e21[i]})));ema50Series.setData(candles.map((c,i)=>({time:c.time,value:e50[i]})))}
function showCandleData(){candleSeries.setData(candles);volumeSeries.setData(candles.map(c=>({time:c.time,value:c.volume||0,color:c.close>=c.open?'#174d46':'#542b38'})));updateIndicators();chart.timeScale().fitContent();positionCandleCountdown()}
function updateLivePrice(price,source,fromWebSocket=false){
 if(!Number.isFinite(price)||price<=0)return;
 const prevPrice=currentPrice;currentPrice=price;if(fromWebSocket)lastWsTickAt=Date.now();
 $('price').textContent=fmtPrice(price);$('current').textContent=fmtPrice(price);$('price').title=`${source} · ${slTime()} UTC+05:30`;
 if(stats24h?.symbol===symbol()){
  if(Number.isFinite(stats24h.basePrice)&&stats24h.basePrice>0){stats24h.changePct=((price-stats24h.basePrice)/stats24h.basePrice)*100;$('change').textContent=(stats24h.changePct>=0?'+':'')+stats24h.changePct.toFixed(2)+'%';$('change').style.color=stats24h.changePct>=0?'#27d995':'#ff6577'}
  if(isGold()){stats24h.high=Math.max(Number(stats24h.high)||price,price);stats24h.low=Math.min(Number(stats24h.low)||price,price);$('high').textContent=fmtPrice(stats24h.high);$('low').textContent=fmtPrice(stats24h.low)}
 }
 monitorPaperTrade(price,prevPrice);previousLivePrice=price;
 positionCandleCountdown();
}
function updateCandleFromTick(price,qty=0,timeMs=Date.now()){
 if(!Number.isFinite(price)||price<=0||!candles.length||!candleSeries)return;
 const step=intervalMs(interval())/1000;
 const bucket=Math.floor(Math.floor(timeMs/1000)/step)*step;
 let last=candles.at(-1);
 // Ignore delayed/out-of-order ticks; never move the chart backwards.
 if(bucket<last.time)return;
 if(bucket>last.time){
  const next={time:bucket,open:price,high:price,low:price,close:price,volume:Number(qty)||0};
  candles.push(next);if(candles.length>600)candles.shift();last=next;
 }else{
  last={...last,high:Math.max(last.high,price),low:Math.min(last.low,price),close:price,volume:(last.volume||0)+(Number(qty)||0)};
  candles[candles.length-1]=last;
 }
 candleSeries.update({time:last.time,open:last.open,high:last.high,low:last.low,close:last.close});
 volumeSeries.update({time:last.time,value:last.volume||0,color:last.close>=last.open?'#174d46':'#542b38'});
 positionCandleCountdown();
}
function clearMarketStats(){
 currentPrice=NaN;stats24h=null;
 ['price','current','change','high','low','volume'].forEach(id=>$(id).textContent='—');
 $('change').style.color='';
}
function updateMarketStats(){
 if(!candles.length)return;
 const last=candles.at(-1);
 if(!Number.isFinite(currentPrice))currentPrice=last.close;
 const cut=Math.floor(Date.now()/1000)-86400;
 const bars=candles.filter(c=>c.time>=cut);
 if(!bars.length)return;
 const base=bars[0].open||bars[0].close;
 const pct=base?((currentPrice-base)/base)*100:0;
 $('change').textContent=(pct>=0?'+':'')+pct.toFixed(2)+'%';
 $('change').style.color=pct>=0?'#27d995':'#ff6577';
 $('high').textContent=fmt(Math.max(...bars.map(c=>c.high)));
 $('low').textContent=fmt(Math.min(...bars.map(c=>c.low)));
 $('volume').textContent=bars.reduce((sum,c)=>sum+(c.volume||0),0).toLocaleString('en-US',{maximumFractionDigits:2});
}
function apply24hStats(data){
 if(!data||symbol()!==data.symbol)return;
 stats24h=data;
 if(Number.isFinite(data.changePct)){$('change').textContent=(data.changePct>=0?'+':'')+data.changePct.toFixed(2)+'%';$('change').style.color=data.changePct>=0?'#27d995':'#ff6577'}
 if(Number.isFinite(data.high))$('high').textContent=fmtPrice(data.high);
 if(Number.isFinite(data.low))$('low').textContent=fmtPrice(data.low);
 if(Number.isFinite(data.volume))$('volume').textContent=data.volume.toLocaleString('en-US',{maximumFractionDigits:2});
}
async function loadGold24hStats(token){
 // Use dedicated 1-minute gold candles for more accurate rolling 24-hour high/low.
 const end=Date.now(),start=end-25*3600000;
 const r=await fetch(HL,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin:GOLD.coin,interval:'1m',startTime:start,endTime:end}})});
 if(!r.ok)throw Error('Gold 24h candles HTTP '+r.status);
 const rows=await r.json();if(!Array.isArray(rows)||!rows.length)throw Error('Gold 24h statistics unavailable');
 if(token!==loadToken||!isGold())return;
 const cut=end-86400000,day=rows.filter(k=>+k.t>=cut);
 if(!day.length)return;
 const first=day[0],last=day.at(-1),base=Number(first.o||first.c),lastPx=Number(last.c);
 const high=Math.max(...day.map(k=>Number(k.h))),low=Math.min(...day.map(k=>Number(k.l)));
 const volume=day.reduce((sum,k)=>sum+Number(k.v||0)*Number(k.c||0),0);
 apply24hStats({symbol:'XAUUSD',basePrice:base,changePct:base?((Number(currentPrice||lastPx)-base)/base)*100:NaN,high,low,volume});
}
async function loadBinance24hStats(token){
 const s=symbol(),r=await fetch(`${BINANCE}/fapi/v1/ticker/24hr?symbol=${s}`,{cache:'no-store'});
 if(!r.ok)throw Error('Binance 24h ticker HTTP '+r.status);
 const d=await r.json();if(token!==loadToken||symbol()!==s)return;
 const last=Number(d.lastPrice),pct=Number(d.priceChangePercent),base=Number.isFinite(last)&&Number.isFinite(pct)?last/(1+pct/100):NaN;
 apply24hStats({symbol:s,basePrice:base,changePct:pct,high:Number(d.highPrice),low:Number(d.lowPrice),volume:Number(d.quoteVolume)});
}

function populateSearch(){
 const dl=$('marketOptions');
 dl.innerHTML=[...new Set(['XAUUSD',...forexMarketList,...marketList])].map(s=>`<option value="${s}"></option>`).join('');
}
async function loadBinanceMarkets(){
 try{
  const r=await fetch(`${BINANCE}/fapi/v1/exchangeInfo`);if(!r.ok)throw Error('Exchange info '+r.status);const d=await r.json();
  marketList=d.symbols.filter(x=>x.status==='TRADING'&&x.contractType==='PERPETUAL'&&x.quoteAsset==='USDT').map(x=>x.symbol).sort();
  window.__marketFilters=Object.fromEntries(d.symbols.map(x=>[x.symbol,x.filters?.find(f=>f.filterType==='PRICE_FILTER')?.tickSize||'0.001']));
  const preferred=['BTCUSDT','ETHUSDT','BNBUSDT','SOLUSDT','XRPUSDT','DOGEUSDT','ADAUSDT','LINKUSDT','SUIUSDT'];
  const opts=[...new Set([...preferred.filter(s=>marketList.includes(s)),...marketList])];
  $('symbol').innerHTML='<optgroup label="FOREX PAIRS">'+forexFallback.map(s=>`<option value="${s}">${s}</option>`).join('')+'</optgroup><option value="XAUUSD">XAUUSD · Gold (Hyperliquid)</option><optgroup label="CRYPTO · USDT PERPETUAL">'+opts.map(s=>`<option value="${s}">${s}</option>`).join('')+'</optgroup>';
  $('symbol').value='BTCUSDT';
  forexMarketList=[...forexFallback];
  try{const fr=await fetch(`${FX_API}/symbols?type=Forex&quotedWithinDays=7`,{cache:'no-store'});if(fr.ok){const fd=await fr.json();const rows=Array.isArray(fd)?fd:(fd.symbols||fd.items||fd.data||[]);const live=rows.filter(x=>(x.type||'Forex').toLowerCase()==='forex').map(x=>String(x.name||x.symbol||'').toUpperCase()).filter(x=>/^[A-Z]{6}$/.test(x));if(live.length)forexMarketList=[...new Set([...forexFallback,...live])].sort();}
  }catch(e){console.warn('Forex symbol catalogue unavailable; using common pairs:',e.message);forexMarketList=[...forexFallback]}
  const current=$('symbol').value;
  $('symbol').innerHTML='<optgroup label="FOREX PAIRS">'+forexMarketList.map(s=>`<option value="${s}">${s}</option>`).join('')+'</optgroup><option value="XAUUSD">XAUUSD · Gold (Hyperliquid)</option><optgroup label="CRYPTO · USDT PERPETUAL">'+opts.map(s=>`<option value="${s}">${s}</option>`).join('')+'</optgroup>';
  $('symbol').value=current;populateSearch();
 }catch(e){$('lastUpdate').textContent='Could not load Binance market list; using common pairs. '+e.message;marketList=['BTCUSDT','ETHUSDT','BNBUSDT','SOLUSDT','XRPUSDT','DOGEUSDT','ADAUSDT','LINKUSDT','SUIUSDT'];forexMarketList=[...forexFallback];$('symbol').innerHTML='<optgroup label="FOREX PAIRS">'+forexMarketList.map(s=>`<option value="${s}">${s}</option>`).join('')+'</optgroup><option value="XAUUSD">XAUUSD · Gold</option><optgroup label="CRYPTO">'+marketList.map(s=>`<option value="${s}">${s}</option>`).join('')+'</optgroup>';populateSearch()}
}
async function loadForex(){
 const s=symbol(),it=interval();setPricePrecision(s.endsWith('JPY')?'0.001':'0.00001');serverTimeOffset=0;
 const r=await fetch(`${FX_API}/${s}/ohlc?interval=${encodeURIComponent(it)}&limit=500`,{cache:'no-store'});if(!r.ok)throw Error(`Forex candle feed HTTP ${r.status}`);const data=await r.json();const bars=data.bars||data.data||[];if(!Array.isArray(bars)||bars.length<30)throw Error('Forex feed returned insufficient candle history');
 candles=bars.map(k=>({time:Math.floor(new Date(k.openTime||k.time).getTime()/1000),open:+k.open,high:+k.high,low:+k.low,close:+k.close,volume:Number(k.tickVolume||k.volume||0)})).filter(c=>Number.isFinite(c.time)&&Number.isFinite(c.close)).sort((a,b)=>a.time-b.time);
 if(candles.length<30)throw Error('Forex candle timestamps are invalid');currentPrice=NaN;showCandleData();$('chartTitle').textContent=`${s} · ${it} · Forex`;$('lastUpdate').textContent='Forex candles loaded; requesting live bid/ask quote…';
}
async function loadForexStats(token){
 const s=symbol(),r=await fetch(`${FX_API}/${s}`,{cache:'no-store'});if(!r.ok)throw Error(`Forex quote HTTP ${r.status}`);const d=await r.json();if(token!==loadToken||symbol()!==s)return;
 const mid=Number(d.mid||((Number(d.bid)+Number(d.ask))/2)),pct=Number(d.dayDiffPercent),base=Number.isFinite(pct)&&mid>0?mid/(1+pct/100):NaN;
 apply24hStats({symbol:s,basePrice:base,changePct:pct,high:Number(d.high),low:Number(d.low),volume:0});
}
async function loadBinance(){const s=symbol(),it=interval();setPricePrecision(window.__marketFilters?.[s]||'0.001');const requestStart=Date.now();const [r,timeResponse]=await Promise.all([fetch(`${BINANCE}/fapi/v1/klines?symbol=${s}&interval=${it}&limit=500`,{cache:'no-store'}),fetch(`${BINANCE}/fapi/v1/time`,{cache:'no-store'}).catch(()=>null)]);const requestEnd=Date.now();if(timeResponse?.ok){try{const server=Number((await timeResponse.json()).serverTime);if(Number.isFinite(server))serverTimeOffset=server-((requestStart+requestEnd)/2)}catch(e){serverTimeOffset=0}}if(!r.ok)throw Error(`Binance candles HTTP ${r.status}`);const rows=await r.json();candles=rows.map(k=>({time:Math.floor(k[0]/1000),open:+k[1],high:+k[2],low:+k[3],close:+k[4],volume:+k[5]}));currentPrice=NaN;showCandleData();$('chartTitle').textContent=`${s} · ${it}`;$('lastUpdate').textContent='Historical candles loaded; requesting live ticker…';}
async function loadGold(){setPricePrecision('0.001');const it=interval(),now=Date.now(),r=await fetch(HL,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin:GOLD.coin,interval:intervalMap[it],startTime:now-500*intervalMs(it),endTime:now}})});if(!r.ok)throw Error(`Gold feed HTTP ${r.status}`);const rows=await r.json();if(!Array.isArray(rows)||rows.length<30)throw Error('Gold feed returned insufficient candle history');candles=rows.map(k=>({time:Math.floor(+k.t/1000),open:+k.o,high:+k.h,low:+k.l,close:+k.c,volume:+(k.v||0)}));currentPrice=NaN;showCandleData();$('chartTitle').textContent=`${GOLD.symbol} · ${it} · Gold spot reference`;$('lastUpdate').textContent='Gold candle history loaded; requesting live mid-price…'}
function intervalMs(it){return ({'1m':60000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000})[it]||300000}
async function pollLivePrice(){
 // REST is a recovery fallback only. WebSockets are the primary live feed.
 const s=symbol();
 try{
  if(s==='XAUUSD'){
   const r=await fetch(HL,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'allMids',dex:'xyz'})});
   if(!r.ok)throw Error('Hyperliquid xyz ticker HTTP '+r.status);
   const d=await r.json(),p=Number(d[GOLD.coin]??d['GOLD']);
   if(Number.isFinite(p)&&p>0){updateLivePrice(p,'Hyperliquid xyz mid-price');updateCandleFromTick(p,0,Date.now());$('lastUpdate').textContent='Gold xyz fallback quote · '+slTime()+' (UTC+05:30)'}
  }else if(isForex()) {
   const r=await fetch(`${FX_API}/${s}?allowStale=false`,{cache:'no-store'});if(!r.ok)throw Error('Forex quote HTTP '+r.status);const d=await r.json();const age=Number(d.quoteAgeSeconds||0),p=Number(d.mid||((Number(d.bid)+Number(d.ask))/2)),state=String(d.marketState||'open').toLowerCase();if(state==='closed'||d.stale||age>60){setStatus(false,`Forex feed · ${state} / stale quote; waiting for fresh prices`);$('lastUpdate').textContent=`${s}: quote is stale/market closed; simulated entries are paused.`;return;}if(Number.isFinite(p)&&p>0){updateLivePrice(p,'Forex live mid-price');updateCandleFromTick(p,Number(d.tickVolume||0),Date.parse(d.timestamp)||Date.now());$('lastUpdate').textContent=`${s} live mid · Bid ${fmtPrice(Number(d.bid))} / Ask ${fmtPrice(Number(d.ask))} · ${slTime()} UTC+05:30`;stats24h={symbol:s,basePrice:p/(1+(Number(d.dayDiffPercent)||0)/100),changePct:Number(d.dayDiffPercent),high:Number(d.high),low:Number(d.low),volume:0};apply24hStats(stats24h);setStatus(true,'Forex feed · live quote connected');}
  }else{
   const r=await fetch(`${BINANCE}/fapi/v1/ticker/price?symbol=${s}`,{cache:'no-store'});
   if(!r.ok)throw Error('Binance ticker HTTP '+r.status);
   const d=await r.json(),p=Number(d.price);
   if(Number.isFinite(p)&&p>0){updateLivePrice(p,'Binance REST fallback');updateCandleFromTick(p,0,Date.now());$('lastUpdate').textContent=s+' fallback quote · '+slTime()+' (UTC+05:30)'}
  }
 }catch(e){console.warn('Fallback ticker:',e.message);if(!isForex()&&!Number.isFinite(currentPrice)&&candles.length)updateLivePrice(candles.at(-1).close,'last candle fallback')}
}

function scheduleReconnect(){if(manualDisconnect||reconnectTimer)return;reconnectTimer=setTimeout(()=>{reconnectTimer=null;connectSocket()},3000)}
function connectSocket(){manualDisconnect=false;if(reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null}if(wsPingTimer){clearInterval(wsPingTimer);wsPingTimer=null}if(ws){try{ws.onclose=null;ws.close()}catch(e){}ws=null}if(isForex()){setStatus(true,'Forex feed · live REST quotes (auto-refresh)');return}if(isGold())connectGoldSocket();else connectBinanceSocket()}
function connectBinanceSocket(){
 const s=symbol().toLowerCase(),it=interval();
 ws=new WebSocket(`${BINANCE_WS}${s}@kline_${it}/${s}@aggTrade/${s}@ticker`);
 ws.onopen=()=>setStatus(true,'Binance Futures · live trades + live 24h ticker connected');
 ws.onmessage=ev=>{try{
  const packet=JSON.parse(ev.data),d=packet.data||packet;
  if(d.e==='kline'){const k=d.k,c={time:Math.floor(k.t/1000),open:+k.o,high:+k.h,low:+k.l,close:+k.c,volume:+k.v};mergeCandle(c)}
  else if(d.e==='aggTrade'){const price=+d.p;updateLivePrice(price,'Binance live aggregate trade',true);updateCandleFromTick(price,+d.q,+d.T);$('lastUpdate').textContent='Live trade tick · '+slTime()+' UTC+05:30'}
  else if(d.e==='24hrTicker'){
   const last=+d.c,pct=+d.P,base=+d.o;
   if(last>0){if(!Number.isFinite(currentPrice)||Date.now()-lastWsTickAt>700)updateLivePrice(last,'Binance 24h ticker',true);}
   stats24h={symbol:symbol(),basePrice:base,changePct:pct,high:+d.h,low:+d.l,volume:+d.q};
   $('change').textContent=(pct>=0?'+':'')+pct.toFixed(2)+'%';$('change').style.color=pct>=0?'#27d995':'#ff6577';$('high').textContent=fmtPrice(+d.h);$('low').textContent=fmtPrice(+d.l);$('volume').textContent=(+d.q).toLocaleString('en-US',{maximumFractionDigits:2});
  }
 }catch(e){console.warn('Binance stream message:',e)}};
 ws.onerror=()=>setStatus(false,'Binance WebSocket issue · reconnecting');
 ws.onclose=()=>{setStatus(false,'Binance feed disconnected · reconnecting');scheduleReconnect()};
}
function connectGoldSocket(){ws=new WebSocket(HL_WS);ws.onopen=()=>{wsPingTimer=setInterval(()=>{if(ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({method:'ping'}))},25000);ws.send(JSON.stringify({method:'subscribe',subscription:{type:'candle',coin:GOLD.coin,interval:intervalMap[interval()]}}));ws.send(JSON.stringify({method:'subscribe',subscription:{type:'trades',coin:GOLD.coin}}));ws.send(JSON.stringify({method:'subscribe',subscription:{type:'activeAssetCtx',coin:GOLD.coin}}));ws.send(JSON.stringify({method:'subscribe',subscription:{type:'allMids',dex:'xyz'}}));setStatus(true,'Gold · Hyperliquid xyz WebSocket connected')};ws.onmessage=ev=>{try{const m=JSON.parse(ev.data);if(m.channel==='candle'&&m.data){const k=m.data,c={time:Math.floor(+k.t/1000),open:+k.o,high:+k.h,low:+k.l,close:+k.c,volume:+(k.v||0)};mergeCandle(c)}else if(m.channel==='trades'&&Array.isArray(m.data)){for(const t of m.data){if(t.coin!==GOLD.coin)continue;const price=Number(t.px);updateLivePrice(price,'Hyperliquid last trade',true);updateCandleFromTick(price,Number(t.sz),Number(t.time)||Date.now());$('lastUpdate').textContent='Gold live trade · '+slTime()+' UTC+05:30'}}else if(m.channel==='activeAssetCtx'&&m.data?.coin===GOLD.coin){const ctx=m.data.ctx||{},p=Number(ctx.midPx||ctx.markPx);if(p>0&&Date.now()-lastWsTickAt>3000){updateLivePrice(p,'Hyperliquid Gold reference price',true);updateCandleFromTick(p,0,Date.now())}}else if(m.channel==='allMids'&&m.data?.mids){const p=Number(m.data.mids[GOLD.coin]);if(p>0&&Date.now()-lastWsTickAt>3000){updateLivePrice(p,'Hyperliquid xyz mid-price',true);updateCandleFromTick(p,0,Date.now())}}}catch(e){console.warn('Hyperliquid stream message:',e)}};ws.onerror=()=>setStatus(false,'Gold WebSocket issue · reconnecting');ws.onclose=()=>{if(wsPingTimer){clearInterval(wsPingTimer);wsPingTimer=null}setStatus(false,'Gold feed disconnected · reconnecting');scheduleReconnect()}}
function mergeCandle(c){
 const previous=candles.at(-1),isNew=!previous||c.time>previous.time;
 if(previous&&c.time<previous.time)return;
 if(previous&&c.time===previous.time){c={...c,high:Math.max(c.high,previous.high),low:Math.min(c.low,previous.low),volume:Math.max(c.volume||0,previous.volume||0)};candles[candles.length-1]=c}
 else{candles.push(c);if(candles.length>600)candles.shift()}
 candleSeries.update({time:c.time,open:c.open,high:c.high,low:c.low,close:c.close});
 volumeSeries.update({time:c.time,value:c.volume||0,color:c.close>=c.open?'#174d46':'#542b38'});
 if(indicatorUpdateTimer)clearTimeout(indicatorUpdateTimer);indicatorUpdateTimer=setTimeout(()=>{indicatorUpdateTimer=null;updateIndicators()},900);
 if(isNew&&candles.length>=70&&lockedSetup===null&&c.time!==lastAnalyzedCandleTime){lastAnalyzedCandleTime=c.time;calculateSetup(true)}
}
function finishPaperTrade(exitPrice,why){
 if(!lockedSetup||!lockedSetup.entered||tradeResultLocked||!Number.isFinite(exitPrice))return;
 tradeResultLocked=true;const side=lockedSetup.direction==='LONG'?1:-1,entry=lockedSetup.fillPrice,qty=isForexSymbol(lockedSetup.symbol)?lockedSetup.lotSize*100000:lockedSetup.lotSize,pnl=(exitPrice-entry)*qty*side,pct=entry>0?((exitPrice-entry)*side/entry)*100:0,currency=isForexSymbol(lockedSetup.symbol)?lockedSetup.symbol.slice(3):'USDT';
 $('tradeResult').textContent=(pnl>=0?'+':'')+fmt(pnl)+' '+currency;$('tradeResult').style.color=pnl>=0?'#27d995':'#ff6577';
 $('tradeResultDetails').textContent=`${why} · Entry ${fmtPrice(entry)} · Exit ${fmtPrice(exitPrice)} · ${pct>=0?'+':''}${pct.toFixed(3)}% gross · P/L in ${currency} before fees/slippage`;
 $('entryStatus').textContent='Trade completed';$('timerStatus').textContent='SL/TP1 reached. Recalculate for another setup.';$('setupStatus').textContent='Paper trade completed. Review the result before taking another trade.';lockedSetup=null;
}
function activatePaperTrade(price){
 const s=lockedSetup;if(!s||s.entered)return;
 s.entered=true;s.fillPrice=price;s.entry=price;const riskDist=Math.abs(price-s.stop);s.tps=[1,1.5,2].map(r=>s.direction==='LONG'?price+riskDist*r:price-riskDist*r);
 $('entryStatus').textContent='TRADE ACTIVE';$('timerStatus').textContent=`Entry filled at ${fmtPrice(price)} · waiting for SL or TP1`;$('tradeResult').textContent='In progress';$('tradeResultDetails').textContent=`Paper entry · ${s.lotSize} ${s.baseAsset} ${isForexSymbol(s.symbol)?'standard lots (100,000 units each)':'units'} · P/L excludes fees and slippage`;
 $('tp1').textContent=fmtPrice(s.tps[0]);$('tp2').textContent=fmtPrice(s.tps[1]);$('tp3').textContent=fmtPrice(s.tps[2]);clearLines();addLine(s.entry,'#27d995','FILLED ENTRY');addLine(s.stop,'#ff6577','SL');addLine(s.tps[0],'#55a9ff','TP1');addLine(s.tps[1],'#b18cff','TP2');addLine(s.tps[2],'#f4ca55','TP3');calcRisk(s.entry,s.stop);
}
function monitorPaperTrade(price,prev=NaN){
 const s=lockedSetup;if(!s||tradeResultLocked||!Number.isFinite(price))return;const long=s.direction==='LONG';
 if(!s.entered){
  if((long&&price<=s.stop)||(!long&&price>=s.stop)){$('entryStatus').textContent='SETUP INVALIDATED';$('timerStatus').textContent='Price reached the stop level before entry. Recalculate; no trade was opened.';$('signal').textContent='WAIT';$('signal').className='pill wait';lockedSetup=null;clearLines();return;}
  const target=s.entryMode==='exact'?s.plannedEntry:null;
  const tolerance=Math.max(priceTick/2,target*0.000001);
  const touched=s.entryMode==='exact'?(Math.abs(price-target)<=tolerance):(price>=s.entryLow&&price<=s.entryHigh);
  const crossed=Number.isFinite(prev)&&(s.entryMode==='exact'?((prev<target&&price>=target)||(prev>target&&price<=target)):(Math.min(prev,price)<=s.entryHigh&&Math.max(prev,price)>=s.entryLow));
  if(touched||crossed){let fill;if(s.entryMode==='exact')fill=target;else if(price>=s.entryLow&&price<=s.entryHigh)fill=price;else fill=prev< s.entryLow?s.entryLow:s.entryHigh;activatePaperTrade(fill);}
  else {const waiting=long?(price>s.entryHigh?'Price above entry zone':price<s.entryLow?'Waiting for pullback':'Inside entry zone'):(price<s.entryLow?'Price below entry zone':price>s.entryHigh?'Waiting for pullback':'Inside entry zone');$('entryStatus').textContent='WAITING FOR ENTRY';$('timerStatus').textContent=waiting+' · no trade is active';}
  return;
 }
 if(long&&price<=s.stop)return finishPaperTrade(s.stop,'Stop loss reached');if(!long&&price>=s.stop)return finishPaperTrade(s.stop,'Stop loss reached');if(long&&price>=s.tps[0])return finishPaperTrade(s.tps[0],'Take profit 1 reached');if(!long&&price<=s.tps[0])return finishPaperTrade(s.tps[0],'Take profit 1 reached');
}
function calculateSetup(isAutomatic=false){
 if(candles.length<70){$('setupStatus').textContent='Not enough candle history yet. Wait for data to load.';return}
 const cs=candles.slice(0,-1),closes=cs.map(c=>c.close),last=cs.at(-1),e9=ema(closes,9),e21=ema(closes,21),e50=ema(closes,50),rv=rsi(closes),mv=macd(closes),av=atr(cs);
 if(!(av>0&&Number.isFinite(rv))){$('setupStatus').textContent='Unable to calculate indicators for this market.';return}
 const bull=e9.at(-1)>e21.at(-1)&&e21.at(-1)>e50.at(-1),bear=e9.at(-1)<e21.at(-1)&&e21.at(-1)<e50.at(-1),avgVol=cs.slice(-21,-1).reduce((x,c)=>x+(c.volume||0),0)/20;
 const candleRange=last.high-last.low,body=Math.abs(last.close-last.open),bodyRatio=candleRange>0?body/candleRange:0;
 const checks=[['EMA trend',bull||bear,bull?'Bullish alignment':bear?'Bearish alignment':'Mixed EMA trend'],['RSI momentum',(rv>50&&rv<68)||(rv<50&&rv>32),`RSI ${rv.toFixed(1)}`],['MACD momentum',bull?mv>0:bear?mv<0:false,mv>0?'Positive':mv<0?'Negative':'Flat'],['Price vs EMA21',(bull&&last.close>e21.at(-1))||(bear&&last.close<e21.at(-1)),'Closed candle position'],['Volume activity',avgVol>0&&last.volume>avgVol*0.8,'Volume vs average'],['Candle strength',bodyRatio>=0.35,`Body ${(bodyRatio*100).toFixed(0)}% of range`]];
 const pass=checks.filter(x=>x[1]).length;$('confidence').textContent=`${pass}/6 conditions`;$('checks').innerHTML=checks.map(c=>`<div class="check ${c[1]?'pass':''}">${c[0]} · ${c[2]}</div>`).join('');
 let dir='WAIT';if(bull&&rv>52&&rv<68&&mv>0&&last.close>e21.at(-1)&&bodyRatio>=0.35&&pass>=5)dir='LONG';if(bear&&rv<48&&rv>32&&mv<0&&last.close<e21.at(-1)&&bodyRatio>=0.35&&pass>=5)dir='SHORT';
 if(dir==='WAIT'){if(!isAutomatic)clearSetup('No strong confirmed setup on the last completed candle. Wait; do not force a trade.');else{$('signal').textContent='WAIT';$('signal').className='pill wait';$('setupStatus').textContent='Auto-analysis: filters did not confirm a high-confluence setup. Waiting for the next completed candle.';}return}
 const e=e21.at(-1);let entryLow,entryHigh,entry,stop;
 if(dir==='LONG'){entryLow=Math.max(last.low,e-0.12*av);entryHigh=Math.min(last.close,e+0.04*av);if(entryLow>entryHigh)[entryLow,entryHigh]=[Math.min(e,last.close)-0.04*av,Math.max(e,last.close)];entry=(entryLow+entryHigh)/2;const recentLow=Math.min(...cs.slice(-8).map(c=>c.low));stop=Math.min(recentLow-0.12*av,entryLow-0.65*av)}
 else{entryLow=Math.max(last.close,e-0.04*av);entryHigh=Math.min(last.high,e+0.12*av);if(entryLow>entryHigh)[entryLow,entryHigh]=[Math.min(e,last.close),Math.max(e,last.close)+0.04*av];entry=(entryLow+entryHigh)/2;const recentHigh=Math.max(...cs.slice(-8).map(c=>c.high));stop=Math.max(recentHigh+0.12*av,entryHigh+0.65*av)}
 entryLow=Math.floor(entryLow/priceTick)*priceTick;entryHigh=Math.ceil(entryHigh/priceTick)*priceTick;entry=Math.round(((entryLow+entryHigh)/2)/priceTick)*priceTick;const riskDist=Math.abs(entry-stop);
 if(!(riskDist>0&&Number.isFinite(riskDist))){clearSetup('Could not calculate valid risk levels.');return}
 const mode=$('entryMode').value,lotSize=Number($('lotSize').value)||0.01,baseAsset=isForexSymbol(symbol())?symbol().slice(0,3):(symbol()==='XAUUSD'?'XAU':symbol().replace('USDT',''));
 lockedSetup={symbol:symbol(),interval:interval(),direction:dir,entryLow,entryHigh,entry,plannedEntry:entry,stop,tps:[1,1.5,2].map(n=>dir==='LONG'?entry+riskDist*n:entry-riskDist*n),createdAt:Date.now(),referencePrice:currentPrice,entered:false,entryMode:mode,lotSize,baseAsset};
 tradeResultLocked=false;$('tradeResult').textContent='Waiting';$('tradeResult').style.color='';$('tradeResultDetails').textContent=`No simulated position until price reaches the ${mode==='exact'?'exact entry':'entry zone'}.`;
 clearLines();$('signal').textContent=dir;$('signal').className='pill '+(dir==='LONG'?'long':'short');$('entry').textContent=mode==='exact'?fmtPrice(entry):`${fmtPrice(entryLow)} – ${fmtPrice(entryHigh)}`;$('sl').textContent=fmtPrice(stop);$('tp1').textContent=fmtPrice(lockedSetup.tps[0]);$('tp2').textContent=fmtPrice(lockedSetup.tps[1]);$('tp3').textContent=fmtPrice(lockedSetup.tps[2]);$('rr').textContent='1 : 1.0';$('entryStatus').textContent='WAITING FOR ENTRY';$('timerStatus').textContent='Trade is not active. Waiting for live price to reach the entry condition.';
 $('reason').textContent=`${dir} bias from completed candles. The plan is locked; no trade starts until price touches ${mode==='exact'?'the exact midpoint':'the entry zone'}.`;$('setupStatus').textContent=`Setup locked at ${slTime()} UTC+05:30. Waiting for entry; SL/TP levels will remain fixed until filled or recalculated.`;
 addLine(entry,'#27d995','ENTRY');addLine(stop,'#ff6577','SL');addLine(lockedSetup.tps[0],'#55a9ff','TP1');addLine(lockedSetup.tps[1],'#b18cff','TP2');addLine(lockedSetup.tps[2],'#f4ca55','TP3');calcRisk(entry,stop);
 if(Number.isFinite(currentPrice))monitorPaperTrade(currentPrice,previousLivePrice);
}
function calcRisk(entry=lockedSetup?.entry,stop=lockedSetup?.stop){
 const bal=+$('balance').value,lot=Number(lockedSetup?.lotSize??$('lotSize')?.value)||0.01;
 if(!(bal>0&&Number.isFinite(entry)&&Number.isFinite(stop)&&Math.abs(entry-stop)>0)){$('riskAmount').textContent='—';$('position').textContent='—';$('quantity').textContent='—';return}
 const fx=isForexSymbol(lockedSetup?.symbol||symbol()),units=fx?lot*100000:lot,quote=fx?(lockedSetup?.symbol||symbol()).slice(3):'USDT',loss=units*Math.abs(entry-stop),notional=units*entry,lossPct=(!fx&&bal>0)?loss/bal*100:NaN;$('riskAmount').textContent=fmt(loss)+' '+quote+(Number.isFinite(lossPct)?' ('+lossPct.toFixed(2)+'% capital)':' (quote-currency estimate)')+' at SL';$('position').textContent=fmt(notional)+' '+quote+' notional';$('quantity').textContent=fmt(units)+' base units ('+lot.toFixed(2)+' lots)';
}
async function start(){
 drawings=[];drawingDraft=null;renderDrawings();
 const token=++loadToken,s=symbol();
 lastWsTickAt=0;lastAnalyzedCandleTime=0;previousLivePrice=NaN;
 setStatus(false,'Loading '+s+' market data…');
 clearSetup('Market/timeframe changed. Calculate a new setup.');
 clearMarketStats();
 if(pricePoll){clearInterval(pricePoll);pricePoll=null}if(statsRefreshTimer){clearInterval(statsRefreshTimer);statsRefreshTimer=null}
 if(reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null}
 if(wsPingTimer){clearInterval(wsPingTimer);wsPingTimer=null}
 if(ws){try{ws.onclose=null;ws.close()}catch(e){}ws=null}
 $('lastUpdate').textContent='Loading fresh '+s+' data…';
 try{
  if(s==='XAUUSD'){
   serverTimeOffset=0;
   await loadGold();if(token!==loadToken)return;
   await Promise.allSettled([loadGold24hStats(token)]);
  }else if(isForex()){
   await loadForex();if(token!==loadToken)return;
   await Promise.allSettled([loadForexStats(token)]);
  }else{
   await loadBinance();if(token!==loadToken)return;
   await Promise.allSettled([loadBinance24hStats(token)]);
  }
  if(token!==loadToken)return;
  await pollLivePrice();if(token!==loadToken)return;
  connectSocket();calculateSetup(true);pricePoll=setInterval(()=>{if(token===loadToken&&Date.now()-lastWsTickAt>1800)pollLivePrice()},1500);if(s==='XAUUSD')statsRefreshTimer=setInterval(()=>{if(token===loadToken)loadGold24hStats(token).catch(e=>console.warn('Gold stats refresh:',e.message))},60000);else if(isForex())statsRefreshTimer=setInterval(()=>{if(token===loadToken)loadForexStats(token).catch(e=>console.warn('Forex stats refresh:',e.message))},30000);
 }catch(e){if(token!==loadToken)return;setStatus(false,'Market data error');$('lastUpdate').textContent='Market data error: '+e.message;console.error(e)}
}
function resetChartView(){
 if(!chart)return;
 chart.timeScale().fitContent();
 renderDrawings();
 chart.priceScale('right').applyOptions({autoScale:true});
}

function chooseSearchMarket(){let q=$('marketSearch').value.trim().toUpperCase().replace(/[\s\/_-]+/g,'');if(!q)return;if(q==='GPUSD')q='GBPUSD';if(q==='XAU'||q==='GOLD'||q==='XAUUSD'){ $('symbol').value='XAUUSD';$('marketSearch').value='XAUUSD';start();return}const all=[...forexMarketList,...marketList];const exact=all.find(s=>s===q);if(exact){$('symbol').value=exact;$('marketSearch').value=exact;start();return}const match=all.find(s=>s.startsWith(q));if(match){$('symbol').value=match;$('marketSearch').value=match;start()}else{$('lastUpdate').textContent=`${q} is not in the available Forex or Binance market list. Try EURUSD, GBPUSD, USDJPY, AUDCAD or BTCUSDT.`}}
$('symbol').addEventListener('change',()=>{$('marketSearch').value=symbol();start()});$('interval').addEventListener('change',start);$('refresh').addEventListener('click',calculateSetup);$('resetChart').addEventListener('click',resetChartView);$('balance').addEventListener('input',()=>calcRisk());$('lotSize').addEventListener('change',()=>{if(lockedSetup&&!lockedSetup.entered)lockedSetup.lotSize=Number($('lotSize').value)||0.01;calcRisk()});$('entryMode').addEventListener('change',()=>{if(lockedSetup&&!lockedSetup.entered){calculateSetup(false)}});$('marketSearch').addEventListener('change',chooseSearchMarket);$('marketSearch').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();chooseSearchMarket()}});
initChart();startCandleCountdown();updateSriLankaClock();setInterval(updateSriLankaClock,1000);loadBinanceMarkets().then(()=>{if(!$('marketSearch').value)$('marketSearch').value='BTCUSDT';start()});
