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
   await page.clock.setFixedTime(new Date("2026-12-19T01:00:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=salon'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1", evidence=process.env.EVIDENCE_PREFIX;
   const nav=guest.locator('[data-nav="customer"][data-tab="reserve"]').filter({visible:true}).first();
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const bookings=number=>staff.locator("article.staff-record").filter({hasText:"預約 "+number});
   const sameName="試用同名顧客";
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const book=async(number,time)=>{
    await nav.click();await guest.locator("#customer-day").fill("2026-12-19");
    await guest.locator("#customer-book-name").fill(sameName);
    await guest.locator('[data-slot="'+time+'"]').click();
    await guest.locator('[data-act="book"]').click();await guest.locator('[data-act="book-final"]').click();
    await detail.getByText("預約編號 "+number,{exact:true}).waitFor();await detail.getByText(time,{exact:true}).waitFor();
   };
   const set=async (number,value)=>{
    const row=bookings(number).first();await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+value+'"]')}).click();
    await row.locator('input[data-status-kind="reservation"][value="'+value+'"]:checked').waitFor({state:"attached"});
   };
   await book("P003","14:00");
   page.once("dialog",d=>/取消模擬預約/.test(d.message())?d.accept():d.dismiss());
   await detail.getByRole("button",{name:"取消預約",exact:true}).click();
   await detail.getByRole("heading",{name:"預約已取消",exact:true}).waitFor();
   await book("P004","15:00");
   await set("P004","CHECKED_IN");await detail.getByRole("heading",{name:"已完成報到",exact:true}).waitFor();
   await set("P004","COMPLETED");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   const search=staff.locator("#historical-booking-search"),result=staff.locator("#historical-booking-results");
   const panel=search.locator("xpath=ancestor::section[1]");
   if(!await search.isVisible())await panel.locator("summary").click();
   const query=staff.locator('[data-act="historical-search"]');
   const match=number=>result.locator("article.staff-record").filter({hasText:"預約 "+number});
   await search.fill(sameName);
   if(baseline){
    assert.equal(await query.isDisabled(),true);
    assert.equal(await result.locator("article.staff-record").count(),0);
    await shot(panel,"blocked-history");
    await staff.locator("#staff-booking-search").fill(sameName);await staff.locator('[data-act="apply-booking-filter"]').click();
    for(const number of ["P003","P004"])await bookings(number).first().waitFor({state:"attached"});
   }else{
    assert.equal(await query.isEnabled(),true);await query.click();
    await match("P003").getByText("已取消",{exact:true}).waitFor();
    await match("P004").getByText("已完成",{exact:true}).waitFor();
    await shot(panel,"distinct-results");
    await search.fill("P003");
    assert.ok(!await result.isVisible(),"stale results are hidden until this query is applied");
    await staff.locator("#historical-booking-from").fill("2026-12-19");
    await staff.locator("#historical-booking-to").fill("2026-12-19");
    await staff.locator("#historical-booking-status").selectOption("CANCELLED");
    await query.click();
    await match("P003").getByText("已取消",{exact:true}).waitFor();
    assert.equal(await result.locator("article.staff-record").count(),1);
    assert.match(await match("P003").innerText(),/14:00/);
    assert.equal(await match("P004").count(),0);
    assert.equal(await result.locator('a[href^="tel:"],button[data-status-kind],input[data-status-kind]').count(),0);
    assert.equal(await panel.locator('[data-act="historical-export"]').count(),0);
    await shot(panel,"exact-old-visit");
    await staff.locator("#historical-booking-status").selectOption("COMPLETED");await query.click();
    await result.getByText("沒有符合條件的預約。",{exact:true}).waitFor();
    await staff.locator("#historical-booking-from").fill("2026-12-20");await query.click();
    await result.getByRole("alert").getByText("結束日期不能早於開始日期。",{exact:true}).waitFor();
    await panel.locator('[data-act="historical-reset"]').click();
    await match("P003").waitFor();await match("P004").waitFor();
    assert.equal(await search.inputValue(),"");
   }
   await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/預約 P003/}).click();
   await detail.getByRole("heading",{name:"預約已取消",exact:true}).waitFor();
   await detail.getByText("14:00",{exact:true}).waitFor();
   await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/預約 P004/}).click();
   await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await detail.getByText("15:00",{exact:true}).waitFor();
   await shot(detail,"customer-history");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,advancedSearchAvailable:!baseline,cancelled:"P003 14:00",completed:"P004 15:00",customerHistoryVerified:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Salon read-only history");
