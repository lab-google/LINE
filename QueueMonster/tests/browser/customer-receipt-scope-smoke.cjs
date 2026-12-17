const {chromium}=require('../../../.github/frontend/node_modules/playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),cp=require('node:child_process');
const old=!!process.env.BASELINE;
const read=f=>old?cp.execFileSync('git',['show','HEAD:'+f],{encoding:'utf8'}):fs.readFileSync(f,'utf8');
const readMod=f=>read('QueueMonster/saas/app/'+f);
const src=readMod('customer-records.js').split('export function closeBookingReceipt')[1];
const actions=readMod('actions/booking-record-actions.js');
const print=(actions.split('\n').find(l=>l.includes('if(a==="receipt-print")')));
const render=readMod('staff-layout.js').match(/^export function render\(\)\{([^\n]+)\}/m)[1];
const start=readMod('startup.js').split('export function initializeStartup(){')[1].split('  // No network timers')[0];
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN,args:['--no-sandbox']});
try{for(const width of [390,1366]){
 const page=await browser.newPage({viewport:{width,height:800}});
 await page.setContent('<meta name="viewport" content="width=device-width"><main style="font:16px sans-serif;padding:20px"><h1>我的預約</h1><button id="open">查看預約憑證</button><button id="forged">舊列印按鈕</button><p role="status"></p><div id="root"></div></main>');
 await page.evaluate(({src,print,render,start})=>{
  const authState={session:{user:{id:"test-owner"}}},lineState={lineLinkStatus:"linked"};
  const routeState={view:"customer",slug:"qa-shop",customerTab:"mine",$:id=>document.getElementById(id)};
  const bookingState={},queueState={};
  const customerState={customer:{tenant:{slug:"qa-shop",name:"測試門市"},my_reservations:[{id:"test-receipt",number:"TEST-1",name:"測試人員",phone:"0900000000",status:"CONFIRMED",party:2}]}};
  const feedback=document.querySelector('[role="status"]');
  const showActionFeedback=msg=>feedback.textContent=msg;
  const names=["authState","lineState","routeState","customerState","showActionFeedback","esc","formatTaipeiCreated","jsStatus","selectedItemNames","btn","head","message","customerRender","customerHistoryDialog","enhanceStaffUI","enhanceSettingsHints","scheduleQueueHoldRefresh","syncPickupCancellationClock","bookingState","queueState","resetQueueProgress","load"];
  const values=[authState,lineState,routeState,customerState,showActionFeedback,String,String,String,()=>[],(title,a)=>'<button data-act="'+a+'">'+title+'</button>',()=>{},()=>"",()=>"",()=>"",()=>{},()=>{},()=>{},()=>{},bookingState,queueState,()=>{},async()=>{}];
  const f=new Function(...names,("function closeBookingReceipt"+src).replace(/export function/g,"function")+"\nfunction click(a,b){"+print+"}\n function render(){"+render+"}\n function initialize(){"+start+"}\nreturn {openBookingReceipt,click,render,initialize}")( ...values);
  let n=0;window.print=()=>{n++;};
  window.statusQA={writes:()=>n,setActor(id){authState.session.user.id=id;},setTab(tab){routeState.customerTab=tab;},render:f.render};
  f.initialize();routeState.$("open").onclick=()=>f.openBookingReceipt("test-receipt");
  routeState.$("forged").onclick=e=>f.click("receipt-print",e.currentTarget);
  document.body.addEventListener("click",e=>{if(e.target?.dataset.act==="receipt-print")f.click("receipt-print",e.target)});
 },{src,print,render,start});
 const overlay=page.getByRole('dialog',{name:'預約憑證'}),open=page.getByRole('button',{name:'查看預約憑證'});
 const prints=()=>page.evaluate(()=>statusQA.writes());
 await open.click();
 await overlay.getByRole('button',{name:'列印／儲存 PDF'}).click();assert.equal(await prints(),1);
 await page.getByRole('button',{name:'舊列印按鈕'}).click();assert.equal(await prints(),old?2:1);
 await page.evaluate(()=>{statusQA.setActor("other");statusQA.render()});assert.equal(await overlay.isVisible(),old);
 await open.click();await page.evaluate(()=>{statusQA.setTab("home");window.dispatchEvent(new Event("beforeprint"))});
 assert.equal(await overlay.isVisible(),old);
 await open.click();await page.evaluate(()=>statusQA.setActor("different"));
 await overlay.getByRole('button',{name:'列印／儲存 PDF'}).click();
 assert.equal(await overlay.isVisible(),old);assert.equal(await prints(),old?3:1);
 if(!old){await page.getByRole('status').filter({hasText:"請在原門市重新開啟"}).waitFor();if(process.env.EVIDENCE_PREFIX)await page.screenshot({path:process.env.EVIDENCE_PREFIX+width+'.png'});}
 console.log(width,old?'old stale receipt printed':'5/5 correct scope outcomes');
 await page.close();
}}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
