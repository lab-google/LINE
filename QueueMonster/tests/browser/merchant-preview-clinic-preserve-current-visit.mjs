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
   const page=await context.newPage();page.setDefaultTimeout(35000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-20T07:00:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=clinic'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),tv=page.frameLocator("#board-preview");
   const old=process.env.QM_BASELINE==="1";
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const progress=guest.locator(".queue-board");
   const selected=()=>progress.locator(".queue-board-stat strong").first().innerText();
   const personal=(number,room)=>Promise.all([
    progress.getByText(number,{exact:true}).first().waitFor(),
    progress.getByText("服務窗口："+room,{exact:false}).waitFor()
   ]);
   const firstRoom=tv.locator(".unit-card").filter({has:tv.getByRole("heading",{name:"第一診間",exact:true,includeHidden:true})});
   const secondRoom=tv.locator(".unit-card").filter({has:tv.getByRole("heading",{name:"第二診間",exact:true,includeHidden:true})});
   const rec=(code)=>staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^(預約 )?"+code+"　")})});
   const set=async(code,state)=>{
    const row=rec(code);await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    const option='input[value="'+state+'"]';
    await row.locator("label").filter({has:staff.locator(option)}).click();
    await rec(code).locator(option+":checked").waitFor({state:"attached"});
   };
   const shot=async(el,label)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+label+"-"+width+".png"})};
   const ownTicket=async number=>{
    await nav(guest,"customer","mine").click();
    await guest.getByRole("button",{name:new RegExp("我的號碼 "+number)}).click();
    await progress.getByText(number,{exact:true}).first().waitFor();
   };
   await nav(guest,"customer","queue").click();
   await guest.locator('[data-act="unit-choose"][data-id="unit2"]').click();
   await guest.locator('[data-act="unit-take"]').click();
   await personal("C2-16","第二診間");
   await nav(staff,"staff","queue").click();
   await staff.locator("#staff-unit-session").selectOption("unit2-2026-12-20");
   const call=staff.getByRole("button",{name:"叫下一位",exact:true}).first();
   await call.click();await secondRoom.locator(".unit-now").getByText("C2-2",{exact:true}).waitFor({state:"attached"});
   await call.click();await secondRoom.locator(".unit-now").getByText("C2-16",{exact:true}).waitFor({state:"attached"});
   await progress.getByText("已叫號",{exact:true}).waitFor();
   assert.equal(await selected(),"C2-16");
   await shot(progress,"guest-before-other-checkin");
   await nav(staff,"staff","bookings").click();await set("P001","CHECKED_IN");
   await firstRoom.getByText("接下來：C1-2、C1-17",{exact:true}).waitFor({state:"attached"});
   await secondRoom.locator(".unit-now").getByText("C2-16",{exact:true}).waitFor({state:"attached"});
   const other=guest.getByRole("button",{name:"查看候診 C1-17（第一診間）",exact:true});
   if(old){
    await personal("C1-17","第一診間");assert.equal(await selected(),"C1-17");
    assert.equal(await other.count(),0);
    await shot(progress,"guest-after-other-checkin");
   }else{
    await other.waitFor();await personal("C2-16","第二診間");assert.equal(await selected(),"C2-16");
    await progress.getByText("已叫號",{exact:true}).waitFor();
    await shot(progress,"guest-after-other-checkin");
   }
   // A third, unrelated guest gets a number but must not leave a private link.
   await set("P002","CHECKED_IN");
   await secondRoom.getByText("接下來：C2-18",{exact:true}).waitFor({state:"attached"});
   assert.equal(await guest.getByRole("button",{name:/查看候診 C2-18/}).count(),0);
   if(!old){await other.click();await personal("C1-17","第一診間");assert.equal(await selected(),"C1-17")}
   await shot(progress,"guest-chosen-first-room");
   await ownTicket("C2-16");await personal("C2-16","第二診間");
   await nav(staff,"staff","queue").click();
   await staff.locator("#staff-unit-session").selectOption("unit2-2026-12-20");
   await set("C2-16","COMPLETED");
   await progress.getByText("您的服務已完成。",{exact:true}).waitFor();
   await shot(progress,"guest-second-room-finished");
   await nav(staff,"staff","bookings").click();await set("P001","COMPLETED");
   await ownTicket("C1-17");await progress.getByText("您的服務已完成。",{exact:true}).waitFor();
   await shot(progress,"guest-first-room-finished");
   await secondRoom.getByText("接下來：C2-18",{exact:true}).waitFor({state:"attached"});
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,old,afterOtherCheckin:old?"C1-17 unwanted switch":"C2-16 still called",first:"C1-17 completed",second:"C2-16 completed",anotherGuestsLink:0,remainingOtherGuestsVisit:"C2-18"}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Clinic preserve personal queue progress");
