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
   const shot=async(el,name)=>{if(evidence)await el.screenshot({path:evidence+name+"-"+width+".png"})};
   const notice=staff.locator("#root [data-trial-arrival]");
   const button=board.getByRole("button",{name:"我已到場（試用）",exact:true});
   const hasStatus=async(card,value)=>await card.locator('input[value="'+value+'"]:checked').waitFor({state:"attached"});
   const finish=async(code)=>{
    const row=card(code);await row.locator("label").filter({has:staff.locator('input[value="COMPLETED"]')}).click();
    await hasStatus(row,"COMPLETED");
   };
   const call=async(code)=>{
    await staff.getByRole("button",{name:"叫下一位",exact:true}).first().click();
    await tv.locator("#current").filter({hasText:code}).waitFor();
    await hasStatus(card(code),"CALLED");
   };
   const seeMine=async(code)=>await board.locator(".queue-board-stat strong").first().getByText(code,{exact:true}).waitFor();
   await seeMine("R014");
   assert.equal(await button.count(),0,"an uncalled guest must not report arrival");
   await finish("R012");
   await call("R013");
   assert.equal(await button.count(),0,"another guest called is not this guest called");
   await finish("R013");
   await call("R014");
   await board.getByText("已叫到您的號碼，請依現場人員指示報到。").waitFor();
   if(baseline){
    assert.equal(await button.count(),0);
    assert.equal(await notice.count(),0);
   }else{
    await shot(board,"customer-action");
    await button.click();
    await board.getByText("到場回報已同步給試用櫃台；請等櫃台安排。",{exact:true}).waitFor();
    await card("R014").getByText("顧客已回報到場（試用）",{exact:true}).waitFor();
    assert.equal(await board.getByText(/依現場人員指示報到/).count(),0);
    assert.equal(await notice.count(),1);
    await hasStatus(card("R014"),"CALLED");
    const mineSection=board.getByRole("button",{name:"重新整理進度",exact:true});
    for(let i=0;i<2;i++)await mineSection.click();
    await card("R014").getByText("顧客已回報到場（試用）",{exact:true}).waitFor();
    assert.equal(await notice.count(),1);
    assert.equal(await button.count(),0);
   }
   assert.equal(await tv.locator("#current").innerText(),"R014");
   await shot(board,"customer-called");await shot(card("R014"),"staff-called");
   await finish("R014");
   await board.getByText("您的服務已完成。").waitFor();
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.locator('[data-act="open-cross-ticket"]').filter({hasText:"R014"}).click();
   await seeMine("R014");await board.getByText("您的服務已完成。").waitFor();
   assert.equal(await notice.count(),0);assert.equal(await button.count(),0);
   await shot(board,"customer-completed");
   const old=card("R014");
   if(!await old.isVisible())await old.locator("xpath=ancestor::details[1]/summary").click();
   await old.locator("label").filter({has:staff.locator('input[value="WAITING"]')}).click();
   await hasStatus(old,"WAITING");
   await call("R014");
   assert.equal(await notice.count(),0,"a new call cannot reuse a prior arrival report");
   if(!baseline)await button.waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,waitedAndCalled:true,arrivedSignal:!baseline,sameCalledNumber:true,customerCompletedHistory:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Trial queue arrival signal");
