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


   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const review=guest.locator("[data-unit-booking-review]"),detail=guest.locator('[data-customer-detail="reservation"]');
   const board=guest.locator(".queue-board"),tv=page.frameLocator("#board-preview");
   const before=guest.locator('[data-act="unit-book-review"]'),final=guest.locator('[data-act="unit-book-final"]');
   const room=n=>guest.locator('[data-act="unit-choose"][data-id="unit'+n+'"]');
   const slot=n=>guest.locator("#unit-session").locator('option[value="unit'+n+'-2026-12-20"]');
   const name=guest.locator("#customer-book-name"),party=guest.locator("#customer-party"),date=guest.locator("#customer-day");
   const phone=guest.locator("#customer-book-phone");
   const record=code=>staff.locator("article.staff-record").filter({hasText:"預約 "+code});
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const set=async(code,value)=>{
    const row=record(code);await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+value+'"]')}).click();
    await row.locator('input[data-status-kind="reservation"][value="'+value+'"]:checked').waitFor({state:"attached"});
   };
   const draft=async(size)=>{
    await nav(guest,"customer","reserve").click();
    await party.fill(String(size));
    // An explicit date selection gives both builds a fresh view for this guest party.
    await date.fill("2026-12-21");await date.fill("2026-12-20");
    await room(2).click();
    await slot(2).waitFor({state:"attached"});
    await name.fill("不換診間的匿名試用");
    await before.click();
    await review.getByText("第二診間 · 門診",{exact:true}).waitFor();
   };
   await draft(11);await final.click();
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await draft(1);await final.click();
   await detail.getByText("預約編號 P004",{exact:true}).waitFor();
   await set("P004","CANCELLED");
   await draft(1);
   const originalPhone=await phone.inputValue();
   await set("P004","CONFIRMED");
   await review.waitFor({state:"hidden"});
   const notice=guest.locator("[data-trial-clinic-window-choice]");
   if(baseline){
    await slot(1).waitFor({state:"attached"});
    assert.equal(await room(1).count(),0,"only first room remaining makes the old room chooser disappear");
    assert.ok(await before.isEnabled());
    await before.click();
    const silentlyChosen=review.getByText("第一診間 · 門診",{exact:true});
    await silentlyChosen.waitFor();
    await shot(silentlyChosen,"capacity-change");
    // Never send the substitute-room confirmation.
   }else{
    await notice.getByText(/第二診間.*請重新選擇/).waitFor();
    await room(1).waitFor();assert.ok(await room(1).isEnabled());
    assert.equal(await room(1).getAttribute("aria-pressed"),"false");
    assert.equal(await slot(1).count(),0);
    assert.ok(await before.isDisabled());
    assert.equal(await final.count(),0);
    await shot(notice,"capacity-change");
   }
   assert.equal(await record("P005").count(),0);
   assert.equal(await name.inputValue(),"不換診間的匿名試用");
   assert.equal(await party.inputValue(),"1");assert.equal(await phone.inputValue(),originalPhone);
   assert.equal(await date.inputValue(),"2026-12-20");
   await set("P004","CANCELLED");await room(2).waitFor();
   if(!baseline){
    assert.equal(await room(2).getAttribute("aria-pressed"),"false");
    assert.ok(await before.isDisabled());assert.equal(await final.count(),0);
    await notice.getByText(/請重新選擇/).waitFor();
    await shot(notice,"released");
   }
   await room(2).click();
   await slot(2).waitFor({state:"attached"});
   assert.equal(await final.count(),0);
   assert.equal(await record("P005").count(),0);
   await before.click();await review.getByText("第二診間 · 門診",{exact:true}).waitFor();
   await final.click();
   await detail.getByText("預約編號 P005",{exact:true}).waitFor();
   await detail.locator(".customer-detail-heading").getByText(/第二診間/).waitFor();
   await record("P005").getByText(/第二診間/).waitFor({state:"attached"});
   assert.equal(await record("P005").count(),1);
   assert.equal(await record("P006").count(),0);
   await record("P003").locator('input[data-status-kind="reservation"][value="CONFIRMED"]:checked').waitFor({state:"attached"});
   await record("P004").locator('input[data-status-kind="reservation"][value="CANCELLED"]:checked').waitFor({state:"attached"});
   await shot(detail.locator(".customer-detail-heading"),"correct-receipt");
   await page.clock.setFixedTime(new Date("2026-12-20T01:05:00Z"));
   await nav(staff,"staff","queue").click();await nav(staff,"staff","bookings").click();
   await set("P005","CHECKED_IN");
   await board.getByText("C2-16",{exact:true}).first().waitFor();
   await board.getByText(/服務窗口：第二診間/).waitFor();
   await nav(staff,"staff","queue").click();await staff.locator("#staff-unit-session").selectOption("unit2-2026-12-20");
   await staff.getByRole("button",{name:"叫下一位",exact:true}).first().click();
   await tv.locator(".unit-card").filter({has:tv.getByRole("heading",{name:"第二診間",exact:true,includeHidden:true})}).locator(".unit-now").getByText("C2-16",{exact:true}).waitFor({state:"attached"});
   await nav(staff,"staff","bookings").click();await set("P005","COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await nav(guest,"customer","mine").click();await guest.getByRole("button",{name:/預約 P005/}).click();
   await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,otherRoomSilentlyReviewed:baseline,explicitRechoiceEvenAfterRelease:!baseline,draftPreserved:true,noWrongRoomSubmission:true,completed:"P005 第二診間 C2-16"}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Clinic needs a fresh explicit window choice after its prior room fills");
