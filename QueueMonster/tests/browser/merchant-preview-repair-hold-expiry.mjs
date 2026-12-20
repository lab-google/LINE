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
   const page=await context.newPage();page.setDefaultTimeout(45000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.install({time:new Date("2026-12-19T01:45:00Z")});
   await page.clock.pauseAt(new Date("2026-12-19T01:45:01Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=repair'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');




   const tv=page.frameLocator("#board-preview"),board=guest.locator(".queue-board");
   const baseline=process.env.QM_BASELINE==="1";
   const card=number=>staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+number+"　")})});
   const next=staff.locator('[data-act="call"]').first(),current=tv.locator("#current");
   const set=async(num,value)=>{
    const row=card(num);await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator("label").filter({has:staff.locator('input[value="'+value+'"]')}).click();
   };
   const seeCurrent=async number=>{await page.clock.runFor(80);await current.getByText(number,{exact:true}).waitFor({state:"attached"})};
   const see=(phrase)=>board.getByText(phrase,{exact:true}).first().waitFor();
   const shot=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   await see("R014");const heldAt=await page.evaluate(()=>Date.now());await board.getByRole("button",{name:"保留候位",exact:true}).click();
   await see("保留候位");await card("R014").getByText("保留候位",{exact:true}).first().waitFor();
   await set("R012","COMPLETED");await next.click();
   await seeCurrent("R013");await set("R013","COMPLETED");
   await card("R013").getByText("已完成",{exact:true}).first().waitFor({state:"attached"});
   assert.equal(await next.isDisabled(),true);
   await page.clock.fastForward(heldAt+20*60*1000-100-await page.evaluate(()=>Date.now()));
   assert.equal(await next.isDisabled(),true);
   await page.clock.runFor(200);
   if(!baseline)await card("R014").getByText(/保留已到期/).waitFor();
   assert.equal(await next.isDisabled(),baseline);
   await shot(next.locator("xpath=ancestor::section[1]"),"staff-at-deadline");await shot(board,"guest-at-deadline");
   assert.equal(await tv.locator("#upcoming").getByText("R014",{exact:true}).count(),0);
   if(baseline){await board.getByRole("button",{name:"恢復候位",exact:true}).click();await see("等候中")}
   else{await set("R013","WAITING");await card("R013").getByText("等候中",{exact:true}).first().waitFor();
    await next.click();await seeCurrent("R013");
    await see("等候中");await set("R013","COMPLETED");
   }
   await next.click();await seeCurrent("R014");await see("已叫號");
   await shot(board,"guest-called");
   await set("R014","COMPLETED");await see("您的服務已完成。");
   await board.getByRole("button",{name:"返回歷史紀錄"}).click();
   await guest.getByRole("button",{name:/我的號碼 R014/}).click();await see("您的服務已完成。");
   await guest.locator('[data-nav="customer"][data-tab="queue"]').filter({visible:true}).first().click();
   await guest.getByRole("button",{name:"立即線上取號",exact:true}).click();await see("R015");
   await board.getByRole("button",{name:"保留候位",exact:true}).click();await see("保留候位");
   page.once("dialog",d=>d.message().startsWith("確定取消試用候位 ")?d.accept():d.dismiss());
   await board.getByRole("button",{name:"取消排隊",exact:true}).click();await see("這張號碼已取消，不再參與候位。");
   await page.clock.fastForward(20*60*1000+100);
   assert.equal(await next.isDisabled(),true);await see("這張號碼已取消，不再參與候位。");
   assert.equal(await tv.locator("#upcoming").getByText("R015",{exact:true}).count(),0);
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,baseline,deadlineCallEnabled:!baseline,target:"R014",completed:true,cancelledNeverReentered:"R015"}));
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Repair preview hold expiry");
