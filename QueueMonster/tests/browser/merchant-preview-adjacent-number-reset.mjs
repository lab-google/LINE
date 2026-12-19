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

   for(const scene of ["clinic","salon","breakfast"]){
    const expected=process.env.QM_EXPECTED_BUILD;
    await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene='+scene+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
    if(expected)assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');
    const reset=staff.locator('[data-act="reset-serial"]');
    if(scene==="breakfast"){
     await staff.getByText("B001",{exact:true}).first().waitFor();
     assert.equal(await reset.count(),0);
     continue;
    }
    const appointment=staff.locator("article.staff-record").filter({hasText:"預約 P001"});
    const show=async(el)=>{await el.waitFor({state:"attached"});if(!await el.isVisible())await el.locator("xpath=ancestor::details[1]/summary").click()};
    await show(appointment);
    assert.equal(await reset.count(),1);
    assert.equal(await reset.getAttribute("data-kind"),"booking");
    const prompt=async(accept)=>{
     const result=new Promise((resolve,reject)=>page.once("dialog",async dialog=>{
      try{const text=dialog.message();if(accept)await dialog.accept();else await dialog.dismiss();resolve(text)}catch(e){reject(e);}
     }));
     await show(reset);await reset.click();
     assert.equal(await result,"重置試用流水號？既有號碼不變。");
    };
    await prompt(false);
    assert.doesNotMatch(await page.locator("#preview-feedback").innerText(),/已重置試用流水號/);
    await prompt(true);
    await page.locator("#preview-feedback").getByText(/已重置試用流水號。/).waitFor();
    assert.doesNotMatch(await page.locator("#preview-feedback").innerText(),/批次/);
    await show(appointment);
    const mine=guest.locator('[data-nav="customer"][data-tab="mine"]').filter({visible:true}).first();
    await mine.click();
    await guest.locator('[data-act="open-cross-booking"]').filter({hasText:"P001"}).click();
    const detail=guest.locator('[data-customer-detail="reservation"]');
    await detail.getByText("預約編號 P001",{exact:true}).waitFor();
    assert.equal(await detail.getByText(/試用編號批次/).count(),0);
    if(process.env.EVIDENCE_PREFIX)await detail.screenshot({path:process.env.EVIDENCE_PREFIX+scene+"-"+width+".png"});
    if(scene==="clinic"){
     await staff.locator('[data-nav="staff"][data-tab="queue"]').filter({visible:true}).first().click();
     await staff.getByRole("button",{name:"叫下一位",exact:true}).first().waitFor();
     assert.equal(await reset.count(),0,"clinic lane queue does not provide a general numbering reset");
    }
   }
   assert.deepEqual(errors,[]);
   console.log(width+"px PASS: clinic and salon legacy booking reset/cancel preserved and P001 unchanged; clinic queue and breakfast expose no additional reset.");
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Adjacent trial numbering behavior");
