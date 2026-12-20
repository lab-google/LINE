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
   const page=await context.newPage();page.setDefaultTimeout(45000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.install({time:new Date("2026-12-20T01:00:00Z")});
   await page.clock.pauseAt(new Date("2026-12-20T01:00:01Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=repair'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),tv=page.frameLocator("#board-preview");
   const board=guest.locator(".queue-board"), status=board.locator(".queue-board-stat").first();
   const next=staff.locator('[data-act="call"]').first(),current=tv.locator("#current");
   const hint=board.locator("[data-trial-guest-hold]"),resume=board.getByRole("button",{name:"恢復候位",exact:true});
   const baseline=process.env.QM_BASELINE==="1";
   const card=number=>staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+number+"　")})});
   const seeCurrent=async number=>{await page.clock.runFor(80);await current.getByText(number,{exact:true}).waitFor({state:"attached"})};
   const set=async(num,value)=>{
    const row=card(num);await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator('input[value="'+value+'"]').locator("..").click();
   };
   const shot=async(el,label)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+label+"-"+width+".png"});};
   await status.getByText("R014",{exact:true}).waitFor();
   const heldAt=await page.evaluate(()=>Date.now());
   const cutoff=heldAt+20*60*1000;
   const timestamp=new Date(cutoff).toISOString();
   await board.getByRole("button",{name:"保留候位",exact:true}).click();
   await status.getByText("保留候位",{exact:true}).waitFor();
   await card("R014").getByText("保留候位",{exact:true}).first().waitFor();
   if(baseline){
    assert.equal(await hint.count(),0);
    await board.locator(".queue-board-note").getByText(/您的候位已暫時保留/).waitFor();
   }else{
    await hint.getByText(/保留至/).waitFor();
    assert.equal(await hint.locator("time").getAttribute("datetime"),timestamp);
    assert.match(await hint.locator("time").innerText(),/09:20:01/);
    await hint.getByText(/台灣時間/).waitFor();
   }
   await shot(board,"still-held");
   await set("R012","COMPLETED");await next.click();await seeCurrent("R013");
   await set("R013","COMPLETED");await card("R013").getByText("已完成",{exact:true}).first().waitFor({state:"attached"});
   assert.equal(await next.isDisabled(),true);
   await page.clock.fastForward(cutoff-1-await page.evaluate(()=>Date.now()));
   if(!baseline)assert.equal(await hint.getAttribute("data-hold-phase"),"holding");
   await resume.focus();
   await page.clock.runFor(1);
   await card("R014").getByText(/保留已到期/).waitFor();
   assert.equal(await next.isEnabled(),true);
   if(baseline){
    assert.equal(await hint.count(),0);
    await board.locator(".queue-board-note").getByText(/您的候位已暫時保留/).waitFor();
   }else{
    await hint.getByText(/保留期限已到/).waitFor();
    assert.match(await hint.innerText(),/下次叫號.*放回隊尾/);
    assert.equal(await hint.getAttribute("data-hold-phase"),"expired");
    assert.equal(await resume.evaluate(el=>el===document.activeElement),true,"the local expiry update must not steal keyboard focus");
   }
   await status.getByText("保留候位",{exact:true}).waitFor();
   assert.equal(await tv.locator("#upcoming").getByText("R014",{exact:true}).count(),0);
   await shot(board,"at-deadline");
   await set("R013","WAITING");
   await card("R013").getByText("等候中",{exact:true}).first().waitFor();
   await next.click();await seeCurrent("R013");
   await status.getByText("等候中",{exact:true}).waitFor();
   assert.equal(await hint.count(),0);
   await set("R013","COMPLETED");await next.click();await seeCurrent("R014");
   await status.getByText("已叫號",{exact:true}).waitFor();
   await set("R014","COMPLETED");await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/我的號碼 R014/}).click();await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   assert.equal(await hint.count(),0);
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,guestReceivesAbsoluteAndExpiredStatus:!baseline,taipeiCutoff:timestamp,stillHeldUntilStaffCalls:true,priorNumberServedFirst:"R013",sameTicketCompletedAndReopened:"R014",noPublicHoldDeadline:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Held customer sees the exact deadline without changing queue behavior");
