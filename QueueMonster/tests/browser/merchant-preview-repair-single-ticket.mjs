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
   const errors=[];page.on("pageerror",error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-18T14:43:00Z"));
   await page.goto(origin+"/queue-preview.html?embed=1&scene=repair",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),tv=page.frameLocator("#board-preview");
   const board=guest.locator(".queue-board");
   const card=code=>staff.locator("article.staff-record").filter({
    has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+code+"　")})
   });
   const titles=code=>guest.getByRole("button",{name:new RegExp("我的號碼 "+code)});
   const see=async current=>{
    await board.locator(".queue-board-stat strong").first().getByText(current,{exact:true}).waitFor();
   };
   const show=async el=>{
    await el.waitFor({state:"attached"});
    if(!await el.isVisible())await el.locator("xpath=ancestor::details[1]/summary").click();
   };
   const radio=(el,state)=>el.locator('input[value="'+state+'"]');
   const set=async(el,state)=>{await show(el);await el.locator("label").filter({has:staff.locator('input[value="'+state+'"]')}).click()};
   const take=async()=>{
    await guest.locator('[data-nav="customer"][data-tab="queue"]').first().click();
    await guest.getByRole("button",{name:"立即線上取號",exact:true}).click();
   };
   const ahead=()=>board.locator(".queue-board-stat strong").last().innerText();
   const queue=()=>tv.locator("#upcoming li").allTextContents();
   const input=el=>el.locator('input[data-delete-kind="ticket"]');
   const capture=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   const e14=card("R014"),e15=card("R015");
   await see("R014");
   page.once("dialog",d=>d.message().startsWith("確定取消試用候位 ")?d.accept():d.dismiss());
   await board.getByRole("button",{name:"取消排隊",exact:true}).click();
   await board.getByText("這張號碼已取消，不再參與候位。",{exact:true}).waitFor();
   await take();await see("R015");
   assert.equal(await ahead(),"2 組");
   const prior=await queue();
   assert.deepEqual(prior,["R013","R015"]);
   await show(e14);
   const locked=await radio(e14,"WAITING").isDisabled();
   if(!locked){
    await set(e14,"WAITING");
    await e14.getByText("等候中",{exact:true}).waitFor();
    await board.getByText("3 組",{exact:true}).waitFor();
   }else{
    for(const state of ["WAITING","HOLD","CALLED"])assert.equal(await radio(e14,state).isDisabled(),true);
    assert.equal(await radio(e14,"COMPLETED").isDisabled(),false);
    await e14.getByText("這位顧客已有有效號碼 R015；請先處理該號碼，才能恢復 R014。",{exact:true}).waitFor();
    assert.equal(await radio(e14,"CANCELLED").isChecked(),true);
   }
   await capture(e14,"merchant-old-ticket");
   await capture(board,"customer-new-ticket");
   await capture(tv.locator("#single-board"),"tv-queue");
   if(!locked){
    const duplicated=await queue();
    assert.deepEqual(duplicated,["R013","R014","R015"]);
    failures.push(Error("Duplicate active ticket in "+width+"px"));
    console.log(JSON.stringify({width,ok:false,locked,ahead:await ahead(),queue:duplicated}));continue;
   }
   assert.deepEqual(await queue(),["R013","R015"]);
   assert.equal(await ahead(),"2 組");
   await guest.getByRole("button",{name:"我的紀錄",exact:true}).click();
   await titles("R014").click();await see("R014");
   await board.getByText("這張號碼已取消，不再參與候位。",{exact:true}).waitFor();
   const call=staff.getByRole("button",{name:"叫下一位",exact:true}).first();
   for(const number of ["R013","R015"]){
    await call.click();await page.locator("#preview-feedback").getByText(new RegExp("已叫號 "+number)).waitFor();
   }
   await set(e15,"COMPLETED");
   await guest.getByRole("button",{name:"我的紀錄",exact:true}).click();
   await titles("R015").click();await see("R015");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await capture(board,"customer-completed");
   await set(card("R013"),"WAITING");
   await show(e14);assert.equal(await radio(e14,"WAITING").isDisabled(),false);
   await set(e14,"WAITING");
   await tv.locator("#upcoming").getByText("R014",{exact:true}).waitFor();
   assert.deepEqual(await queue(),["R013","R014"]);
   // Hiding the restored ticket must not reopen it while a replacement is active.
   await input(e14).check();
   await take();await see("R016");
   await show(e14);
   assert.equal(await input(e14).isDisabled(),true);
   await e14.getByText(/已有有效號碼 R016/).waitFor();
   await set(card("R016"),"COMPLETED");
   await show(e14);assert.equal(await input(e14).isDisabled(),false);
   await input(e14).uncheck();
   await tv.locator("#upcoming").getByText("R014",{exact:true}).waitFor();
   assert.deepEqual(await queue(),["R013","R014"]);
   await capture(tv.locator("#single-board"),"tv-corrected-after-free");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,ok:true,locked,protectedAhead:"2 組",normalCallAndCompletion:true,recoverAfterClosingReplacement:true,hiddenRestoreProtected:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Repair single active ticket flow failed");
