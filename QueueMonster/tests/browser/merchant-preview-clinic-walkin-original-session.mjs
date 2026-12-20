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
   const page=await context.newPage();page.setDefaultTimeout(38000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-20T15:58:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=clinic'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),tv=page.frameLocator("#board-preview");
   const old=process.env.QM_BASELINE==="1",sameDay=process.env.QM_SAME_DAY_CLOSED==="1";
   const nav=(f,role,tab)=>f.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const take=guest.locator('[data-act="unit-take"]'),party=guest.locator("#customer-queue-party");
   const progress=guest.locator(".queue-board"),session=guest.locator("#unit-session");
   const staffLane=staff.locator("#staff-unit-session"),call=staff.locator('[data-act="unit-call"]');
   const room=tv.locator(".unit-card").filter({has:tv.getByRole("heading",{name:"第二診間",exact:true,includeHidden:true})});
   const current=room.locator(".unit-now"),upcoming=room.locator(".unit-next");
   const record=staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:/^C2-16　/})});
   const notice=guest.locator("[data-trial-clinic-walkin-refusal]");
   const choose=()=>guest.locator('[data-act="unit-choose"][data-id="unit2"]').click();
   const shot=async(el,label)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+label+"-"+width+".png"})};
   const personal=async()=>{
    await progress.getByText("C2-16",{exact:true}).first().waitFor();
    await progress.getByText(/服務窗口：第二診間/).waitFor();
    await progress.getByText(/我的候位人數：3 人／組/).waitFor();
   };
   await nav(guest,"customer","queue").click();await choose();await party.fill("3");
   assert.equal(await take.getAttribute("data-session"),"unit2-2026-12-20");
   assert.equal(await session.inputValue(),"unit2-2026-12-20");
   if(!old)await guest.locator("[data-trial-clinic-walkin-date]").getByText(/2026-12-20/).waitFor();
   assert.equal(await take.isEnabled(),true);
   await shot(take.locator("xpath=ancestor::section[1]"),"original-form");
   if(sameDay)await page.clock.setFixedTime(new Date("2026-12-20T15:59:01Z"));
   else await page.clock.setFixedTime(new Date("2026-12-21T01:05:00Z"));
   assert.equal(await take.getAttribute("data-session"),"unit2-2026-12-20");
   await take.click();
   if(old&&!sameDay){
    await personal();await upcoming.getByText(/C2-16/).waitFor({state:"attached"});
    assert.equal(await notice.count(),0);
    await shot(progress,"overnight-stale-result");
   }else{
    if(old){
     assert.equal(await take.getAttribute("data-session"),"unit2-2026-12-20");
     assert.equal(await take.isEnabled(),true);assert.equal(await notice.count(),0);
     await shot(take.locator("xpath=ancestor::section[1]"),"same-day-closed-result");
    }else{
     await notice.getByText(/第二診間.*2026-12-20.*沒有建立號碼/).waitFor();
     assert.equal(await take.isDisabled(),true);
     await shot(take.locator("xpath=ancestor::section[1]"),sameDay?"same-day-closed-result":"overnight-stale-result");
    }
    assert.equal(await progress.count(),0);
    assert.equal(await record.count(),0);
    assert.equal(await upcoming.getByText(/C2-16/).count(),0);
    assert.equal(await party.inputValue(),"3");
    if(sameDay){
     await page.clock.setFixedTime(new Date("2026-12-21T01:05:00Z"));
     await nav(guest,"customer","mine").click();await nav(guest,"customer","queue").click();
    }
    await choose();
    assert.equal(await party.inputValue(),"3");
    assert.equal(await take.getAttribute("data-session"),"unit2-2026-12-21");
    if(!old){
     await guest.locator("[data-trial-clinic-walkin-date]").getByText(/2026-12-21/).waitFor();
     assert.equal(await notice.count(),0);
    }
    await take.click();await personal();await upcoming.getByText(/C2-16/).waitFor({state:"attached"});
   }
   await nav(staff,"staff","queue").click();
   await staffLane.selectOption("unit2-2026-12-21");
   await record.waitFor({state:"attached"});
   assert.equal(await record.count(),1);
   await call.click();
   await current.getByText("C2-16",{exact:true}).waitFor({state:"attached"});
   await progress.getByText("已叫號",{exact:true}).waitFor();
   await record.locator('input[value="COMPLETED"]').locator("..").click();
   await progress.getByText("您的服務已完成。",{exact:true}).waitFor();
   await progress.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/我的號碼 C2-16/}).click();
   await personal();await progress.getByText("您的服務已完成。",{exact:true}).waitFor();
   await shot(progress,"next-day-finished");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,old,sameDay,overnightIssuedWithoutSelection:old&&!sameDay,lateRefusalVisible:!old,dayAndRoom:"2026-12-21 第二診間",people:3,ticket:"C2-16",completedAndReopened:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"A stale clinic walk-in button cannot submit a different session");
