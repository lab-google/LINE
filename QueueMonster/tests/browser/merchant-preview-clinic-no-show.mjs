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
   const errors=[];page.on("pageerror",error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-18T13:42:00Z"));
   await page.goto(origin+"/queue-preview.html?embed=1&scene=clinic",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),tv=page.frameLocator("#board-preview");
   const guestQueue=guest.locator(".queue-board");
   const guestBooking=guest.locator('[data-customer-detail="reservation"]');
   const title=(card,number)=>card.locator(".staff-record-title").filter({hasText:new RegExp("^預約 "+number+"　|^"+number+"　")});
   const record=(number)=>staff.locator("article.staff-record").filter({has:title(staff,number)});
   const room=(name)=>tv.locator(".unit-card").filter({has:tv.getByRole("heading",{name,exact:true,includeHidden:true})});
   const room1=room("第一診間"),room2=room("第二診間");
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const capture=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png",timeout:20000})};
   const show=async card=>{
    await card.waitFor({state:"attached"});
    if(!await card.isVisible())await card.locator("xpath=ancestor::details[1]/summary").click();
   };
   const radio=(card,state)=>card.locator('input[value="'+state+'"]');
   const set=async(card,state)=>{await show(card);await card.locator("label").filter({has:staff.locator('input[value="'+state+'"]')}).click()};
   const guestNumber=(number)=>guestQueue.getByText(number,{exact:true}).first();
   const historyBooking=async()=>{
    await nav(guest,"customer","mine").click();
    await guest.getByRole("button",{name:/預約 P001/}).click();
    await guestBooking.getByText("預約編號 P001",{exact:true}).waitFor();
   };
   const p1=record("P001"),p2=record("P002"),ticket=record("C1-16");
   await guestBooking.getByText("預約編號 P001",{exact:true}).waitFor();
   await set(p1,"CHECKED_IN");await guestNumber("C1-16").waitFor();
   await set(p2,"CHECKED_IN");
   await room2.getByText("接下來：C2-2、C2-17",{exact:true}).waitFor({state:"attached"});
   await room1.getByText("接下來：C1-2、C1-16",{exact:true}).waitFor({state:"attached"});
   await set(p1,"NO_SHOW");
   await show(p1);
   assert.equal(await radio(p1,"NO_SHOW").isChecked(),true);
   await capture(p1,"no-show-staff");
   await capture(width<500?room1:tv.locator("#unit-board"),"no-show-tv");
   await capture(guestQueue,"no-show-guest");
   const noShow={waiting:await room1.locator(".group").last().innerText(),next:await room1.locator(".unit-next").innerText(),
    guest:await guestQueue.locator(".queue-board-stat small").first().innerText()};
   assert.equal(await room2.locator(".unit-next").innerText(),"接下來：C2-2、C2-17");
   await historyBooking();
   await guestBooking.getByRole("heading",{name:"本次預約未到",exact:true}).waitFor();
   await guestBooking.locator('[data-act="open-linked-ticket"]').click();
   await guestNumber("C1-16").waitFor();
   if(noShow.waiting!=="等候 1 組"||noShow.next!=="接下來：C1-2"||noShow.guest!=="已取消"){
    failures.push(new Error(JSON.stringify({width,...noShow})));
    console.log(JSON.stringify({width,ok:false,noShow}));continue;
   }
   await guestQueue.getByText("這張號碼已取消，不再參與候位。",{exact:true}).waitFor();
   assert.equal(await guestQueue.locator(".queue-board-stat strong").last().innerText(),"—");
   await nav(staff,"staff","queue").click();
   await show(ticket);
   assert.equal(await radio(ticket,"WAITING").isDisabled(),true);
   await ticket.getByText("原預約未報到；如需恢復候位，請先在預約頁修正報到狀態。",{exact:true}).waitFor();
   // Another walk-in already queued in room one should not be passed after the restored check-in.
   await nav(guest,"customer","queue").click();
   await guest.locator('[data-act="unit-choose"][data-id="unit1"]').click();
   await guest.locator('[data-act="unit-take"]').click();
   await guestNumber("C1-18").waitFor();
   await nav(staff,"staff","bookings").click();await set(p1,"CHECKED_IN");
   await room1.getByText("接下來：C1-2、C1-18、C1-16",{exact:true}).waitFor({state:"attached"});
   // Restoring the older check-in retains the current walk-in view.
   await guestNumber("C1-18").waitFor();
   await guest.getByRole("button",{name:"查看候診 C1-16（第一診間）",exact:true}).click();
   await guestNumber("C1-16").waitFor();
   await guestQueue.getByText("等候中",{exact:true}).waitFor();
   await capture(width<500?room1:tv.locator("#unit-board"),"restored-tv");
   await nav(staff,"staff","queue").click();
   // The staff tab change is sent across iframe boundaries before the staff list repaints.
   await ticket.first().waitFor({state:"attached"});
   assert.equal(await ticket.count(),1);
   const call=staff.getByRole("button",{name:"叫下一位",exact:true}).first();
   for(const expected of ["C1-2","C1-18","C1-16"]){
    await call.click();
    await room1.locator(".unit-now").getByText(expected,{exact:true}).waitFor({state:"attached"});
   }
   await guestQueue.getByText("已叫號",{exact:true}).waitFor();
   await nav(staff,"staff","bookings").click();await set(p1,"COMPLETED");
   await guestQueue.getByText("您的服務已完成。",{exact:true}).waitFor({state:"attached"});
   await room1.locator(".unit-now").getByText(/尚未\s*叫號/).waitFor({state:"attached"});
   assert.equal(await room2.locator(".unit-next").innerText(),"接下來：C2-2、C2-17");
   await capture(guestQueue,"completed-guest");
   await historyBooking();
   await guestBooking.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,ok:true,noShow,closedAfterCall:true,restoredBehindWalkIn:true,room2Unchanged:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Clinic no-show queue fixture failed");
