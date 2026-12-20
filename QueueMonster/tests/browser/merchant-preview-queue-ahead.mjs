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
   const board=guest.locator(".queue-board"),card=code=>staff.locator("article.staff-record").filter({hasText:code}).first();
   const status=txt=>board.getByText(txt,{exact:true}).first().waitFor();
   const next=staff.getByRole("button",{name:"叫下一位",exact:true}).first();
   const live=staff.locator(".queue-status-summary");
   const ahead=board.locator(".queue-board-stat").filter({hasText:"前面還有"}).locator("strong");
   const set=(n,state)=>card(n).locator("label").filter({has:staff.locator('input[value="'+state+'"]')}).click();
   const ev=process.env.EVIDENCE_PREFIX;
   // Clear the one pre-seeded personal number and take our own fresh number.
   await board.getByRole("button",{name:"取消排隊",exact:true}).click();await status("已取消");
   await guest.locator('[data-nav="customer"][data-tab="queue"]').filter({visible:true}).first().click();
   await guest.locator("#customer-queue-party").fill("2");
   await guest.getByRole("button",{name:"立即線上取號",exact:true}).click();
   await status("R015");await status("等候中");await live.getByText("R012",{exact:true}).waitFor();
   const before=await ahead.innerText();
   if(ev){await board.screenshot({path:ev+"guest-"+width+".png"});await live.screenshot({path:ev+"staff-"+width+".png"});}
   await set("R012","COMPLETED");
   await live.getByText("—",{exact:true}).waitFor();await board.getByText("目前尚未開始叫號",{exact:true}).waitFor();
   const afterCompleted=await ahead.innerText();
   await next.click();await board.locator(".queue-board-current").getByText("R013",{exact:true}).waitFor();
   const duringSecond=await ahead.innerText();
   await set("R013","COMPLETED");await board.getByText("目前尚未開始叫號",{exact:true}).waitFor();
   const beforeOwnCall=await ahead.innerText();
   await next.click();await status("已叫號");
   const calledOwn=await ahead.innerText();
   await set("R015","COMPLETED");await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   const afterOwn=await ahead.innerText();
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/我的號碼 R015/}).click();
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   assert.deepEqual([before,afterCompleted,duringSecond,beforeOwnCall,calledOwn,afterOwn],
     ["2 組","1 組","1 組","0 組","0 組","—"],
     "WAITING counts earlier waits plus unfinished service; when called the number is zero, when done no position");
   console.log(width+"px PASS: issued → 2 groups → complete prior group → 1 → keep 1 while another group is called → 0 → own call → finish in history");
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Queue-ahead fixture failed");
