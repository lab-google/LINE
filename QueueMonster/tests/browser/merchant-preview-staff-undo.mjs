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
   const page=await context.newPage();acceptPreviewSalonCancellations(page);page.setDefaultTimeout(16000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-19T01:00:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=salon'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1";
   const nav=guest.locator('[data-nav="customer"][data-tab="reserve"]').filter({visible:true}).first();
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const book=async(number,time)=>{
    await nav.click();
    await guest.locator("#customer-day").fill("2026-12-20");
    await guest.locator("#customer-book-name").fill("試用顧客 "+number);
    await guest.locator("#customer-book-phone").fill("0912345678");
    await guest.locator('[data-slot="'+time+'"]').click();
    await guest.locator('[data-act="book"]').click();
    if(!baseline&&number==="P004")await undo.waitFor(); // Browsing and an unfinished draft do not invalidate a staff undo.
    await guest.locator('[data-act="book-final"]').click();
    await detail.getByText("預約編號 "+number,{exact:true}).waitFor();
   };
   const card=number=>staff.locator("article.staff-record").filter({hasText:new RegExp("預約 "+number+"(?:\\b|\\s)")});
   const show=async number=>{
    const item=card(number);await item.waitFor({state:"attached"});
    if(!await item.isVisible())await item.locator("xpath=ancestor::details[1]/summary").click();
    return item;
   };
   const set=async(number,value)=>{const item=await show(number);await item.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+value+'"]')}).click()};
   const state=async(number,value)=>{const input=(await show(number)).locator('input[data-status-kind="reservation"][value="'+value+'"]');
    await input.and(staff.locator(":checked")).waitFor({state:"attached"});assert.equal(await input.isChecked(),true)};
   const undo=staff.getByRole("button",{name:"還原上一步",exact:true});
   const notice=staff.locator("[data-preview-undo-blocked]");
   const history=async()=>await guest.locator('[data-nav="customer"][data-tab="mine"]').filter({visible:true}).first().click();
   const guestRow=number=>guest.getByRole("button",{name:new RegExp("預約 "+number)});
   const screenshot=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   await book("P003","09:00");await state("P003","CONFIRMED");
   if(!baseline)assert.equal(await undo.count(),0,"customer booking is not a staff undo");
   await set("P003","CANCELLED");await state("P003","CANCELLED");
   if(baseline)assert.equal(await undo.count(),0);
   else{await undo.waitFor();await screenshot(undo.locator(".."),"staff-available");}
   await book("P004","11:00");await state("P004","CONFIRMED");
   if(baseline){
    assert.equal(await undo.count(),0);await state("P003","CANCELLED");await state("P004","CONFIRMED");
    const controls=staff.locator("section.card").filter({has:staff.getByText("預約管理方式",{exact:true})});
    const fold=controls.locator("details:not([open]) summary");
    if(await fold.count())await fold.click();
    assert.equal(await controls.getByRole("button",{name:"還原上一步",exact:true}).count(),0);
    await screenshot(controls,"staff");
    await history();await guestRow("P003").waitFor();await guestRow("P004").waitFor();
   }else{
    await notice.getByText(/顧客已有新的操作/).waitFor();assert.equal(await undo.count(),0);
    await screenshot(notice.locator(".."),"staff");
    await history();await guestRow("P004").waitFor();
    await screenshot(guestRow("P004"),"guest-protected");
    await set("P004","CANCELLED");await state("P004","CANCELLED");await undo.click();
    await state("P004","CONFIRMED");await state("P003","CANCELLED");
    await guestRow("P004").click();await detail.getByText("預約編號 P004",{exact:true}).waitFor();
    await detail.getByText("11:00",{exact:true}).waitFor();
   }
   await screenshot(guest.locator("body"),"guest");
   assert.deepEqual(errors,[]);
   console.log(width+"px "+(baseline?"REPRO: no staff undo after a confirmed change; two customer records remain":"PASS: customer P004 protected; later staff-only undo works"));
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Protect customer updates from trial staff undo");
