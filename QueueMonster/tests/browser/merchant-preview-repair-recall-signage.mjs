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


   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const board=guest.locator(".queue-board"),tv=page.frameLocator("#board-preview");
   const tvNotice=tv.locator("[data-trial-recall-board]"),guestNotice=board.locator("[data-trial-recall-guest]");
   const staffFeedback=page.locator("#preview-feedback");
   const card=code=>staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+code+"　")})});
   const hasStatus=async(code,status)=>await card(code).locator('input[data-status-kind="ticket"][value="'+status+'"]:checked').waitFor({state:"attached"});
   const set=async(code,status)=>{
    const row=card(code);
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator("label").filter({has:staff.locator('input[data-status-kind="ticket"][value="'+status+'"]')}).click();
    await hasStatus(code,status);
   };
   const runCall=async code=>{
    await staff.getByRole("button",{name:"叫下一位",exact:true}).first().click();
    await tv.locator("#current").getByText(code,{exact:true}).waitFor();
    await hasStatus(code,"CALLED");
   };
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const clear=async()=>{await tvNotice.waitFor({state:"hidden"});await guestNotice.waitFor({state:"hidden"});};
   const recallButton=staff.getByRole("button",{name:"再叫一次",exact:true}).first();
   const recall=async(code,n,own)=>{
    await recallButton.click();
    await staffFeedback.getByText(new RegExp("已模擬再次叫號 "+code)).waitFor();
    await tv.locator("#current").getByText(code,{exact:true}).waitFor();
    await hasStatus(code,"CALLED");
    if(baseline){
     assert.equal(await tvNotice.count(),0,"old public TV receives no repeat-call cue");
     assert.equal(await guestNotice.count(),0,"old personal queue receives no repeat-call cue");
    }else{
     await tvNotice.getByText("再次叫號 "+code+"（第 "+n+" 次）",{exact:true}).waitFor();
     if(own)await guestNotice.getByText("店家再次叫到您的 "+code+"（第 "+n+" 次），請依現場指示。",{exact:true}).waitFor();
     else assert.equal(await guestNotice.count(),0,"another ticket's repeat must not become my notice");
    }
   };
   await board.locator(".queue-board-stat strong").first().getByText("R014",{exact:true}).waitFor();
   await tv.locator("#current").getByText("R012",{exact:true}).waitFor();
   const upcoming=tv.locator("#upcoming");
   await upcoming.getByText("R014",{exact:true}).waitFor();
   const before=await upcoming.innerText();
   await recall("R012",1,false);
   assert.equal(await upcoming.innerText(),before,"recall does not reorder waiting tickets");
   await hasStatus("R013","WAITING");await hasStatus("R014","WAITING");
   await runCall("R013");await clear();await hasStatus("R012","PASSED");
   await runCall("R014");await clear();await hasStatus("R013","PASSED");
   await recall("R014",1,true);
   await recall("R014",2,true);
   await shot(tv.locator("#current").locator(".."),"counter-board");
   const readout=await tv.locator("#current").evaluate(async el=>{
    // The board fitter runs in a frame after the synchronized state arrives.
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const range=document.createRange();range.selectNodeContents(el);
    const lines=[...range.getClientRects()].map(r=>r.toJSON()),panel=el.parentElement.getBoundingClientRect().toJSON();
    const readable=lines.length===1&&lines.every(r=>r.left>=panel.left&&r.right<=panel.right&&r.top>=panel.top&&r.bottom<=panel.bottom);
    return {readable,lines,panel};
   });
   const readable=readout.readable;
   if(!baseline)assert.ok(readable,"the TV readout must keep the entire called number on one visible line: "+JSON.stringify(readout));
   await shot(board,"own-status");
   const arrival=board.getByRole("button",{name:"我已到場（試用）",exact:true});
   await arrival.click();
   await card("R014").getByText("顧客已回報到場（試用）",{exact:true}).waitFor();
   await set("R014","COMPLETED");
   await clear();
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.locator('[data-act="open-cross-ticket"]').filter({hasText:"R014"}).click();
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await clear();
   await set("R014","WAITING");
   await runCall("R014");await clear();
   if(!baseline)await recall("R014",1,true);
   await set("R014","COMPLETED");await clear();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,repeatVisibleOnTVAndOwnPhone:!baseline,tvNumberAllVisible:readable,otherPassengerNotNotified:true,orderingUnchanged:true,current:"R014",completedInHistory:true,oldBadgeGoneAtSameNumberNewCall:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Repair repeat-call signage and personal status");
