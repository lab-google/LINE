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
   await page.clock.setFixedTime(new Date("2026-12-20T00:45:00Z"));

   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=salon'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');





   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const ref=code=>detail.getByText("預約編號 "+code,{exact:true});
   const active=detail.getByRole("heading",{name:"預約成功",exact:true});
   const arrived=detail.getByRole("heading",{name:"已完成報到",exact:true});
   const complete=detail.getByRole("heading",{name:"預約已完成",exact:true});
   const nav=guest.locator('[data-nav="customer"][data-tab="reserve"]').filter({visible:true}).first();
   const row=code=>staff.locator("article.staff-record").filter({has:staff.locator('input[data-status-kind="reservation"]'),hasText:"預約 "+code});
   const input=(card,value)=>card.locator('input[data-status-kind="reservation"][value="'+value+'"]');
   const set=async(card,value)=>{
    await card.waitFor({state:"attached"});
    if(!await card.isVisible())await card.locator("xpath=ancestor::details[1]/summary").click();
    await input(card,value).locator("..").click();
   };
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png",animations:"disabled"})};
   const reopen=async code=>{
    await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
    await guest.locator('[data-act="open-cross-booking"]').filter({hasText:code}).click();
    await ref(code).waitFor();
   };
   const p003=row("P003");
   await nav.click();await guest.locator("#customer-day").fill("2026-12-20");
   await guest.locator("#customer-party").fill("2");
   await guest.locator('[data-slot="11:00"]').click();await guest.locator('[data-act="book"]').click();
   await guest.locator('[data-act="book-final"]').click();await ref("P003").waitFor();await active.waitFor();
   await p003.waitFor();assert.match(await p003.innerText(),/11:00/);
   assert.ok(await input(p003,"CONFIRMED").isChecked());
   await detail.getByRole("button",{name:"修改預約日期／人數",exact:true}).click();
   await detail.locator("#edit-book-time").selectOption("14:00");
   // Exercise both real UI controls in one task so their intents queue before
   // either iframe can receive the other's change. No mock message/row/spoofed data.
   const raced=await page.evaluate(()=>{
    const c=document.getElementById("customer-root").contentDocument;
    const s=document.getElementById("staff-root").contentDocument;
    const card=[...s.querySelectorAll("article.staff-record")].find(x=>x.querySelector(".staff-record-title")?.textContent.includes("預約 P003"));
    const desk=card?.querySelector('input[data-status-kind="reservation"][value="CHECKED_IN"]');
    const save=c.querySelector('[data-act="save-book-edit"]');
    if(!(card?.innerText.includes("11:00")&&desk?.dataset.previous==="CONFIRMED"&&save&&!save.disabled&&!desk.disabled))return false;
    save.click();desk.click();return true;
   });
   assert.equal(raced,true);
   await detail.getByText("14:00",{exact:true}).waitFor();
   if(baseline){
    await arrived.waitFor();assert.equal(await input(p003,"CHECKED_IN").isChecked(),true);
    await shot(detail.locator(".customer-detail-heading"),"guest-after-stale-clerk");
    await set(p003,"CONFIRMED");await active.waitFor();
   }else{
    const note=p003.getByRole("alert").filter({hasText:/已更新.*14:00.*沒有變更狀態/});await note.waitFor();
    await active.waitFor();assert.equal(await input(p003,"CONFIRMED").isChecked(),true);
    await shot(note,"clerk-recheck-new-slot");
    await shot(detail.locator(".customer-detail-heading"),"guest-after-stale-clerk");
   }
   assert.match(await p003.innerText(),/14:00/);assert.ok(await input(row("P002"),"CONFIRMED").isChecked());
   // After seeing the new booking, a fresh clerk action still works as before.
   await page.clock.setFixedTime(new Date("2026-12-20T06:05:00Z"));
   await set(p003,"CHECKED_IN");await arrived.waitFor();
   await set(p003,"COMPLETED");await complete.waitFor();await reopen("P003");await complete.waitFor();
   await detail.getByText("14:00",{exact:true}).waitFor();
   assert.equal(await input(p003,"COMPLETED").isChecked(),true);
   assert.ok(await input(row("P002"),"CONFIRMED").isChecked());
   await shot(detail.locator(".customer-detail-heading"),"guest-same-booking-completed");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,build:expected,baseline,original:"P003 11:00",rescheduled:"P003 14:00",staleCheckinApplied:baseline,
    freshCheckinAndCompletion:true,reopenedOwnHistory:true,otherCustomerUnaffected:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Keep salon appointment check-in scoped to the viewed booking state");
