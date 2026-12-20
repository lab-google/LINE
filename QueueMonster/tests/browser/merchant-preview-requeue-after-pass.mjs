import assert from "node:assert/strict";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

// Run against the actual static release build; block all remote services.
const dist=process.argv[2];
if(!dist)throw Error("Pass the output directory of build-line-saas.mjs.");
const origin="https://preview-fixture.invalid", root=path.resolve(dist);
const browser=await chromium.launch({...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[];
try{
 for(const [width,height] of [[390,844],[1366,768]]){
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:"block"});
  try{
   await context.route("**/*",async route=>{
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
   const page=await context.newPage();page.setDefaultTimeout(7000);
   page.on("dialog",dialog=>dialog.message().startsWith("確定取消試用候位 ")?dialog.accept():dialog.dismiss());
   await page.goto(origin+"/queue-preview.html?embed=1&scene=repair",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const board=guest.locator(".queue-board"),card=code=>staff.locator("article.staff-record").filter({
    has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+code+"　")})
   });
   const status=txt=>board.getByText(txt,{exact:true}).first().waitFor();
   const next=staff.getByRole("button",{name:"叫下一位",exact:true}).first();
   const take=async()=>{
    await guest.locator("#customer-queue-party").fill("2");
    await guest.getByRole("button",{name:"立即線上取號",exact:true}).click();
   };
   // Free the default fixture ticket, then create the ticket used in this test.
   await board.getByRole("button",{name:"取消排隊",exact:true}).click();
   await status("已取消");
   await guest.locator('[data-nav="customer"][data-tab="queue"]').first().click();await take();
   await status("R015");await status("等候中");
   await next.click();await page.locator("#preview-feedback").getByText(/已叫號 R013/).waitFor();
   await next.click();await status("已叫號");
   await card("R015").locator('label').filter({has:staff.locator('input[value="PASSED"]')}).click();
   await status("已過號");
   if(process.env.EVIDENCE_PREFIX)await board.screenshot({path:process.env.EVIDENCE_PREFIX+"passed-"+width+".png"});
   const restart=board.getByRole("button",{name:"前往重新取號",exact:true});
   assert.equal(await restart.count(),0,"do not offer another ticket before a passed one is cancelled");
   await board.getByRole("button",{name:"取消排隊",exact:true}).click();await status("已取消");
   if(process.env.EVIDENCE_PREFIX)await board.screenshot({path:process.env.EVIDENCE_PREFIX+"cancelled-"+width+".png"});
   assert.ok(await restart.isVisible(),"confirmed cancellation should give a direct, non-mutating route to the number form");
   await restart.click();
   await guest.locator("#customer-queue-party").waitFor();
   assert.equal(await board.count(),0,"clicking the button opens the form without issuing another ticket");
   assert.equal(await card("R016").count(),0);
   await take();await status("R016");await status("等候中");
   assert.equal(await card("R015").getByText("已取消",{exact:true}).first().count(),1);
   if(process.env.EVIDENCE_PREFIX)await board.screenshot({path:process.env.EVIDENCE_PREFIX+"new-"+width+".png"});
   console.log(width+"px PASS: new number → called → missed → confirm cancellation → return to form → separate new number");
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Requeue fixture failed");
