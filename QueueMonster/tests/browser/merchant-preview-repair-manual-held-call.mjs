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
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=repair'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1", evidence=process.env.EVIDENCE_PREFIX;
   const board=guest.locator(".queue-board"),tv=page.frameLocator("#board-preview");
   const card=(code)=>staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+code+"　")})});
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const current=tv.locator("#current"),upcoming=tv.locator("#upcoming");
   const row=card("R014"),called=row.locator('input[data-status-kind="ticket"][value="CALLED"]');
   const show=async el=>{await el.waitFor({state:"attached"});if(!await el.isVisible())await el.locator("xpath=ancestor::details[1]/summary").click()};
   const state=async (el,value)=>await el.locator('input[data-status-kind="ticket"][value="'+value+'"]:checked').waitFor({state:"attached"});
   const set=async (el,value)=>{await show(el);await el.locator("label").filter({has:staff.locator('input[data-status-kind="ticket"][value="'+value+'"]')}).click();await state(el,value)};
   const seeCurrent=async code=>await current.getByText(code,{exact:true}).waitFor();
   const start=async code=>{await staff.locator('[data-act="call"]').first().click();await seeCurrent(code)};
   const heldCallNotice=row.getByText(/這張號碼正在保留；請先恢復候位/);
   await board.getByText("R014",{exact:true}).first().waitFor();
   await seeCurrent("R012");
   await board.getByRole("button",{name:"保留候位",exact:true}).click();
   await board.getByText(/您的候位已暫時保留/).waitFor();
   await state(row,"HOLD");await show(row);
   await shot(row,"staff-held");
   if(baseline){
    assert.equal(await called.isEnabled(),true);
    await set(row,"CALLED");await seeCurrent("R014");
    await board.getByText(/已叫到您的號碼/).waitFor();
    await state(card("R012"),"PASSED");
    await shot(board,"guest-incorrectly-called");
    await set(row,"HOLD");
   }else{
    assert.equal(await called.isDisabled(),true);await heldCallNotice.waitFor();
    await seeCurrent("R012");await state(card("R012"),"CALLED");
    assert.equal(await upcoming.getByText("R014",{exact:true}).count(),0);
    await shot(board,"guest-still-held");
   }
   await board.getByText(/您的候位已暫時保留/).waitFor();
   await board.getByRole("button",{name:"恢復候位",exact:true}).click();
   await state(row,"WAITING");
   await upcoming.getByText("R014",{exact:true}).waitFor();
   assert.deepEqual(await upcoming.locator("li").allTextContents(),["R013","R014"]);
   await set(card("R012"),"COMPLETED");await start("R013");
   await set(card("R013"),"COMPLETED");await start("R014");
   await board.getByText(/已叫到您的號碼/).waitFor();
   await set(row,"COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.locator('[data-act="open-cross-ticket"]').filter({hasText:"R014"}).click();
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await shot(board,"guest-history-completed");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,heldCallBypass:baseline,priorCallPreserved:!baseline,fifoAfterResume:["R013","R014"],guestHistoryCompleted:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Repair manual call during hold");
