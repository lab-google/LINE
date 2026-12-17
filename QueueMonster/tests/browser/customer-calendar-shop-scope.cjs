const { chromium }=require('../../../.github/frontend/node_modules/playwright'),fs=require('node:fs'),assert=require('node:assert/strict'),cp=require('node:child_process');
const name='QueueMonster/saas/app/calendar-export.js';
const raw=process.env.BASELINE?cp.execFileSync('git',['show','HEAD:'+name],{encoding:'utf8'}):fs.readFileSync(name,'utf8');
const source=raw.replace(/^import .*;\s*$/gm,'').replace(/^export /gm,'');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:['--no-sandbox']});
 try{for(const width of [390,1366]){
  const page=await b.newPage({viewport:{width,height:750},acceptDownloads:true});
  await page.setContent('<meta name="viewport" content="width=device-width"><main style="font:18px sans-serif;padding:24px"><h1>我的預約</h1><p>測試門市</p><button id="download">加入行事曆（ICS）</button><p role="status"></p></main>');
  await page.evaluate(source=>{
   const record={id:'12345678-1234-4123-8123-123456789abc',day:'2026-12-17',time:'19:30',party:2,number:'測3',status:'CONFIRMED'};
   const customerState={customer:{tenant:{slug:'original',name:'原門市'},my_reservations:[record]}};
   const lineState={lineLinkStatus:'linked'},routeState={view:'customer',slug:'original'};
   const status=document.querySelector('[role="status"]');
   let downloaded=0;
   window.qa=(slug,state='CONFIRMED')=>{routeState.slug=slug;record.status=state;status.textContent='';};
   window.n=()=>downloaded;
   document.addEventListener('click',event=>{if(event.target instanceof HTMLAnchorElement)downloaded++});
   const showActionFeedback=(msg,kind)=>{status.textContent=msg;status.style.color=kind==='error'?'#9c1b1b':'#075d28'};
   const run=new Function('customerState','lineState','routeState','showActionFeedback',source+'\nreturn downloadReservationIcs;')(customerState,lineState,routeState,showActionFeedback);
   document.getElementById('download').onclick=()=>run(record.id);
  },source);
  const button=page.locator('#download'),status=page.getByRole('status');
  await page.evaluate(()=>window.qa('new-shop'));await button.click();
  let n=await page.evaluate(()=>window.n());assert.equal(n,process.env.BASELINE?1:0);
  assert.match(await status.innerText(),process.env.BASELINE?/已產生/:/門市已切換/);
  if(!process.env.BASELINE&&process.env.CALENDAR_SHOP_EVIDENCE)await page.screenshot({path:process.env.CALENDAR_SHOP_EVIDENCE+'-'+width+'.png'});
  await page.evaluate(()=>window.qa('original','CANCELLED'));await button.click();assert.equal(await page.evaluate(()=>window.n()),n);
  await page.evaluate(()=>window.qa('original'));const [file]=await Promise.all([page.waitForEvent('download'),button.click()]);
  assert.match(file.suggestedFilename(),/^LINE_booking_2026-12-17_12345678\.ics$/);
  assert.match(fs.readFileSync(await file.path(),'utf8'),/SUMMARY:原門市 預約/);
  console.log(width,{oldDownloadEscaped:n===1,validDownload:true});await page.close();
 }}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
