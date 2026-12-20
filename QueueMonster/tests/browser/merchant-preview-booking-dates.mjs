import assert from "node:assert/strict";
import {acceptPreviewSalonCancellations} from "./accept-preview-salon-cancellations.mjs";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

// Run against the actual static release build; block all remote services.
const dist=process.argv[2];
if(!dist)throw Error("Pass the output directory of build-line-saas.mjs.");
const origin="https://preview-fixture.invalid", root=path.resolve(dist);
const browser=await chromium.launch({...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
try{
 for(const [width,height] of [[390,844],[1366,768]]){
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:"block"});
  try{
   await context.route("**/*",async route=>{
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
   const page=await context.newPage();acceptPreviewSalonCancellations(page);page.setDefaultTimeout(7000);
   await page.clock.setFixedTime(new Date("2026-12-18T01:05:00Z")); // 09:05 Taiwan
   await page.goto(origin+"/queue-preview.html?embed=1&scene=salon",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const book=async day=>{
    const field=guest.locator("#customer-day");await field.waitFor();
    if(await field.inputValue()!==day)await field.fill(day);
    await guest.locator('[data-slot="14:00"]').click();
    await guest.locator('[data-act="book"]').click();await guest.locator('[data-act="book-final"]').click();
   };
   const rec=id=>staff.locator("article.staff-record").filter({hasText:id});
   const open=async(card,title)=>{await card.waitFor({state:"attached"});if(!await card.isVisible())await staff.locator("summary").filter({hasText:title}).click()};
   const set=(card,state)=>card.locator("label").filter({has:staff.locator('input[value="'+state+'"]')}).click();
   const hint="預約日尚未到，目前只能取消或恢復預約。";
   await book("2026-12-19");
   const future=rec("P003");await open(future,"待處理預約");
   for(const state of ["CHECKED_IN","COMPLETED","NO_SHOW"])assert.ok(await future.locator('input[value="'+state+'"]').isDisabled());
   assert.ok(await future.getByText(hint,{exact:true}).isVisible(),"future card explains disabled actions");
   await set(future,"CANCELLED");await guest.getByText("預約已取消",{exact:true}).waitFor();
   await open(future,"已處理預約");await set(future,"CONFIRMED");
   await guest.getByText("預約成功",{exact:true}).first().waitFor();
   await guest.locator('[data-nav="customer"][data-tab="reserve"]').first().click();await book("2026-12-18");
   const today=rec("P004");await open(today,"待處理預約");assert.equal(await today.getByText(hint,{exact:true}).count(),0);
   await set(today,"CHECKED_IN");await guest.getByText("已完成報到",{exact:true}).first().waitFor();
   await set(today,"COMPLETED");await guest.getByText("預約已完成",{exact:true}).first().waitFor();
   console.log(width+"px PASS: future cancellation/restore, current-day check-in/complete and guest status");
  }finally{await context.close()}
 }
}finally{await browser.close()}
