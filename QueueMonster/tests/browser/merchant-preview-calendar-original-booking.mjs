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





   const baseline=process.env.QM_BASELINE==="1",adjacent=process.env.QM_ADJACENT==="1";
   const day="2026-12-20",detail=guest.locator('[data-customer-detail="reservation"]');
   const action=(frame,act)=>frame.locator('[data-act="'+act+'"]').filter({visible:true}).first();
   const tab=(frame,role,name)=>frame.locator('[data-nav="'+role+'"][data-tab="'+name+'"]').filter({visible:true}).first();
   const calendar=(code)=>staff.locator('article.staff-record').filter({hasText:new RegExp('11:00 ・ '+code)});
   const work=(code)=>staff.locator("article.staff-record").filter({has:staff.locator('input[data-status-kind="reservation"]'),hasText:"預約 "+code});
   async function visible(locator){
    await locator.waitFor({state:"attached"});if(!await locator.isVisible())await locator.locator('xpath=ancestor::details[1]/summary').click();
    await locator.waitFor();
   }
   async function shot(locator,label){
    if(!process.env.EVIDENCE_PREFIX)return;
    await visible(locator);
    await locator.evaluate(el=>el.scrollIntoView({block:"center",inline:"center",behavior:"instant"}));
    await page.screenshot({path:process.env.EVIDENCE_PREFIX+label+"-"+width+".png",animations:"disabled"});
   }
   const book=async(code)=>{
    await tab(guest,"customer","reserve").click();await guest.locator("#customer-day").fill(day);
    await guest.locator("#customer-book-name").fill("同名試用客");await guest.locator('[data-slot="11:00"]').click();
    await action(guest,"book").click();await action(guest,"book-final").click();
    await detail.getByText("預約編號 "+code,{exact:true}).waitFor();
   };
   const reopen=async(code)=>{
    await tab(guest,"customer","mine").click();
    await guest.locator('[data-act="open-cross-booking"]').filter({hasText:code}).first().click();
    await detail.getByText("預約編號 "+code,{exact:true}).waitFor();
   };
   const set=async(code,value)=>{const r=work(code);await visible(r);await r.locator('input[data-status-kind="reservation"][value="'+value+'"]').locator('..').click()};
   const openDay=async()=>{
    await tab(staff,"staff","calendar").click();
    await action(staff,"calendar-mode").locator('xpath=..').locator('[data-mode="day"]').click();
    await staff.locator("#calendar-jump-date").fill(day);await action(staff,"calendar-jump").click();
    await calendar("P003").waitFor({state:"attached"});
   };
   await book("P003");await book("P004");await reopen("P003");
   // Preserve a coincidentally matching neighbour in the normal desk's applied filters.
   const search=staff.locator("#staff-booking-search");await visible(search);
   await search.fill("P004");await action(staff,"apply-booking-filter").click();
   await work("P004").waitFor({state:"attached"});assert.equal(await work("P003").count(),0);
   await openDay();await visible(calendar("P003"));assert.match(await calendar("P004").innerText(),/同名試用客/);
   await shot(calendar("P003"),"calendar-before-open");
   const opener=calendar("P003").getByRole("button",{name:"處理預約 P003",exact:true});
   if(baseline){
    assert.equal(await opener.count(),0);
    await tab(staff,"staff","bookings").click();await visible(search);assert.equal(await search.inputValue(),"P004");assert.equal(await work("P003").count(),0);
    await search.fill("P003");await action(staff,"apply-booking-filter").click();
   }else{
    await opener.click();await staff.locator("#calendar-desk-title:focus").waitFor();await visible(work("P003"));assert.equal(await work("P004").count(),0);
    await shot(work("P003"),"original-open");
   }
   await set("P003","CHECKED_IN");await detail.getByRole("heading",{name:"已完成報到",exact:true}).waitFor();
   if(!baseline&&adjacent){
    const back=staff.getByRole("button",{name:"返回預約日曆",exact:true});await back.click();
    await visible(calendar("P003"));assert.equal(await opener.evaluate(b=>document.activeElement===b),true);assert.match(await calendar("P003").innerText(),/已報到/);
    await staff.locator("#calendar-status").selectOption("CONFIRMED");assert.equal(await calendar("P003").count(),0);
    const next=calendar("P004").getByRole("button",{name:"處理預約 P004",exact:true});await next.click();await visible(work("P004"));
    assert.equal(await work("P003").count(),0);await back.click();await visible(calendar("P004"));
    assert.equal(await staff.locator("#calendar-status").inputValue(),"CONFIRMED");assert.equal(await calendar("P003").count(),0);
    await tab(staff,"staff","bookings").click();await visible(search);
    assert.equal(await search.inputValue(),"P004");assert.equal(await work("P003").count(),0);
    await tab(staff,"staff","calendar").click();await staff.locator("#calendar-status").selectOption("ALL");await opener.click();
   }
   await set("P003","COMPLETED");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();await shot(detail,"completed-customer");
   if(!baseline){
    await staff.getByRole("button",{name:"返回預約日曆",exact:true}).click();
    assert.equal(await staff.locator(".booking-calendar-title").innerText(),day);
   }else await openDay();
   await visible(calendar("P003"));assert.match(await calendar("P003").innerText(),/已完成/);assert.match(await calendar("P004").innerText(),/已預約/);
   await shot(calendar("P003"),"completed-calendar");
   await reopen("P004");await detail.getByRole("heading",{name:"預約成功",exact:true}).waitFor();
   await reopen("P003");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   if(!baseline){await tab(staff,"staff","bookings").click();await visible(search);assert.equal(await search.inputValue(),"P004");assert.equal(await work("P003").count(),0);}
   assert.deepEqual(errors,[]);console.log(JSON.stringify({width,baseline,adjacent,record:"P003 checked in and completed; P004 confirmed",date:day}));
  }catch(e){failures.push(e);console.error(width+"px FAIL:",e.stack)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Calendar to an original appointment");
