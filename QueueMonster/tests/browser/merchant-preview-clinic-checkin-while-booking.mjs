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


   const baseline=process.env.QM_BASELINE==="1", evidence=process.env.EVIDENCE_PREFIX;
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const board=guest.locator(".queue-board"),review=guest.locator("[data-unit-booking-review]");
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const name=guest.locator("#customer-book-name"),phone=guest.locator("#customer-book-phone"),party=guest.locator("#customer-party");
   const notice=guest.locator('[data-trial-clinic-checkins]');
   const record=number=>staff.locator("article.staff-record").filter({hasText:"預約 "+number});
   const set=async(number,value)=>{
    const card=record(number);await card.waitFor({state:"attached"});
    if(!await card.isVisible())await card.locator("xpath=ancestor::details[1]/summary").click();
    await card.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+value+'"]')}).click();
    await card.locator('input[data-status-kind="reservation"][value="'+value+'"]:checked').waitFor({state:"attached"});
   };
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   await detail.getByText("預約編號 P001",{exact:true}).waitFor();
   await nav(guest,"customer","reserve").click();
   await guest.locator("#customer-day").fill("2026-12-20");
   const room=guest.locator('[data-act="unit-choose"][data-id="unit2"]');
   await room.click();await name.fill("試用新預約");await phone.fill("0912345678");await party.fill("2");
   await guest.locator('[data-act="unit-book-review"]').click();
   await review.getByText("第二診間 · 門診",{exact:true}).waitFor();
   const draft=async()=>{
    await review.getByText("第二診間 · 門診",{exact:true}).waitFor();
    await review.getByText(/2026-12-20/).waitFor();
    assert.equal(await name.inputValue(),"試用新預約");
    assert.equal(await phone.inputValue(),"0912345678");
    assert.equal(await party.inputValue(),"2");
    assert.equal(await room.getAttribute("aria-pressed"),"true");
   };
   await draft();
   await set("P001","CHECKED_IN");
   if(baseline){
    await board.getByText("C1-16",{exact:true}).first().waitFor();
    assert.equal(await review.count(),0,"old UI takes the guest away from their unrelated draft");
    await shot(board,"jumped-to-old-visit");
   }else{
    const link=notice.getByRole("button",{name:"查看候診 C1-16（第一診間）",exact:true});
    await link.waitFor();await draft();assert.equal(await board.count(),0);
    assert.equal(await notice.getByRole("button",{name:/C2-/}).count(),0);
    await shot(review.locator("xpath=ancestor::section[1]"),"draft-and-checkin");
    await link.click();await board.getByText("C1-16",{exact:true}).first().waitFor();
    await shot(board,"intentional-visit");
   }
   await board.getByText(/服務窗口：第一診間/).waitFor();
   await nav(guest,"customer","reserve").click();await draft();
   await guest.locator('[data-act="unit-book-final"]').click();
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await detail.getByText("2026-12-20",{exact:true}).waitFor();
   await record("P003").getByText(/預約 P003.*2026-12-20/).waitFor();
   assert.equal(await record("P003").count(),1);
   await shot(detail,"new-visit-confirmed");
   await nav(staff,"staff","queue").click();
   const call=staff.getByRole("button",{name:"叫下一位",exact:true}).first();
   for(const next of ["C1-2","C1-16"]){
    await call.click();await page.locator("#preview-feedback").getByText(new RegExp("已叫號 "+next)).waitFor();
   }
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.locator('[data-act="open-cross-ticket"]').filter({hasText:"C1-16"}).click();
   await board.locator(".queue-board-current").getByText("C1-16",{exact:true}).waitFor();
   await nav(staff,"staff","bookings").click();await set("P001","COMPLETED");
   await board.getByText("您的服務已完成。").waitFor();
   await shot(board,"old-visit-completed");
   await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/預約 P003/}).click();
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await detail.getByRole("heading",{name:"預約成功",exact:true}).waitFor();
   await nav(guest,"customer","reserve").click();
   await guest.locator("#customer-day").waitFor();
   assert.equal(await notice.count(),0,"the finished visit no longer needs the live check-in banner");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,draftInterrupted:baseline,explicitSameTicket:!baseline,newReservation:"P003",firstRoomTicket:"C1-16",firstVisitCompleted:true,newVisitUnaffected:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Clinic check-in during a different booking");
