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
   const page=await context.newPage();page.setDefaultTimeout(live?45000:14500);
   const errors=[];page.on('pageerror',error=>{errors.push(error.message);if(process.env.QM_DIAG)console.error(error.message);});
   if(process.env.QM_DIAG){page.on("requestfailed",r=>console.error(r.url(),r.failure()?.errorText));page.on("response",r=>{if(r.status()>=400||r.url().includes("queue-preview")||r.url().includes("jsdelivr"))console.error(r.status(),r.url());});page.on("console",m=>{if(m.type()==="error")console.error(m.text());});}
   await page.clock.setFixedTime(new Date("2026-12-20T15:57:00Z"));

   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=clinic'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const board=guest.locator(".queue-board"),feedback=page.locator("#preview-feedback");
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const record=(kind,number)=>staff.locator('article.staff-record').filter({has:staff.locator(`input[data-status-kind="${kind}"]`),hasText:number}).first();
   const set=async(kind,number,status)=>{
    const row=record(kind,number);
    await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator('input[value="'+status+'"]').locator("..").click();
   };
   const see=(number)=>board.getByText(number,{exact:true}).first().waitFor();
   const shot=async(el,label)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+label+"-"+width+".png"})};
   const baseline=process.env.QM_BASELINE==="1";
   const lane=staff.locator("#staff-unit-session"),call=staff.locator('[data-act="unit-call"]'),recall=staff.locator('[data-act="unit-recall"]');
   const book=async()=>{
    await nav(guest,"customer","reserve").click();
    await guest.locator('[data-act="unit-choose"][data-id="unit2"]').click();
    await guest.locator('[data-act="unit-book-review"]').click();
    await guest.locator('[data-act="unit-book-final"]').click();
    await guest.getByText("預約編號 P003",{exact:true}).waitFor();
    await guest.getByText(/第二診間/).first().waitFor();
   };
   await book();
   await nav(guest,"customer","queue").click();
   await guest.locator('[data-act="unit-choose"][data-id="unit1"]').click();
   await guest.locator('[data-act="unit-take"]').click();
   await see("C1-16");
   await nav(staff,"staff","queue").click();
   await lane.selectOption("unit1-2026-12-20");
   await page.clock.setFixedTime(new Date("2026-12-20T15:58:59Z"));
   await call.click();
   await feedback.getByText(/已叫號 C1-2/).waitFor();
   await board.getByText("等候中",{exact:true}).waitFor();
   const tryRecall=process.env.QM_EXPIRED_RECALL==="1";
   if(!tryRecall){await recall.click();await feedback.getByText(/已模擬再次叫號/).waitFor();}
   const action=tryRecall?recall:call;
   assert.equal(await action.isEnabled(),true,"staff tab still shows the formerly active controls");
   await page.clock.setFixedTime(new Date("2026-12-20T15:59:00Z"));
   await action.click();
   if(baseline){
    await feedback.getByText(tryRecall?/已模擬再次叫號/:/已叫號 C1-16/).waitFor();
    if(!tryRecall)await board.getByText("已叫號",{exact:true}).waitFor();
   }else{
    await feedback.getByText(/場次已結束.*沒有叫號/).waitFor();
    await board.getByText("等候中",{exact:true}).waitFor();
    const archived=staff.locator(".staff-dash-row").filter({hasText:"C1-16"});
    await archived.getByText("等候中",{exact:true}).waitFor();
   }
   await shot(feedback,tryRecall?"recall-decision":"counter-decision");
   await shot(board,tryRecall?"recall-customer":"customer");
   assert.equal(await call.isEnabled(),false,"expired session cannot be operated after UI refresh");
   await page.clock.setFixedTime(new Date("2026-12-21T01:05:00Z"));
   await nav(staff,"staff","bookings").click();
   await nav(guest,"customer","mine").click();
   await guest.locator('[data-act="open-cross-booking"]').filter({hasText:"P003"}).click();
   await guest.getByText("預約編號 P003",{exact:true}).waitFor();
   await set("reservation","P003","CHECKED_IN");
   await see("C2-17");
   await nav(staff,"staff","queue").click();
   await lane.selectOption("unit2-2026-12-21");
   await call.click();
   await feedback.getByText(/已叫號 C2-17/).waitFor();
   await board.getByText("已叫號",{exact:true}).waitFor();
   await set("ticket","C2-17","COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/我的號碼 C2-17/}).click();
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await shot(board,"next-day-completed");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,tryRecall,expired:"2026-12-20T23:59:00+08:00",previousValidCall:"C1-2",expiredCallPerformed:baseline,newSession:"unit2-2026-12-21",nextDayBooking:"P003",completedAndReopened:"C2-17"}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Do not call a closed clinic session in a stale staff tab");
