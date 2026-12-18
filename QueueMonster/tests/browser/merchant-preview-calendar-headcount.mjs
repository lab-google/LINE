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
   const page=await context.newPage();page.setDefaultTimeout(7500);
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   page.on("dialog",dialog=>dialog.accept());
   await page.clock.setFixedTime(new Date("2026-12-18T13:12:00Z"));
   await page.goto(origin+"/queue-preview.html?embed=1&scene=salon",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const area=staff.locator('section.card').filter({has:staff.getByRole("heading",{name:"預約日／週／月曆",exact:true})});
   const status=area.locator("#calendar-status");
   const stats=async()=>await area.locator(".stat strong").allTextContents();
   const calendarMode=(mode)=>area.locator('[data-act="calendar-mode"][data-mode="'+mode+'"]');
   const dayCell=area.locator('[data-date="2026-12-19"]');
   const dayText=area.getByText(/^當日 \d+ 筆預約/);
   const slotRecord=(n)=>area.locator("article.staff-record").filter({hasText:new RegExp(n)});
   const capture=async (target,name)=>{if(process.env.EVIDENCE_PREFIX)await target.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"});};
   const book=async(number,name,party,time)=>{
    await guest.getByRole("button",{name:"線上預約",exact:true}).click();
    await guest.locator("#customer-day").fill("2026-12-19");
    await guest.locator("#customer-party").fill(String(party));
    await guest.locator("#customer-book-name").fill(name);
    await guest.locator('[data-slot="'+time+'"]').click();
    await guest.locator('[data-act="book"]').click();
    await guest.locator('[data-act="book-final"]').click();
    await detail.getByText("預約編號 "+number,{exact:true}).waitFor();
   };
   const record=async n=>{
    await guest.getByRole("button",{name:"我的紀錄",exact:true}).click();
    await guest.getByRole("button",{name:new RegExp("預約 "+n)}).click();
    await detail.getByText("預約編號 "+n,{exact:true}).waitFor();
   };
   await book("P003","日曆試用顧客",3,"09:00");
   await staff.getByRole("button",{name:"預約日曆",exact:true}).filter({visible:true}).first().click();
   await dayCell.click();
   await slotRecord("P003").waitFor();
   assert.deepEqual(await stats(),["1","3","1"]);
   await detail.getByRole("button",{name:"取消預約",exact:true}).click();
   await detail.getByRole("heading",{name:"預約已取消",exact:true}).waitFor();
   assert.equal(await dayText.innerText(),"當日 1 筆預約，其中待處理 0 筆。");
   const cancelledAll=await stats();
   await status.selectOption("CANCELLED");
   await slotRecord("P003").getByText("已取消",{exact:true}).waitFor();
   const cancelledOnly=await stats();
   await capture(area,"cancelled-staff");
   await status.selectOption("CONFIRMED");
   assert.deepEqual(await stats(),["0","0","0"]);
   assert.equal(await slotRecord("P003").count(),0);
   await status.selectOption("ALL");
   await record("P003");
   await detail.getByRole("heading",{name:"預約已取消",exact:true}).waitFor();
   await capture(detail,"cancelled-guest");
   // Verify a second, still-active appointment remains counted when the day contains both statuses.
   await book("P004","同日另一位試用顧客",2,"10:00");
   await slotRecord("P004").waitFor();
   const mixed=await stats();
   await capture(area,"mixed-staff");
   await calendarMode("week").click();
   await dayCell.click();
   assert.deepEqual(await stats(),mixed);
   await record("P004");
   await detail.getByText("10:00",{exact:true}).waitFor();
   await detail.getByText("已預約",{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   const ok=cancelledAll.join(",")==="1,0,0"&&cancelledOnly.join(",")==="1,0,0"&&mixed.join(",")==="2,2,1";
   console.log(JSON.stringify({width,ok,cancelledAll,cancelledOnly,mixed}));
   if(!ok)process.exitCode=1;
  }finally{await context.close()}
 }
}finally{await browser.close()}
