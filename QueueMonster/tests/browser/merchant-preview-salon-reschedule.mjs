import assert from "node:assert/strict";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

// Run against the actual static release build; block all remote services.
const dist=process.argv[2];
if(!dist)throw Error("Pass the output directory of build-line-saas.mjs.");
const origin="https://preview-fixture.invalid", root=path.resolve(dist);
const browser=await chromium.launch({...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[];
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
   const page=await context.newPage();page.setDefaultTimeout(7500);
   await page.clock.setFixedTime(new Date("2026-12-18T01:00:00Z"));
   await page.goto(origin+"/queue-preview.html?embed=1&scene=salon",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const evidence=process.env.EVIDENCE_PREFIX,detail=guest.locator('[data-customer-detail="reservation"]');
   const merchant=staff.locator("article.staff-record").filter({hasText:"P003"});
   const edit=detail.getByRole("button",{name:"修改預約日期／人數",exact:true});
   const save=detail.getByRole("button",{name:"儲存預約修改",exact:true});
   const date=guest.locator("#customer-day");
   await date.fill("2026-12-18");
   await guest.locator('[data-slot="14:00"]').click();
   await guest.locator('[data-act="book"]').click();
   await guest.locator('[data-act="book-final"]').click();
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await merchant.getByText(/預約 P003.*14:00/).waitFor();
   assert.equal(await merchant.count(),1);
   if(evidence&&!await edit.isEnabled())await detail.screenshot({path:evidence+"disabled-"+width+".png"});
   assert.equal(await edit.isEnabled(),true,"seller and guest see the same live trial, where an existing appointment can be safely rescheduled");
   await edit.click();
   const time=detail.locator("#edit-book-time"),party=detail.locator("#edit-book-party");
   assert.equal(await time.inputValue(),"14:00");
   assert.equal(await time.locator('option[value="23:00"]').count(),0,"trials must not offer hours unavailable for regular bookings");
   await time.selectOption("10:00");await party.fill("3");await party.press("Tab");
   await detail.getByText(/目前人數超過此時段/).waitFor();
   assert.ok(!await save.isEnabled(),"capacity must account for the other guest booked at 10:00");
   await party.fill("1");await party.press("Tab");await time.selectOption("11:00");
   await page.clock.setFixedTime(new Date("2026-12-18T04:00:00Z"));
   await save.click();
   await detail.getByText("這個時段已停止預約或名額不足。原預約沒有變更，請選其他時段。",{exact:true}).waitFor();
   assert.equal(await time.locator('option[value="11:00"]').count(),0);
   await merchant.getByText(/預約 P003.*14:00/).waitFor();
   if(evidence)await detail.getByRole("heading",{name:"編輯預約資訊"}).locator("..").screenshot({path:evidence+"stale-"+width+".png"});
   await time.selectOption("15:00");await save.click();
   await detail.getByText("15:00",{exact:true}).waitFor();
   assert.equal(await time.count(),0);
   await merchant.getByText(/預約 P003.*15:00/).waitFor();
   assert.equal(await merchant.count(),1);
   if(evidence){await merchant.screenshot({path:evidence+"staff-"+width+".png"});await detail.screenshot({path:evidence+"guest-"+width+".png"});}
   await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/預約 P003/}).click();
   await detail.getByText("15:00",{exact:true}).waitFor();
   console.log(width+"px PASS: appointment → capacity and expired-time recheck → same-number reschedule → merchant and guest history agree");
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Salon booking edit fixture failed");
