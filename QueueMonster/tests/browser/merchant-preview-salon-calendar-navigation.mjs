import assert from "node:assert/strict";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

// Run against the actual static release build; block all remote services.
const dist=process.argv[2], live=dist==="live", current=live&&process.env.QM_CURRENT==="1";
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
   const page=await context.newPage();page.setDefaultTimeout(10000);
   const errors=[];page.on("pageerror",error=>errors.push(error.message));
   if(!current)await page.clock.setFixedTime(new Date("2028-01-30T01:00:00Z"));
   await page.goto(origin+siteBase+"queue-preview.html?embed=1&scene=salon"+(live?"&qa="+Date.now():""),{waitUntil:"domcontentloaded"});
   const expectedBuild=process.env.QM_EXPECTED_BUILD;
   if(expectedBuild){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute("content"),expectedBuild);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute("src"),new RegExp("build="+expectedBuild));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const evidence=process.env.EVIDENCE_PREFIX;
   const shot=async (locator,label)=>{if(evidence)await locator.screenshot({path:evidence+label+"-"+width+".png"})};
   if(!current){
   await guest.locator("#customer-day").fill("2028-02-15");
   await guest.locator('[data-slot="14:00"]').click();
   await guest.locator('[data-act="book"]').click();
   await guest.locator('[data-act="book-final"]').click();
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await detail.getByText("14:00",{exact:true}).waitFor();
   await shot(detail,"customer");
   }

   await staff.locator('[data-nav="staff"][data-tab="calendar"]').first().click();
   const calendar=staff.locator(".booking-calendar-title");
   const jump=async day=>{
    await staff.locator("#calendar-jump-date").fill(day);
    await staff.locator('[data-act="calendar-jump"]').click();
   };
   await jump("2028-01-31");
   assert.equal(await calendar.innerText(),"2028 年 1 月");
   await staff.locator('[data-act="calendar-next"]').click();
   if(await calendar.innerText()!=="2028 年 2 月"){
    await shot(staff.locator(".booking-calendar-title").locator(".."),"merchant-skipped");
   }
   assert.equal(await calendar.innerText(),"2028 年 2 月","January 31 must not skip February");
   if(!current){
   await staff.getByRole("gridcell",{name:"2028-02-15，共 1 筆預約"}).click();
   assert.equal(await calendar.innerText(),"2028-02-15");
   const row=staff.locator("article.staff-record").filter({hasText:"P003"});
   assert.match(await row.innerText(),/2028-02-15 14:00.*P003/);
   await shot(row,"merchant-found");
   }

   await staff.locator('[data-act="calendar-mode"][data-mode="month"]').click();
   await jump("2028-03-31");
   assert.equal(await calendar.innerText(),"2028 年 3 月");
   await staff.locator('[data-act="calendar-prev"]').click();
   assert.equal(await calendar.innerText(),"2028 年 2 月","March 31 must move back to February");
   await staff.getByRole("gridcell",{name:"2028-02-29，共 0 筆預約"}).waitFor();
   await shot(calendar.locator(".."),"merchant-month");
   assert.deepEqual(errors,[]);
   console.log(width+(current?": true public clock; both month directions and leap day work":": P003 February 15 at 14:00 matches in customer and merchant; both month directions and leap day work"));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Salon trial calendar navigation failed");
