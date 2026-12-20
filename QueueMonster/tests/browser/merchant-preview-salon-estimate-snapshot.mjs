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
   await page.clock.setFixedTime(new Date("2026-12-20T01:30:00Z"));

   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=salon'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),detail=guest.locator('[data-customer-detail="reservation"]');
   const voucher=guest.locator("#booking-receipt-overlay");
   const review=guest.getByRole("group",{name:"預約二次確認"});
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const card=code=>staff.locator("article.staff-record").filter({has:staff.locator('input[data-status-kind="reservation"]'),hasText:"預約 "+code});
   const old=process.env.QM_BASELINE==="1";
   const amount=id=>id==="P003"?"NT$ 1,700":"NT$ 1,200";
   const items=id=>id==="P003"?"洗剪、染髮":"染髮";
   const note=id=>"預約估計價格："+amount(id);
   const shot=async(el,label)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+label+"-"+width+".png"})};
   const row=async(code)=>{
    const r=card(code);await r.waitFor({state:"attached"});
    if(!await r.isVisible())await r.locator("xpath=ancestor::details[1]/summary").click();
    return r;
   };
   const set=async(code,status)=>{
    const r=await row(code);
    await r.locator('input[value="'+status+'"]').locator("..").click();
    await card(code).locator('input[value="'+status+'"]:checked').waitFor({state:"attached"});
   };
   const reopen=async(code)=>{
    await nav(guest,"customer","mine").click();
    await guest.getByRole("button",{name:new RegExp("預約 "+code)}).click();
    await detail.getByText("預約編號 "+code,{exact:true}).waitFor();
   };
   const verify=async(panel,code,where,takePhoto=true)=>{
    const selected=panel.getByText("已選餐點／服務："+items(code),{exact:true});
    const text=panel.locator("[data-trial-booking-estimate]");
    await selected.waitFor();
    if(old)assert.equal(await text.count(),0,"old surface omits the last reviewed estimate");
    else {
     await text.getByText(note(code),{exact:true}).waitFor();
     await text.getByText("僅供參考，非付款紀錄。",{exact:true}).waitFor();
    }
    if(takePhoto)await shot(old?selected:text,where+"-"+code);
   };
   const submit=async(time,code,services)=>{
    await nav(guest,"customer","reserve").click();
    await guest.locator("#customer-day").fill("2026-12-20");
    await guest.locator('[data-slot="'+time+'"]').click();
    for(const service of services)await guest.locator('[data-menu-choice="booking"][value="'+service+'"]').check();
    await guest.locator('[data-act="book"]').click();
    const estimate=review.getByText("估計價格："+amount(code),{exact:true});
    await estimate.waitFor();await shot(estimate,"review-"+code);
    await guest.locator('[data-act="book-final"]').click();
    await detail.getByText("預約編號 "+code,{exact:true}).waitFor();
    await verify(detail,code,"guest-initial");
    await verify(await row(code),code,"clerk-initial");
   };
   await nav(staff,"staff","bookings").click();
   await submit("11:00","P003",["cut","color"]);
   await submit("14:00","P004",["color"]);
   await reopen("P003");await verify(detail,"P003","guest-reopened");
   await detail.getByRole("button",{name:"查看／列印預約憑證",exact:true}).click();
   await voucher.locator(".receipt-number").getByText("P003",{exact:true}).waitFor();
   assert.equal(await voucher.getByText(/聯絡電話|預約姓名|查核參考碼/).count(),0);
   if(old)assert.equal(await voucher.getByText(/預約估計價格|NT\$/).count(),0);
   else {
    await voucher.getByText(note("P003"),{exact:true}).waitFor();
    await voucher.getByText("僅供參考，非付款紀錄。",{exact:true}).waitFor();
   }
   await shot(voucher.locator(".receipt-card"),"private-safe-voucher-P003");
   await voucher.getByRole("button",{name:"關閉",exact:true}).click();
   await set("P003","CHECKED_IN");await detail.getByRole("heading",{name:"已完成報到",exact:true}).waitFor();
   await set("P003","COMPLETED");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await verify(detail,"P003","guest-completed");await verify(await row("P003"),"P003","clerk-completed");
   await reopen("P004");await detail.getByRole("heading",{name:"預約成功",exact:true}).waitFor();
   await set("P004","CHECKED_IN");await set("P004","COMPLETED");
   await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await verify(detail,"P004","guest-completed");
   await reopen("P001");assert.equal(await detail.locator("[data-trial-booking-estimate]").count(),0,"legacy no service must not imply $0 or inherit another booking");
   assert.equal(await guest.locator('[data-act="open-cross-booking"]').filter({hasText:"P002"}).count(),0);
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,old,p003:"洗剪、染髮 NT$ 1,700",p004:"染髮 NT$ 1,200",completedAndReopened:true,customerClerkVoucherPreserved:!old,noEstimateOnLegacyUnpriced:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Trial salon estimate retained after booking");
