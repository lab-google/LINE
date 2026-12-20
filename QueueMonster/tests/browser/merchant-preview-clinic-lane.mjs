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
   const page=await context.newPage();page.setDefaultTimeout(8500);
   // Make both reservations before midnight; show the same, valid check-in day afterwards.
   await page.clock.setFixedTime(new Date("2026-12-17T15:45:00Z"));
   await page.goto(origin+"/queue-preview.html?embed=1&scene=clinic",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const board=guest.locator(".queue-board");
   const book=async(room,number)=>{
    await nav(guest,"customer","reserve").click();
    await guest.locator('[data-act="unit-choose"][data-id="'+room+'"]').click();
    await guest.locator('[data-act="unit-book-review"]').click();
    await guest.locator('[data-act="unit-book-final"]').click();
    await guest.getByText("預約編號 "+number,{exact:true}).waitFor();
   };
   await book("unit2","P003");await book("unit1","P004");
   await page.clock.setFixedTime(new Date("2026-12-18T00:05:00Z"));
   const rec=(code)=>staff.locator('article.staff-record').filter({hasText:code}).first();
   const set=(card,state)=>card.locator("label").filter({has:staff.locator('input[value="'+state+'"]')}).click();
   await nav(staff,"staff","queue").click();await nav(staff,"staff","bookings").click();
   const first=rec("P004"),second=rec("P003");
   await first.waitFor({state:"attached"});
   if(!await first.isVisible())await staff.locator("summary").filter({hasText:"待處理預約"}).click();
   await set(first,"CHECKED_IN");
   await board.getByText("C1-16",{exact:true}).first().waitFor();
   await set(second,"CHECKED_IN");
   await board.getByText("C1-16",{exact:true}).first().waitFor();
   await guest.getByRole("button",{name:"查看候診 C2-17（第二診間）",exact:true}).click();
   await board.getByText("C2-17",{exact:true}).first().waitFor();
   await nav(staff,"staff","queue").click();
   const lane=staff.locator("#staff-unit-session"),call=staff.getByRole("button",{name:"叫下一位",exact:true}).first();
   await lane.selectOption("unit1-2026-12-18");await call.click();
   await page.locator("#preview-feedback").getByText(/已叫號 C1-16/).waitFor();
   await board.getByText("等候中",{exact:true}).waitFor();
   const waitingRoomCurrent=await board.locator(".queue-board-current").innerText();
   if(process.env.EVIDENCE_PREFIX)await board.screenshot({path:process.env.EVIDENCE_PREFIX+"waiting-"+width+".png"});
   await lane.selectOption("unit2-2026-12-18");await call.click();
   await board.getByText("已叫號",{exact:true}).waitFor();
   const calledRoomCurrent=await board.locator(".queue-board-current").innerText();
   const guestLane=await board.locator("p").filter({hasText:"服務窗口：第二診間"}).allTextContents();
   if(process.env.EVIDENCE_PREFIX){
    await board.screenshot({path:process.env.EVIDENCE_PREFIX+"guest-"+width+".png"});
    await rec("C2-17").screenshot({path:process.env.EVIDENCE_PREFIX+"staff-"+width+".png"});
   }
   await set(rec("C2-17"),"COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/我的號碼 C2-17/}).click();
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   assert.equal(waitingRoomCurrent,"—","other room's current number must not replace my room's empty board");
   assert.equal(calledRoomCurrent,"C2-17");
   assert.deepEqual(guestLane,["服務窗口：第二診間 ・ 門診"],"show exact matched room and session");
   console.log(width+"px PASS: two appointments → independent check-in → room-one call cannot appear on room two → second-room call, completion and history");
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Clinic booking and queue fixture failed");
