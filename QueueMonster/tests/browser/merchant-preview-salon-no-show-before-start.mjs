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
 for(const [width,height] of [[390,844],[1366,768]].filter(([w])=>!process.env.QM_WIDTH||String(w)===process.env.QM_WIDTH)){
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
   const page=await context.newPage();page.setDefaultTimeout(30000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.install({time:new Date("2026-12-20T05:40:00Z")});

   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=salon'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');




   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const confirmed=detail.getByRole("heading",{name:"預約成功",exact:true});
   const absent=detail.getByRole("heading",{name:"本次預約未到",exact:true});
   const record=number=>staff.locator("article.staff-record").filter({has:staff.locator('input[data-status-kind="reservation"]'),hasText:"預約 "+number});
   const card=record("P003"),other=record("P002");
   const input=(row,value)=>row.locator('input[data-status-kind="reservation"][value="'+value+'"]');
   const status=(row,value)=>input(row,value).locator("..");
   const open=async row=>{await row.waitFor({state:"attached"});if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();};
   const set=async(row,value)=>{await open(row);await status(row,value).click();};
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};

   const day=guest.locator("#customer-day");
   await day.fill("2026-12-20");
   await guest.locator('[data-slot="14:00"]').click();
   await guest.locator('[data-act="book"]').click();
   await guest.locator('[data-act="book-final"]').click();
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await confirmed.waitFor();
   await open(card);
   const start=Date.parse("2026-12-20T06:00:00Z");
   const time=()=>page.evaluate(()=>Date.now());
   await page.clock.fastForward(start-60000-await time()); // Virtual Taipei 13:59, before the start.
   const noShow=input(card,"NO_SHOW"),row=status(card,"NO_SHOW");
   const helper=card.locator('[data-trial-salon-no-show-until]');
   if(baseline){
    assert.ok(await noShow.isEnabled(),"old same-day no-show control is enabled before the booked start");
    await shot(row,"before-start");
    await set(card,"NO_SHOW");
    await absent.waitFor();await shot(absent,"guest-before-start");
    await set(card,"CONFIRMED");await confirmed.waitFor();await open(card);
   }else{
    assert.ok(await noShow.isDisabled(),"the staff action must not be possible before appointment starts");
    await helper.getByText(/14:00.*未到/).waitFor();
    await shot(helper,"before-start");await shot(confirmed,"guest-before-start");
    assert.ok(await input(card,"CANCELLED").isEnabled(),"normal staff cancellation stays available");
    assert.ok(await input(card,"CHECKED_IN").isEnabled(),"an early-arriving guest can still be checked in");
   }
   const staffDraft=staff.locator("#staff-booking-search");
   await staffDraft.fill("未送出的櫃台搜尋");
   await staffDraft.focus();
   assert.ok(await time()<start,"early path really occurred before the fixture starts");
   await page.clock.fastForward(Math.max(1,start+10-await time())); // Virtual Taipei just after 14:00.
   await confirmed.waitFor();
   await card.locator('input[data-status-kind="reservation"][value="NO_SHOW"]:enabled').waitFor({state:"attached"});
   assert.equal(await staffDraft.inputValue(),"未送出的櫃台搜尋");
   assert.ok(await staffDraft.evaluate(el=>el===document.activeElement),"timing update should not disturb staff typing");
   await shot(row,"at-start");
   await set(card,"NO_SHOW");await absent.waitFor();
   await shot(absent,"guest-after-click");
   assert.ok(await input(other,"CONFIRMED").isChecked(),"another booking in the same time is unchanged");
   await open(card);assert.ok(await noShow.isChecked());
   await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   const history=guest.locator('[data-act="open-cross-booking"]');
   assert.equal(await history.filter({hasText:"P002"}).count(),0,"the other guest isn't in my history");
   await history.filter({hasText:"P003"}).click();
   await absent.waitFor();
   const historyPanel=staff.locator("details").filter({has:staff.locator("#historical-booking-results")});
   if(!await historyPanel.locator("#historical-booking-search").isVisible())await historyPanel.locator(":scope > summary").click();
   await historyPanel.locator("#historical-booking-search").fill("P003");
   await historyPanel.getByRole("button",{name:"查詢試用歷史",exact:true}).click();
   const result=historyPanel.locator("#historical-booking-results");
   assert.match(await result.innerText(),/P003/);assert.match(await result.innerText(),/未到/);
   await set(card,"CONFIRMED");await confirmed.waitFor();
   await set(card,"CHECKED_IN");await detail.getByRole("heading",{name:"已完成報到",exact:true}).waitFor();
   await set(card,"COMPLETED");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   assert.ok(await input(other,"CONFIRMED").isChecked());
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,booking:"P003 14:00",earlyNoShow:baseline,enabledAtStartWithoutRefresh:true,otherBookingUntouched:true,staffAndCustomerHistoryMatched:true,correctionAndCompletion:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Do not mark a same-day salon trial booking as no-show before its start");
