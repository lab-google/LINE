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
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const title=detail.locator(".customer-detail-heading");
   const tv=page.frameLocator("#board-preview");
   const rec=code=>staff.locator("article.staff-record").filter({hasText:"預約 "+code});
   const room=name=>tv.locator(".unit-card").filter({has:tv.getByRole("heading",{name,exact:true,includeHidden:true})});
   const visit=day=>"第"+(day===1?"一":"二")+"診間";
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const set=async(code,value)=>{
    const row=rec(code);await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+value+'"]')}).click();
    await rec(code).locator('input[data-status-kind="reservation"][value="'+value+'"]:checked').waitFor({state:"attached"});
   };
   const open=async(code)=>{await nav(guest,"customer","mine").click();await guest.getByRole("button",{name:new RegExp("預約 "+code)}).click();await detail.getByText("預約編號 "+code,{exact:true}).waitFor()};
   const destination=async(number,lane,label,snapshot=true)=>{
    await detail.getByText("預約編號 "+number,{exact:true}).waitFor();
    const required=visit(lane)+" ・ 門診";
    const wrong=visit(lane===1?2:1);
    assert.equal(await detail.getByText(wrong,{exact:false}).count(),0,"must not show the other appointment's room");
    if(baseline)
     assert.equal(await title.getByText(visit(lane),{exact:false}).count(),0,"the current public receipt does not say where to go");
    else
     await title.getByText(required,{exact:false}).waitFor();
    if(snapshot)await shot(title,label);
   };
   const book=async(lane,code)=>{
    await nav(guest,"customer","reserve").click();
    await guest.locator("#customer-day").fill("2026-12-20");
    await guest.locator('[data-act="unit-choose"][data-id="unit'+lane+'"]').click();
    await guest.locator('#customer-book-name').fill("試用同時段");
    await guest.locator('[data-act="unit-book-review"]').click();
    await review.getByText(visit(lane)+" · 門診",{exact:true}).waitFor();
    await review.getByText("日期：2026-12-20 09:00–17:00",{exact:true}).waitFor();
    await guest.locator('[data-act="unit-book-final"]').click();
    await destination(code,lane,"receipt-"+code);
    await detail.getByText("09:00",{exact:true}).waitFor();
    await detail.getByText("2026-12-20",{exact:true}).waitFor();
    await rec(code).getByText(new RegExp(visit(lane))).waitFor({state:"attached"});
   };
   await book(2,"P003");await book(1,"P004");
   await nav(guest,"customer","mine").click();
   const firstEntry=guest.locator('[data-act="open-cross-booking"]').filter({hasText:"預約 P003"});
   const secondEntry=guest.locator('[data-act="open-cross-booking"]').filter({hasText:"預約 P004"});
   await firstEntry.waitFor();await secondEntry.waitFor();
   if(baseline){
    assert.equal(await firstEntry.getByText(visit(2),{exact:false}).count(),0);
    assert.equal(await secondEntry.getByText(visit(1),{exact:false}).count(),0);
   }else{
    await firstEntry.getByText("服務窗口／場次：第二診間 ・ 門診",{exact:true}).waitFor();
    await secondEntry.getByText("服務窗口／場次：第一診間 ・ 門診",{exact:true}).waitFor();
    assert.match(await firstEntry.getAttribute("aria-label"),/第二診間/);
    assert.equal(await firstEntry.getByText(visit(1),{exact:false}).count(),0);
   }
   await shot(firstEntry.locator("xpath=ancestor::section[1]"),"history-choice");
   await firstEntry.click();await destination("P003",2,"reopen-P003");
   if(baseline)console.log("Both actual same-time receipts omit room; staff has the correct room.");
   await page.clock.setFixedTime(new Date("2026-12-20T01:05:00Z"));
   await nav(staff,"staff","queue").click();await nav(staff,"staff","bookings").click();
   await set("P003","CHECKED_IN");
   await board.getByText("C2-16",{exact:true}).first().waitFor();
   await board.getByText(/服務窗口：第二診間/).waitFor();
   await nav(staff,"staff","queue").click();
   await staff.locator("#staff-unit-session").selectOption("unit2-2026-12-20");
   await staff.getByRole("button",{name:"叫下一位",exact:true}).first().click();
   await board.locator(".queue-board-current").getByText("C2-16",{exact:true}).waitFor();
   await room("第二診間").locator(".unit-now").getByText("C2-16",{exact:true}).waitFor({state:"attached"});
   await nav(staff,"staff","bookings").click();await set("P003","COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await open("P003");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await destination("P003",2,"complete-P003");
   await open("P004");await detail.getByRole("heading",{name:"預約成功",exact:true}).waitFor();
   await destination("P004",1,"reopen-P004",false);
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,roomRetainedInReceipt:!baseline,firstOnOtherRoom:"P004 2026-12-20 09:00 still confirmed",secondRoomCompleted:"P003 2026-12-20 09:00 C2-16",privateEvidence:"headings only, no contact details"}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Clinic booking destination");
