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
   await page.clock.setFixedTime(new Date("2026-12-19T01:00:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=clinic'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1",early=process.env.QM_BEFORE_CUTOFF==="1",evidence=process.env.EVIDENCE_PREFIX;
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const review=guest.locator("[data-unit-booking-review]"),detail=guest.locator('[data-customer-detail="reservation"]');
   const board=guest.locator(".queue-board"),tv=page.frameLocator("#board-preview");
   const before=guest.locator('[data-act="unit-book-review"]'),final=guest.locator('[data-act="unit-book-final"]');
   const warning=guest.locator("[data-trial-booking-error]");
   const session=day=>guest.locator("#unit-session").locator('option[value="unit2-'+day+'"]');
   const skin=(d)=>guest.locator('[data-act="unit-choose"][data-id="unit'+d+'"]');
   const name=guest.locator("#customer-book-name"),party=guest.locator("#customer-party");
   const phone=guest.locator("#customer-book-phone"),date=guest.locator("#customer-day");
   const record=code=>staff.locator("article.staff-record").filter({hasText:"預約 "+code});
   const photo=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const set=async(code,value)=>{
    const row=record(code);await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+value+'"]')}).click();
    await record(code).locator('input[data-status-kind="reservation"][value="'+value+'"]:checked').waitFor({state:"attached"});
   };
   await nav(guest,"customer","reserve").click();
   await date.fill("2026-12-20");await skin(2).click();
   await session("2026-12-20").waitFor({state:"attached"});
   await name.fill("截止匿名測試");await party.fill("2");
   const priorPhone=await phone.inputValue();
   await before.click();
   await review.getByText("第二診間 · 門診",{exact:true}).waitFor();
   await review.getByText("日期：2026-12-20 09:00–17:00",{exact:true}).waitFor();
   // No rerender; the guest stays on the exact same confirmation until its established start boundary.
   await page.clock.setFixedTime(new Date("2026-12-20T00:59:59Z"));
   assert.ok(await final.isEnabled());
   if(!early)await page.clock.setFixedTime(new Date("2026-12-20T01:00:00Z"));
   await final.click();
   const keptOriginalTime=early&&!baseline,bookingDay=keptOriginalTime?"2026-12-20":"2026-12-21";
   if(baseline){
    await page.waitForTimeout(250);
    assert.equal(await warning.count(),0);
    assert.ok(await final.isEnabled(),"old clinic stays on an enabled confirmation with no failure receipt");
    await photo(final.locator(".."),"cutoff");
   }else if(!keptOriginalTime){
    await warning.getByText(/所選診間的預約時段已截止.*第二診間.*沒有建立預約/).waitFor();
    assert.equal(await final.count(),0);
    assert.ok(await before.isDisabled());
    await photo(warning,"cutoff");
   }
   if(!keptOriginalTime){
    assert.equal(await record("P003").count(),0,"refused attempt does not create an appointment");
    assert.equal(await date.inputValue(),"2026-12-20");
    assert.equal(await name.inputValue(),"截止匿名測試");assert.equal(await party.inputValue(),"2");
    assert.equal(await phone.inputValue(),priorPhone);
    await date.fill("2026-12-21");await session("2026-12-21").waitFor({state:"attached"});
    assert.equal(await skin(2).getAttribute("aria-pressed"),"true","the previously chosen room remains selected");
    assert.equal(await name.inputValue(),"截止匿名測試");assert.equal(await party.inputValue(),"2");
    assert.equal(await phone.inputValue(),priorPhone);
    assert.equal(await record("P003").count(),0);
    await before.click();
    await review.getByText("第二診間 · 門診",{exact:true}).waitFor();
    await review.getByText("日期：2026-12-21 09:00–17:00",{exact:true}).waitFor();
    await final.click();
   }
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await detail.getByText(bookingDay,{exact:true}).waitFor();
   await record("P003").locator(".staff-record-title").filter({hasText:new RegExp(bookingDay+"\\s+09:00")}).waitFor({state:"attached"});
   await record("P003").getByText(/第二診間/).waitFor({state:"attached"});
   assert.equal(await record("P003").count(),1);assert.equal(await record("P004").count(),0);
   await photo(detail.locator(".customer-detail-heading"),"recovered-p003");
   await page.clock.setFixedTime(new Date(bookingDay+"T01:05:00Z"));
   await nav(staff,"staff","queue").click();await nav(staff,"staff","bookings").click();
   await set("P003","CHECKED_IN");
   await board.getByText("C2-16",{exact:true}).first().waitFor();
   await board.getByText(/服務窗口：第二診間/).waitFor();
   await nav(staff,"staff","queue").click();
   await staff.locator("#staff-unit-session").selectOption("unit2-"+bookingDay);
   await staff.getByRole("button",{name:"叫下一位",exact:true}).first().click();
   await board.locator(".queue-board-current").getByText("C2-16",{exact:true}).waitFor();
   await tv.locator(".unit-card").filter({has:tv.getByRole("heading",{name:"第二診間",exact:true,includeHidden:true})}).locator(".unit-now").getByText("C2-16",{exact:true}).waitFor({state:"attached"});
   await nav(staff,"staff","bookings").click();await set("P003","COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await nav(guest,"customer","mine").click();await guest.getByRole("button",{name:/預約 P003/}).click();
   await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await detail.getByText(bookingDay,{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,attemptTaipei:early?"08:59:59":"09:00:00",beforeCutoffAccepted:keptOriginalTime,atCutoffNotCreated:!early,explicitCutoffMessage:!early&&!baseline,staleConfirmRemains:baseline,fieldsPreserved:!keptOriginalTime,finalBooking:"P003 "+bookingDay+" 09:00 第二診間",service:"C2-16 completed",duplicate:false}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Clinic new-appointment cutoff preserves the reviewed selection");
