import assert from "node:assert/strict";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

// The live route only permits public, static GETs; isolated builds block remote services.
const dist=process.argv[2], live=dist==="live";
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
   const page=await context.newPage();page.setDefaultTimeout(45000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-19T01:45:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=salon'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const search=staff.locator("#staff-booking-search"),date=staff.locator("#staff-booking-date"),status=staff.locator("#staff-booking-status");
   const apply=staff.locator('[data-act="apply-booking-filter"]'),clear=staff.locator('[data-act="clear-booking-filter"]');
   const draftBox=staff.locator("article, section, .card").filter({has:search}).last();
   const open=staff.getByText(/^待處理預約（/).first();
   const card=(number)=>staff.locator("article.staff-record").filter({hasText:new RegExp("預約 "+number+"(?:\\b|\\s)")});
   const count=async()=>{await open.waitFor({state:"attached"});return open.innerText()};
   const snapshot=async()=>[await search.inputValue(),await date.inputValue(),await status.inputValue()];
   const hint=staff.locator("#staff-booking-filter-draft");
   const baseline=process.env.QM_BASELINE==="1";
   const want=["月光測試","today","CONFIRMED"];
   const click=(role,act)=>role.locator('[data-act="'+act+'"]').filter({visible:true}).first().click();
   const shot=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   await search.fill(want[0]);await date.selectOption(want[1]);await status.selectOption(want[2]);
   assert.deepEqual(await snapshot(),want);
   await guest.locator("#customer-day").fill("2026-12-19");
   await guest.locator("#customer-book-name").fill(want[0]);
   await guest.locator('[data-slot="14:00"]').click();
   await click(guest,"book");await click(guest,"book-final");
   const detail=guest.locator('[data-customer-detail="reservation"]');
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   assert.match(await count(),/3 \/ 3/,"unapplied draft must not filter the incoming reservation");
   const after=await snapshot();
   await shot(draftBox,"after-guest-booking");
   if(!baseline)await hint.waitFor({state:"visible"});
   assert.deepEqual(after,baseline?["","all","all"]:want);
   await apply.click();
   assert.match(await count(),baseline?/3 \/ 3/:/1 \/ 3/);
   if(!baseline)await hint.waitFor({state:"hidden"});
   if(baseline){await search.fill(want[0]);await date.selectOption(want[1]);await status.selectOption(want[2]);await apply.click();}
   assert.match(await count(),/1 \/ 3/);
   const p003=card("P003");await p003.waitFor({state:"attached"});if(!await p003.isVisible()&&await open.evaluate(el=>el.tagName==="SUMMARY"))await open.click();
   await shot(p003,"staff-sees-p003");await shot(detail,"customer-p003");
   await p003.locator("label").filter({has:staff.locator('input[value="COMPLETED"]')}).click();
   await detail.getByText("已完成",{exact:true}).first().waitFor();
   assert.match(await count(),/0 \/ 2/,"applied confirmed filter must exclude completed item");
   await clear.click();assert.deepEqual(await snapshot(),["","all","all"]);assert.match(await count(),/2 \/ 2/);
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,baseline,after,filtered:"1 / 3",status:"COMPLETED",cleared:"2 / 2"}));
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,'Salon merchant booking filters during live customer update');
