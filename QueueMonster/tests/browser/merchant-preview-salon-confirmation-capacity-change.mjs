import assert from "node:assert/strict";
import {acceptPreviewSalonCancellations} from "./accept-preview-salon-cancellations.mjs";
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
   const page=await context.newPage();acceptPreviewSalonCancellations(page);page.setDefaultTimeout(30000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-19T01:00:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=salon'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const day=guest.locator("#customer-day"),party=guest.locator("#customer-party"),name=guest.locator("#customer-book-name");
   const choice=guest.locator('[data-slot="14:00"]'),cut=guest.locator('input[data-menu-choice="booking"][value="cut"]');
   const review=guest.locator('[data-act="book"]'),final=guest.locator('[data-act="book-final"]');
   const confirmation=guest.getByRole("group",{name:"預約二次確認"}),detail=guest.locator('[data-customer-detail="reservation"]');
   const row=code=>staff.locator("article.staff-record").filter({hasText:"預約 "+code});
   const warning=guest.locator("[data-trial-booking-error]");
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const set=async(code,status)=>{
    const r=row(code);await r.waitFor({state:"attached"});
    if(!await r.isVisible())await r.locator("xpath=ancestor::details[1]/summary").click();
    await r.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+status+'"]')}).click();
    await r.locator('input[data-status-kind="reservation"][value="'+status+'"]:checked').waitFor({state:"attached"});
   };
   await set("P002","CANCELLED");
   await day.fill("2026-12-19");await name.fill("匿名名額核對");await party.fill("2");await cut.check();
   await choice.getByText("剩 3 位",{exact:true}).waitFor();await choice.click();await review.click();
   await confirmation.getByText("人數：2 位",{exact:true}).waitFor();
   await set("P002","CONFIRMED");await choice.getByText("剩 2 位",{exact:true}).waitFor();
   assert.ok(await final.isEnabled(),"a smaller but still valid capacity must not withdraw the confirmation");
   assert.equal(await warning.count(),0);
   await guest.locator('[data-act="book-back"]').click();await set("P002","CANCELLED");
   await party.fill("3");await choice.getByText("剩 3 位",{exact:true}).waitFor();await choice.click();await review.click();
   await confirmation.getByText("時間：14:00",{exact:true}).waitFor();
   // Staff changes another existing booking in the trial. Nothing is submitted by the customer.
   await set("P002","CONFIRMED");
   await choice.getByText("名額不足・剩 2 位",{exact:true}).waitFor();
   assert.equal(await final.count(),0);assert.equal(await row("P003").count(),0);
   assert.ok(await choice.isDisabled());
   if(baseline)assert.equal(await warning.count(),0);
   else{
    await warning.getByText(/試用時段名額已更新.*沒有建立預約/).waitFor();
    await shot(warning,"conflict-message");
   }
   await shot(choice.locator(".."),"conflict-slots");
   assert.equal(await day.inputValue(),"2026-12-19");assert.equal(await party.inputValue(),"3");
   assert.equal(await name.inputValue(),"匿名名額核對");assert.ok(await cut.isChecked());
   await set("P002","CANCELLED");await choice.getByText("剩 3 位",{exact:true}).waitFor();
   if(baseline){
    await final.waitFor();assert.equal(await review.count(),0,"old confirmation reappears without choosing the slot again");
    await shot(final,"refilled-button");
    await guest.locator('[data-act="book-back"]').click();
   }else{
    assert.equal(await final.count(),0);assert.ok(await review.isDisabled());
    assert.doesNotMatch(await choice.getAttribute("class"),/\bactive\b/);
    await shot(review,"refilled-button");
   }
   assert.equal(await row("P003").count(),0);
   await choice.click();await review.click();
   await confirmation.getByText("時間：14:00",{exact:true}).waitFor();
   await confirmation.getByText("人數：3 位",{exact:true}).waitFor();
   await confirmation.getByText("服務／品項：洗剪",{exact:true}).waitFor();
   await final.click();await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await row("P003").getByText(/預約 P003.*14:00/).waitFor();assert.equal(await row("P003").count(),1);
   const staffNav=tab=>staff.locator('[data-nav="staff"][data-tab="'+tab+'"]').filter({visible:true}).first();
   await staffNav("calendar").click();await staff.locator('[data-act="calendar-mode"][data-mode="day"]').click();
   await staff.locator(".booking-calendar-title").getByText("2026-12-19",{exact:true}).waitFor();
   await staff.locator("#calendar-status").selectOption("CONFIRMED");
   const booking=staff.locator("article.staff-record").filter({hasText:"2026-12-19 14:00 ・ P003"});
   await booking.getByText(/3 位/).waitFor();
   assert.equal(await staff.locator("article.staff-record").filter({hasText:/14:00 ・ P002/}).count(),0);
   await shot(booking.locator("strong").first(),"calendar-confirmed");
   await staffNav("bookings").click();await set("P003","CHECKED_IN");await set("P003","COMPLETED");
   await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/預約 P003/}).click();
   await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await detail.getByText("14:00",{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,staleConfirmationReturnsAfterRefill:baseline,conflictWithdrawsOldConsent:!baseline,noReservationDuringConflict:true,sufficientCapacityKeptConfirmation:true,finalCalendar:"P003 14:00 3 people, not P002",completed:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Trial salon capacity change withdraws old confirmation");
