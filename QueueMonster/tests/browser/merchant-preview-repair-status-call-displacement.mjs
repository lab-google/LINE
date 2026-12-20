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
   await page.clock.setFixedTime(new Date("2026-12-20T01:00:00Z"));

   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=repair'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');





   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const board=guest.locator(".queue-board"),tv=page.frameLocator("#board-preview");
   const number=board.locator(".queue-board-current"),cue=board.locator(".queue-board-note");
   const card=num=>staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+num+"　")})});
   const status=(row,value)=>row.locator('input[data-status-kind="ticket"][value="'+value+'"]');
   const select=(row,value)=>status(row,value).locator("..");
   const open=async row=>{await row.waitFor({state:"attached"});if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();};
   const set=async(row,value)=>{await open(row);await select(row,value).click();};
   const shot=async(node,label)=>{if(evidence)await node.screenshot({path:evidence+label+"-"+width+".png"})};
   const current=async num=>{
    await number.getByText(num,{exact:true}).waitFor();
    if(num!=="—")await tv.locator("#current").getByText(num,{exact:true}).waitFor();
   };
   const fourteen=card("R014"),twelve=card("R012"),thirteen=card("R013");
   await current("R012");
   await open(fourteen);
   const radio=status(fourteen,"CALLED");
   await staff.locator('[data-act="call-selected"]').filter({hasText:/指定叫/}).first().waitFor();
   if(baseline){
    assert.ok(await radio.isEnabled());
    await set(fourteen,"CALLED");
    await current("R014");
    assert.ok(await status(twelve,"PASSED").isChecked());
    await cue.getByText(/已叫到您的號碼/).waitFor();
    await shot(number,"unexpected-current");
    await shot(cue,"guest-before-current-finished");
   }else{
    assert.ok(await radio.isDisabled());
    const warning=fourteen.locator('[data-preview-repair-current-call]');
    await warning.getByText(/先處理 R012/).waitFor();
    await shot(warning,"manual-warning");
    assert.ok(await status(twelve,"CALLED").isChecked());
    assert.ok(await status(fourteen,"WAITING").isChecked());
    assert.doesNotMatch(await cue.innerText(),/已叫到您的號碼/);
    await shot(number,"unexpected-current");
   }
   await page.locator("#reset-preview").click();
   await current("R012");
   await set(twelve,"COMPLETED");
   await current("—");
   await open(fourteen);
   assert.ok(await radio.isEnabled(),"manual status remains usable when no other call is active");
   await set(fourteen,"CALLED");
   await current("R014");
   await cue.getByText(/已叫到您的號碼/).waitFor();
   await guest.getByRole("button",{name:"我已到場（試用）",exact:true}).click();
   await fourteen.getByText("顧客已回報到場（試用）",{exact:true}).waitFor();
   assert.ok(await status(thirteen,"WAITING").isChecked());
   await set(fourteen,"COMPLETED");
   await cue.getByText("您的服務已完成。",{exact:true}).waitFor();
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/我的號碼 R014/}).click();
   await cue.getByText("您的服務已完成。",{exact:true}).waitFor();
   await shot(cue,"guest-history");
   await staff.locator('[data-act="call"]').first().click();
   await current("R013");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,manualCallDisplacedCurrent:baseline,activeBefore:"R012",laterCalled:"R014",normalNext:"R013",arrivalHistoryAndCompletion:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Manual repair call status cannot displace the existing active call");
