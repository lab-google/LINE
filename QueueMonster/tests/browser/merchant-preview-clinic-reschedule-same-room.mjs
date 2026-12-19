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
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=clinic'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const board=guest.locator(".queue-board"),review=guest.locator("[data-unit-booking-review]");
   const detail=guest.locator('[data-customer-detail="reservation"]'), title=detail.locator(".customer-detail-heading");
   const rec=code=>staff.locator("article.staff-record").filter({hasText:"預約 "+code});
   const at=code=>rec(code).locator(".staff-record-title");
   const staffDate=(code,date)=>at(code).filter({hasText:new RegExp(date+"\\s+09:00")});
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const set=async(code,value)=>{
    const row=rec(code);await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+value+'"]')}).click();
    await rec(code).locator('input[data-status-kind="reservation"][value="'+value+'"]:checked').waitFor({state:"attached"});
   };
   const open=async(code)=>{
    await nav(guest,"customer","mine").click();await guest.getByRole("button",{name:new RegExp("預約 "+code)}).click();
    await detail.getByText("預約編號 "+code,{exact:true}).waitFor();
   };
   const book=async(lane,code,date,party)=>{
    await nav(guest,"customer","reserve").click();
    await guest.locator("#customer-day").fill(date);
    await guest.locator('[data-act="unit-choose"][data-id="unit'+lane+'"]').click();
    await guest.locator('#customer-book-name').fill("匿名診間試用");
    await guest.locator('#customer-party').fill(String(party));
    await guest.locator('[data-act="unit-book-review"]').click();
    await review.getByText("姓名：匿名診間試用，"+party+" 位",{exact:true}).waitFor();
    await guest.locator('[data-act="unit-book-final"]').click();
    await detail.getByText("預約編號 "+code,{exact:true}).waitFor();
    await staffDate(code,date).waitFor({state:"attached"});
   };
   await book(2,"P003","2026-12-20",2);
   await book(1,"P004","2026-12-20",1);
   await book(2,"P005","2026-12-22",11);
   await open("P003");
   await title.getByText(/第二診間/).waitFor();
   await detail.getByText("2 位",{exact:true}).waitFor();
   const edit=detail.getByRole("button",{name:"修改預約日期／人數",exact:true});
   let finalDate="2026-12-20";
   if(baseline){
    assert.ok(await edit.isDisabled(),"old public clinic leaves the visible rescheduling button disabled");
    assert.equal(await edit.getAttribute("data-preview-unavailable"),"true");
    await shot(edit.locator(".."),"reschedule-control");
   }else{
    await edit.click();
    const editor=detail.getByRole("heading",{name:"編輯預約資訊"}).locator("..");
    const date=editor.locator("#edit-book-date"),time=editor.locator("#edit-book-time"),party=editor.locator("#edit-book-party");
    const save=editor.getByRole("button",{name:"儲存預約修改",exact:true});
    assert.equal(await time.inputValue(),"unit2-2026-12-20");
    assert.equal(await party.inputValue(),"2");
    await date.fill("2026-12-22");
    await time.locator('option[value="unit2-2026-12-22"]').waitFor({state:"attached"});
    assert.ok(await time.locator('option[value="unit2-2026-12-22"]').isDisabled(),"only 1 seat remains for 2 people");
    assert.equal(await time.locator('option[value^="unit1"]').count(),0,"must not suggest an unrequested room with space");
    assert.ok(await save.isDisabled());
    await editor.locator("[data-trial-clinic-edit-availability]").getByText(/原預約仍有效/).waitFor();
    await staffDate("P003","2026-12-20").waitFor({state:"attached"});
    await shot(editor,"full-original-room");
    finalDate="2026-12-21";
    await date.fill(finalDate);
    await time.selectOption("unit2-"+finalDate);
    assert.equal(await party.inputValue(),"2");
    await shot(editor,"reschedule-control");
    await save.click();
    await editor.waitFor({state:"hidden"});
    await detail.getByText(finalDate,{exact:true}).waitFor();
   }
   await title.getByText(/第二診間/).waitFor();
   await detail.getByText("2 位",{exact:true}).waitFor();
   await staffDate("P003",finalDate).waitFor({state:"attached"});
   assert.equal(await rec("P003").count(),1);
   await rec("P004").getByText(/第一診間/).waitFor({state:"attached"});
   await staffDate("P004","2026-12-20").waitFor({state:"attached"});
   await shot(title,"matched-customer-detail");
   await page.clock.setFixedTime(new Date(finalDate+"T01:05:00Z"));
   await nav(staff,"staff","queue").click();
   await nav(staff,"staff","bookings").click();
   await set("P003","CHECKED_IN");
   await board.getByText("C2-16",{exact:true}).first().waitFor();
   await board.getByText(/服務窗口：第二診間/).waitFor();
   await nav(staff,"staff","queue").click();
   await staff.locator("#staff-unit-session").selectOption("unit2-"+finalDate);
   await staff.getByRole("button",{name:"叫下一位",exact:true}).first().click();
   await board.locator(".queue-board-current").getByText("C2-16",{exact:true}).waitFor();
   await nav(staff,"staff","bookings").click();
   await set("P003","COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await open("P003");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await detail.getByText(finalDate,{exact:true}).waitFor();
   assert.equal(await edit.count(),0,"completed booking cannot reopen the editor");
   await open("P004");await detail.getByRole("heading",{name:"預約成功",exact:true}).waitFor();
   await title.getByText(/第一診間/).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,reschedulingSupported:!baseline,finalDate,exactSameRoom:"第二診間",sameId:"P003",party:2,fullRoomRefused:!baseline,firstRoomUntouched:"P004",service:"C2-16 completed"}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Clinic reschedule within its original room");
