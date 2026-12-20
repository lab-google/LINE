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
   // Capture only the requested browser print action, without a real printer.
   await context.addInitScript(()=>{window.print=()=>{
    const mark=document.documentElement.dataset;
    mark.qaPrintCount=String(Number(mark.qaPrintCount||0)+1);
    mark.qaPrintBooking=document.querySelector("#booking-receipt-overlay .receipt-number")?.textContent||"";
   };});
   const page=await context.newPage();page.setDefaultTimeout(live?45000:14500);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-20T02:45:00Z"));

   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=salon'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const guestDoc=guest.locator("html"), detail=guest.locator('[data-customer-detail="reservation"]');
   const action=detail.locator('[data-act="booking-receipt"]'),voucher=guest.locator("#booking-receipt-overlay");
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"});};
   const card=code=>staff.locator("article.staff-record").filter({has:staff.locator('input[data-status-kind="reservation"]'),hasText:"預約 "+code});
   const set=async(code,status)=>{
    const row=card(code);await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator('input[value="'+status+'"]').locator("..").click();
   };
   const book=async(time,code,service)=>{
    await nav(guest,"customer","reserve").click();
    await guest.locator("#customer-day").fill("2026-12-20");
    await guest.locator('[data-slot="'+time+'"]').click();
    await guest.locator('[data-menu-choice="booking"][value="'+service+'"]').check();
    await guest.locator('[data-act="book"]').click();
    await guest.locator('[data-act="book-final"]').click();
    await detail.getByText("預約編號 "+code,{exact:true}).waitFor();
   };
   const open=async code=>{
    await nav(guest,"customer","mine").click();
    await guest.locator('[data-act="open-cross-booking"]').filter({hasText:code}).click();
    await detail.getByText("預約編號 "+code,{exact:true}).waitFor();
   };
   const check=async(code,time,service,other)=>{
    await voucher.locator(".receipt-number").getByText(code,{exact:true}).waitFor();
    await voucher.getByText(time,{exact:true}).waitFor();
    await voucher.getByText(service,{exact:true}).waitFor();
    await voucher.getByText(/非正式預約憑證/).waitFor();
    assert.equal(await voucher.getByText(new RegExp(other)).count(),0);
    assert.equal(await voucher.getByText(/聯絡電話|預約姓名|查核參考碼/).count(),0);
    assert.equal(await voucher.getByText("2026-12-20",{exact:true}).count(),1);
   };
   await book("11:00","P003","cut");await book("14:00","P004","color");
   await open("P003");
   await action.waitFor();
   if(baseline){
    assert.ok(await action.isDisabled());
    assert.equal(await voucher.count(),0);
    await shot(action.locator(".."),"disabled-receipt");
   }else{
    assert.ok(await action.isEnabled());await action.click();
    await check("P003","11:00","洗剪","P004|染髮");
    await shot(voucher.locator(".receipt-card"),"P003-preview");
    await voucher.getByRole("button",{name:"列印／儲存 PDF",exact:true}).click();
    assert.equal(await guestDoc.getAttribute("data-qa-print-count"),"1");
    assert.equal(await guestDoc.getAttribute("data-qa-print-booking"),"P003");
    await page.emulateMedia({media:"print"});
    assert.equal(await guest.locator("#root").evaluate(e=>getComputedStyle(e).display),"none");
    assert.equal(await voucher.evaluate(e=>getComputedStyle(e).display),"block");
    assert.equal(await voucher.locator(".receipt-actions").evaluate(e=>getComputedStyle(e).display),"none");
    await page.emulateMedia({media:"screen"});
    await voucher.getByRole("button",{name:"關閉",exact:true}).press("Escape");
    await voucher.waitFor({state:"detached"});
    assert.equal(await action.evaluate(el=>el===document.activeElement),true);
    await action.click();
   }
   await page.clock.setFixedTime(new Date("2026-12-20T03:05:00Z"));
   await set("P003","CHECKED_IN");
   await detail.getByRole("heading",{name:"已完成報到",exact:true}).waitFor();
   assert.equal(await voucher.count(),0,"staff check-in invalidates the old confirmed view");
   assert.equal(await action.count(),0);
   if(!baseline)assert.equal(await guestDoc.getAttribute("data-qa-print-count"),"1","the status change does not print the old snapshot");
   await set("P003","COMPLETED");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await open("P004");
   if(!baseline){
    await action.click();
    await check("P004","14:00","染髮","P003|洗剪");
    await voucher.getByRole("button",{name:"列印／儲存 PDF",exact:true}).click();
    assert.equal(await guestDoc.getAttribute("data-qa-print-count"),"2");
    assert.equal(await guestDoc.getAttribute("data-qa-print-booking"),"P004");
    await shot(voucher.locator(".receipt-card"),"P004-preview");
    await voucher.getByRole("button",{name:"關閉",exact:true}).click();
   }
   await page.clock.setFixedTime(new Date("2026-12-20T06:05:00Z"));
   await set("P004","CHECKED_IN");await detail.getByRole("heading",{name:"已完成報到",exact:true}).waitFor();
   await set("P004","COMPLETED");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await open("P003");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   assert.equal(await action.count(),0);
   assert.equal(await guest.locator('[data-act="open-cross-booking"]').filter({hasText:"P002"}).count(),0);
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,exactLocalPrintRequests:baseline?0:2,first:"P003 11:00 洗剪",second:"P004 14:00 染髮",invalidatedOpenVoucherOnCheckin:!baseline,bothCompletedAndReadBack:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Open only the current confirmed trial salon receipt");
