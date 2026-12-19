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
   const nav=tab=>guest.locator('[data-nav="customer"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const room=staff.locator('section.card').filter({has:staff.locator("summary").filter({hasText:"取號場次管理"})});
   const mode=room.locator('strong').first();
   const take=guest.locator('[data-act="take"]');
   const oldNumber="R014",newNumber="R015";
   const board=guest.locator('.queue-board');
   const tv=page.frameLocator("#board-preview");
   const exactRow=(n,status)=>staff.locator("article.staff-record")
     .filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+n+"　")})})
     .filter({has:staff.locator('input[value="'+status+'"]:checked')});
   const show=async(el)=>{await el.waitFor({state:"attached"});if(!await el.isVisible())await el.locator("xpath=ancestor::details[1]/summary").click()};
   const staffState=async(n,old,next)=>{
    const row=exactRow(n,old);await show(row);
    await row.locator("label").filter({has:staff.locator('input[value="'+next+'"]')}).click();
    await exactRow(n,next).waitFor({state:"attached"});
   };
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const notices=[];
   let accept=false;
   page.on("dialog",async d=>{notices.push(d.message());if(accept)await d.accept();else await d.dismiss()});
   const choose=(code)=>room.locator('[data-act="set-queue-session"][data-session-code="'+code+'"]').click();
   const expectMode=value=>mode.getByText(value,{exact:true}).waitFor();
   const existing=board.locator(".queue-board-stat strong").first();
   const paused=guest.getByText(/門市目前休場，暫停新取號/);
   const openCopy=guest.getByText("現在可在網站上取得號碼。",{exact:true});
   await room.locator("summary").click();
   await expectMode("早場");
   await existing.getByText(oldNumber,{exact:true}).waitFor();
   if(!baseline){
    await choose("REST");await expectMode("早場");
    assert.equal(notices.length,1);
    assert.match(notices[0],/切換至「休場」.*只影響新取號.*不會重設既有號碼/);
   }
   accept=true;
   await choose("REST");await expectMode("休場");
   if(baseline)assert.equal(notices.length,0,"old booth switches without warning");
   await nav("queue").click();await paused.waitFor();
   await guest.getByRole("heading",{name:"我的現場號碼",exact:true}).waitFor();
   await guest.locator(".ticket").getByText(oldNumber,{exact:true}).waitFor();
   // Existing tickets keep the same order, and the counter can call and finish them.
   await tv.locator("#current").getByText("R012",{exact:true}).waitFor();
   await tv.locator("#upcoming").getByText(oldNumber,{exact:true}).waitFor();
   await staffState(oldNumber,"WAITING","CALLED");
   await tv.locator("#current").getByText(oldNumber,{exact:true}).waitFor();
   await staffState(oldNumber,"CALLED","COMPLETED");
   await take.waitFor({state:"visible"});
   assert.ok(await take.isDisabled(),"new tickets remain blocked while the track is paused");
   await paused.waitFor();
   if(baseline)await openCopy.waitFor();
   else{
    assert.equal(await openCopy.count(),0);
    await guest.getByText("可先填寫人數，等門市恢復後再取號。",{exact:true}).waitFor();
   }
   await guest.locator("#customer-queue-party").fill("3");
   assert.ok(await take.isDisabled(),"editing a party does not reopen the paused queue");
   const box=take.locator("xpath=ancestor::section[1]");
   const pauseCapture=paused.locator("xpath=..");
   await shot(pauseCapture,"paused-customer");
   if(!baseline){
    const promptCount=notices.length;accept=false;
    await choose("AFTERNOON");await expectMode("休場");await paused.waitFor();
    assert.equal(notices.length,promptCount+1);
   }
   accept=true;await choose("AFTERNOON");await expectMode("午場");
   await openCopy.waitFor();assert.equal(await paused.count(),0);
   assert.ok(await take.isEnabled());
   assert.equal(await guest.locator("#customer-queue-party").inputValue(),"3");
   await shot(box,"reopened-form");
   await take.click();await existing.getByText(newNumber,{exact:true}).waitFor();
   await tv.locator("#upcoming").getByText(newNumber,{exact:true}).waitFor();
   await show(exactRow(newNumber,"WAITING"));
   await exactRow(newNumber,"WAITING").getByText(/3 人／組/).waitFor();
   await staffState(newNumber,"WAITING","CALLED");
   await tv.locator("#current").getByText(newNumber,{exact:true}).waitFor();
   await staffState(newNumber,"CALLED","COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   for(const n of [oldNumber,newNumber]){
    const entry=guest.locator('[data-act="open-cross-ticket"]').filter({hasText:n});
    await entry.click();
    await existing.getByText(n,{exact:true}).waitFor();
    await board.getByText("您的服務已完成。",{exact:true}).waitFor();
    await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   }
   await shot(guest.locator('[data-act="open-cross-ticket"]').filter({hasText:newNumber}).locator("xpath=.."),"completed-history");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,audit:"old R014 completed during rest; no new tickets; reopened afternoon created R015; both independently completed",warnedOnBothSwitches:!baseline,contradictoryCopy:baseline}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Trial repair session switch");
