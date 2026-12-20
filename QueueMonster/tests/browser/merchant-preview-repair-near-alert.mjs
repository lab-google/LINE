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
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-19T01:00:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=repair'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),tv=page.frameLocator("#board-preview");
   const board=guest.locator(".queue-board"),notice=board.locator("[data-trial-near-alert]"),feedback=page.locator("#preview-feedback");
   const chooser=board.locator("#queue-near-alert-threshold"),save=board.locator('[data-act="save-queue-near-alert"]');
   const call=staff.getByRole("button",{name:"叫下一位",exact:true}).first();
   const mine=(code)=>board.locator(".queue-board-stat strong").first().getByText(code,{exact:true});
   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"});};
   const row=code=>staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+code+"　")})});
   const complete=async code=>{
    const record=row(code);
    await record.locator('input[value="COMPLETED"]').locator("..").click();
    await record.locator('input[value="COMPLETED"]:checked').waitFor({state:"attached"});
   };
   const called=async code=>{
    await call.click();await tv.locator("#current").getByText(code,{exact:true}).waitFor();
   };
   const set=async value=>{
    await chooser.selectOption(value);await save.click();
    await feedback.getByText(/已儲存模擬提醒設定/).waitFor();
    assert.equal(await chooser.inputValue(),value);
   };
   const checkOnce=async()=>{
    await notice.getByText(/R014.*模擬提醒 1 次/).waitFor();
    await notice.getByText(/設定門檻 3 組.*當時前方 1 組/).waitFor();
    assert.equal(await notice.count(),1);
   };
   await mine("R014").waitFor();
   assert.equal(await chooser.inputValue(),"0");assert.equal(await notice.count(),0);
   assert.match(await board.locator(".queue-board-stat").nth(1).innerText(),/2 組/);
   await set("3");
   if(baseline){
    await board.getByText("LINE 接近到號提醒",{exact:true}).waitFor();
    assert.equal(await notice.count(),0,"old trial saves preference but never shows a threshold preview");
   }else{
    await board.getByText("接近到號提醒（試用）",{exact:true}).waitFor();
    await checkOnce();
   }
   await shot(board,"R014-reminder");
   for(let i=0;i<2;i++)await board.getByRole("button",{name:"重新整理進度",exact:true}).click();
   await set("5");
   await board.getByRole("button",{name:"重新整理進度",exact:true}).click();
   await feedback.getByText(/已同步最新試用進度/).waitFor();
   assert.equal(await chooser.inputValue(),"5");
   if(baseline)assert.equal(await notice.count(),0);else await checkOnce();
   await board.getByRole("button",{name:"保留候位",exact:true}).click();
   await board.locator(".queue-board-stat").first().getByText("保留候位",{exact:true}).waitFor();
   assert.equal(await notice.count(),0);assert.equal(await chooser.count(),0);
   await board.getByRole("button",{name:"恢復候位",exact:true}).click();
   await board.getByText("等候中",{exact:true}).waitFor();
   if(!baseline)await checkOnce();
   await complete("R012");await called("R013");
   assert.equal(await tv.locator("[data-trial-near-alert]").count(),0);
   assert.equal(await staff.locator("[data-trial-near-alert]").count(),0);
   await complete("R013");await called("R014");
   await board.getByText("已叫到您的號碼，請依現場人員指示報到。",{exact:true}).waitFor();
   assert.equal(await notice.count(),0);assert.equal(await chooser.count(),0);
   await complete("R014");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.locator('[data-act="open-cross-ticket"]').filter({hasText:"R014"}).click();
   await mine("R014").waitFor();await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   assert.equal(await notice.count(),0);
   await guest.locator('[data-nav="customer"][data-tab="queue"]').filter({visible:true}).first().click();
   await guest.locator('[data-act="take"]').click();
   await mine("R015").waitFor();
   assert.equal(await chooser.inputValue(),"0");assert.equal(await notice.count(),0,"no carried R014 setting or simulated event");
   await shot(board,"R015-default");
   await called("R015");await complete("R015");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,initialThreshold:3,changedThreshold:5,previewCountForR014:baseline?0:1,otherTicketR015OptIn:false,staffAndTVNoPrivateReminder:true,bothCompleted:true,historyR014:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"A repair guest can see only their own browser-local threshold reminder once");
