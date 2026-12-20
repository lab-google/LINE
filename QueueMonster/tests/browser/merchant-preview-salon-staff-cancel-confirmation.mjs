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
   const gone=detail.getByRole("heading",{name:"預約已取消",exact:true});
   const complete=detail.getByRole("heading",{name:"預約已完成",exact:true});
   const field=guest.locator("#customer-day");
   const nav=guest.locator('[data-nav="customer"][data-tab="reserve"]').filter({visible:true}).first();
   const row=code=>staff.locator("article.staff-record").filter({has:staff.locator('input[data-status-kind="reservation"]'),hasText:"預約 "+code});
   const input=(card,value)=>card.locator('input[data-status-kind="reservation"][value="'+value+'"]');
   const set=async(card,value)=>{
    await card.waitFor({state:"attached"});
    if(!await card.isVisible())await card.locator("xpath=ancestor::details[1]/summary").click();
    await input(card,value).locator("..").click();
   };
   const booked=async code=>{
    await nav.click();await field.fill("2026-12-20");
    await guest.locator("#customer-party").fill("3");
    await guest.locator('[data-slot="11:00"]').click();
    await guest.locator('[data-act="book"]').click();
    await guest.locator('[data-act="book-final"]').click();
    await ref(code).waitFor();await active.waitFor();
   };
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png",animations:"disabled"})};
   const reopen=async code=>{
    await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
    await guest.locator('[data-act="open-cross-booking"]').filter({hasText:code}).click();
    await ref(code).waitFor();
   };
   const prompts=[];let approve=false;
   page.on("dialog",async d=>{
    assert.equal(d.type(),"confirm");
    prompts.push(d.message());
    if(approve)await d.accept();else await d.dismiss();
   });
   const first=row("P003"),second=row("P004");
   await booked("P003");
   await set(first,"CANCELLED");
   if(baseline){
    await gone.waitFor();assert.equal(prompts.length,0);
    await shot(detail.locator(".customer-detail-heading"),"guest-first-cancel-attempt");
    await set(first,"CONFIRMED");await active.waitFor();
   }else{
    assert.equal(prompts.length,1);
    assert.match(prompts[0],/P003.*2026-12-20 11:00.*不會發送 LINE/);
    assert.ok(await input(first,"CONFIRMED").isChecked());
    assert.equal(await input(first,"CANCELLED").isChecked(),false);
    // Reopening the record through the actual history verifies the coordinator
    // and not just the prior render after dismissing the confirmation.
    await reopen("P003");await active.waitFor();
    await shot(detail.locator(".customer-detail-heading"),"guest-first-cancel-attempt");
   }
   approve=true;
   await set(first,"CANCELLED");await gone.waitFor();await ref("P003").waitFor();
   assert.ok(await input(first,"CANCELLED").isChecked());
   if(!baseline){assert.equal(prompts.length,2);assert.equal(prompts[0],prompts[1]);}
   await shot(detail.locator(".customer-detail-heading"),"guest-after-confirmed-cancel");
   await booked("P004"); // The original capacity is released only after a confirmed cancellation.
   assert.ok(await input(first,"CANCELLED").isChecked());
   await page.clock.setFixedTime(new Date("2026-12-20T03:05:00Z"));
   await set(second,"CHECKED_IN");await detail.getByRole("heading",{name:"已完成報到",exact:true}).waitFor();
   await set(second,"COMPLETED");await complete.waitFor();await reopen("P004");await complete.waitFor();
   await reopen("P003");await gone.waitFor();
   assert.ok(await input(row("P002"),"CONFIRMED").isChecked(),"the other customer's appointment stays untouched");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,firstUnexpectedCancellation:baseline,declinePreserved:!baseline,confirmedCancellation:"P003",rebookedAndCompleted:"P004",sameSlot:"2026-12-20 11:00",bothHistoriesMatch:true,otherCustomerUnaffected:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Cancel an exact trial salon appointment only after staff confirms");
