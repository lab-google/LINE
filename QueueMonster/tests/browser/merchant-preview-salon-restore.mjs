import assert from "node:assert/strict";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

// Run against the actual static release build; block all remote services.
const dist=process.argv[2];
if(!dist)throw Error("Pass the output directory of build-line-saas.mjs.");
const origin="https://preview-fixture.invalid", root=path.resolve(dist);
const browser=await chromium.launch({...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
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
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   page.on("dialog",dialog=>dialog.accept());
   await page.clock.setFixedTime(new Date("2026-12-18T12:42:00Z"));
   await page.goto(origin+"/queue-preview.html?embed=1&scene=salon",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const card=number=>staff.locator("article.staff-record").filter({hasText:new RegExp("預約 "+number)});
   const choice=(number,status)=>card(number).locator('label:has(input[data-status-kind="reservation"][value="'+status+'"])');
   const selected=(number,status)=>card(number).locator('input[data-status-kind="reservation"][value="'+status+'"]').isChecked();
   const action=async(number,status)=>await choice(number,status).click();
   const date="2026-12-19",time="09:00";
   const book=async(number,name)=>{
    await guest.getByRole("button",{name:"線上預約",exact:true}).click();
    await guest.locator("#customer-day").fill(date);
    await guest.locator("#customer-party").fill("3");
    await guest.locator("#customer-book-name").fill(name);
    await guest.locator('[data-slot="'+time+'"]').click();
    await guest.locator('[data-act="book"]').click();
    await guest.locator('[data-act="book-final"]').click();
    await detail.getByText("預約編號 "+number,{exact:true}).waitFor();
    await card(number).waitFor();
   };
   const openPanel=async regex=>{
    const summary=staff.locator("summary").filter({hasText:regex}).first();
    if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();
   };
   const goDetail=async number=>{
    await guest.getByRole("button",{name:"我的紀錄",exact:true}).click();
    await guest.getByRole("button",{name:new RegExp("預約 "+number)}).click();
    await detail.getByText("預約編號 "+number,{exact:true}).waitFor();
   };
   const capture=async (target,name)=>{if(process.env.EVIDENCE_PREFIX)await target.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"});};
   await book("P003","試用顧客甲");
   await detail.getByRole("button",{name:"取消預約",exact:true}).click();
   await detail.getByRole("heading",{name:"預約已取消",exact:true}).waitFor();
   await book("P004","試用顧客乙");
   await openPanel(/^已處理預約（/);
   await action("P003","CONFIRMED");
   await openPanel(/^已處理預約（/);
   const sourceOldCancelled=await selected("P003","CANCELLED");
   const refusal=await card("P003").getByRole("alert").count();
   const p004Unaffected=await selected("P004","CONFIRMED");
   await capture(card("P003"),"restore-staff");
   await goDetail("P003");
   const customerStillCancelled=await detail.getByRole("heading",{name:"預約已取消",exact:true}).isVisible();
   await capture(detail,"restore-guest");
   await goDetail("P004");
   await detail.getByRole("button",{name:"取消預約",exact:true}).click();
   await detail.getByRole("heading",{name:"預約已取消",exact:true}).waitFor();
   if(sourceOldCancelled){
    await openPanel(/^已處理預約（/);
    await action("P003","CONFIRMED");
   }
   assert.ok(await selected("P003","CONFIRMED"),"original appointment is restorable after the seat reopens");
   await goDetail("P003");
   await detail.getByText(time,{exact:true}).waitFor();
   assert.equal(await detail.getByRole("heading",{name:"預約已取消",exact:true}).isVisible(),false);
   await capture(detail,"recovered-guest");
   // Unhiding an active appointment uses the same live capacity check.
   const hide=n=>card(n).locator("label:has(input[data-delete-kind='reservation'])");
   await hide("P003").click();
   await book("P005","試用顧客丙");
   await openPanel(/^已刪除預約（/);
   await hide("P003").click();
   await openPanel(/^已刪除預約（/);
   const hiddenGuard=await card("P003").locator("input[data-delete-kind='reservation']").isChecked();
   const hiddenMessage=await card("P003").getByRole("alert").count();
   await capture(card("P003"),"unhide-staff");
   await goDetail("P005");
   assert.ok(await selected("P005","CONFIRMED"));
   assert.deepEqual(errors,[]);
   const ok=sourceOldCancelled&&refusal===1&&p004Unaffected&&customerStillCancelled&&hiddenGuard&&hiddenMessage===1;
   console.log(JSON.stringify({width,ok,sourceOldCancelled,refusal,p004Unaffected,customerStillCancelled,hiddenGuard,hiddenMessage}));
   if(!ok)process.exitCode=1;
  }finally{await context.close()}
 }
}finally{await browser.close()}
