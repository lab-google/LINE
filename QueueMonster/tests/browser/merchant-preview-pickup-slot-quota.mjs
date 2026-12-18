import assert from "node:assert/strict";
import {acceptPreviewPickupConfirmations} from "./accept-preview-pickup-confirmations.mjs";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

// Run against the actual static release build; block all remote services.
const dist=process.argv[2], live=dist==="live", current=live&&process.env.QM_CURRENT==="1";
if(!dist)throw Error("Pass the output directory of build-line-saas.mjs or live.");
const origin=live?"https://lab-google.github.io":"https://preview-fixture.invalid";
const root=path.resolve(live?".":dist), siteBase=live?"/LINE/booking/":"/";

const browser=await chromium.launch({...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{}),...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
const failures=[];
try{
 for(const [width,height] of [[390,844],[1366,768]]){
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:"block"});
  try{
   await context.route("**/*",async route=>{
    if(live){
     const u=new URL(route.request().url());
     if(route.request().method()!=="GET")return route.abort();
     // Public release requires the JS module graph from its static CDN, not its database.
     if(u.origin==="https://cdn.jsdelivr.net"&&u.pathname.startsWith("/npm/")&&route.request().resourceType()==="script")return route.continue();
     if(u.origin!==origin||!u.pathname.startsWith(siteBase))return route.abort();
     return route.continue();
    }
    const u=new URL(route.request().url());
    if(u.href==="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm")
     return route.fulfill({contentType:"text/javascript",headers:{"access-control-allow-origin":"*"},body:'export const createClient=()=>({rpc:()=>{throw Error("unexpected remote read")}})'});
    const file=path.resolve(root,"."+u.pathname);
    if(u.origin!==origin||!file.startsWith(root+path.sep))return route.abort();
    try{
     const body=await readFile(file),type={".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml"}[path.extname(file)];
     return route.fulfill({contentType:type||"application/octet-stream",body});
    }catch{return route.abort()}
   });
   const page=await context.newPage();acceptPreviewPickupConfirmations(page);page.setDefaultTimeout(9000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=breakfast'+(live?'&qa='+Date.now():''),{waitUntil:live?'commit':'domcontentloaded',timeout:40000});
   await page.locator('meta[name="line-saas-build"]').waitFor({state:'attached'});
   const build=process.env.QM_EXPECTED_BUILD;
   if(build)assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),build);
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');
   const nav=guest.getByRole('button',{name:'線上點餐',exact:true});
   const detail=guest.locator('[data-customer-detail="order"]'),slot=guest.locator('#pickup-slot');
   const open=slot.locator('option[value="09:00"]:not(:disabled)');
   const evidence=process.env.EVIDENCE_PREFIX;
   const shot=async(locator,name)=>{if(evidence)await locator.screenshot({path:evidence+name+'-'+width+'.png'})};
   const menu=async()=>{
    await nav.click();await guest.locator('[data-act="pickup-method"][data-value="scheduled"]').click();
    await slot.waitFor();
   };
   const submit=async code=>{
    await slot.selectOption('09:00');
    await guest.getByRole('button',{name:'增加 招牌蛋餅',exact:true}).click();
    await guest.locator('[data-act="pickup-review"]').click();
    await guest.locator('[data-act="pickup-submit"]').click();
    await detail.getByText('訂單編號 '+code,{exact:true}).waitFor();
   };
   const row=code=>staff.locator('.inset').filter({has:staff.getByText(code,{exact:true})}).filter({visible:true}).first();
   const history=code=>staff.locator('.pickup-history-panel .inset').filter({has:staff.getByText(code,{exact:true})});
   const counts=[];
   for(let i=3;i<=12;i++){
    await menu();counts.push(Number((await open.innerText()).match(/可接 (\d+) 單/)[1]));
    await submit('B'+String(i).padStart(3,'0'));
   }
   await menu();
   if(await open.count()){
    await slot.selectOption('09:00');await shot(slot.locator('xpath=../..'),'eleventh-still-selectable');
    await submit('B013');await shot(detail,'eleventh-incorrectly-confirmed');
    await row('B013').waitFor({timeout:21000});await shot(row('B013'),'eleventh-received-by-merchant');
    throw Error('11th order incorrectly accepted; capacity displayed '+counts.join(','));
   }
   assert.deepEqual(counts,[10,9,8,7,6,5,4,3,2,1]);
   const selectedGhost=slot.locator('option[value="09:00"][disabled]');
   assert.match(await selectedGhost.innerText(),/目前無法接新單/);
   assert.match(await slot.locator('option[value="10:00"]').innerText(),/可接 10 單/);
   await shot(slot.locator('xpath=../..'),'customer-slot-full');
   await row('B012').waitFor({timeout:21000});
   assert.equal(await history('B013').count(),0);
   await row('B003').getByRole('button',{name:'取消訂單',exact:true}).click();
   await history('B003').getByText('店家已取消訂單',{exact:true}).waitFor();
   await open.waitFor({state:'attached'});await slot.selectOption('09:00');
   assert.match(await open.innerText(),/可接 1 單/);
   await shot(slot.locator('xpath=../..'),'customer-one-reopened');
   await submit('B013');
   const revive=history('B003').getByRole('button',{name:'接單',exact:true});
   assert.equal(await revive.isDisabled(),true);
   await shot(history('B003'),'merchant-restore-blocked');
   await row('B013').waitFor({timeout:21000});
   await shot(row('B013'),'merchant-replacement-receipt');
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,counts,eleventhBlocked:true,cancelReopensOne:true,restoringAtCapacityBlocked:true}));
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,'Breakfast trial per-slot capacity failed');
