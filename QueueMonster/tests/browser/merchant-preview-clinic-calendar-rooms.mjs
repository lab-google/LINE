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
   const page=await context.newPage();page.setDefaultTimeout(live?45000:14500);
   const errors=[];page.on('pageerror',error=>{errors.push(error.message);if(process.env.QM_DIAG)console.error(error.message);});
   if(process.env.QM_DIAG){page.on("requestfailed",r=>console.error(r.url(),r.failure()?.errorText));page.on("response",r=>{if(r.status()>=400||r.url().includes("queue-preview")||r.url().includes("jsdelivr"))console.error(r.status(),r.url());});page.on("console",m=>{if(m.type()==="error")console.error(m.text());});}
   await page.clock.setFixedTime(new Date("2026-12-20T01:00:00Z"));

   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=clinic'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const board=guest.locator(".queue-board"), detail=guest.locator('[data-customer-detail="reservation"]');
   const nav=(frame,role,tab)=>frame.locator('[data-nav="'+role+'"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const roomFilter=staff.locator('#calendar-unit-filter'),stateFilter=staff.locator('#calendar-status');
   const range=staff.locator('.booking-calendar-title');
   const row=code=>staff.locator('article.staff-record').filter({has:staff.locator('strong').filter({hasText:new RegExp('・ '+code+'$')})});
   const record=(kind,number)=>staff.locator('article.staff-record').filter({has:staff.locator(`input[data-status-kind="${kind}"]`),hasText:number}).first();
   const set=async(kind,number,status)=>{
    const row=record(kind,number);
    await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await row.locator('input[value="'+status+'"]').locator("..").click();
   };
   const shot=async(el,label)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+label+"-"+width+".png"})};
   const expectCount=async(n)=>staff.getByText(new RegExp("依日期及時間排列。共 "+n+" 筆")).waitFor();
   const people=staff.getByText("已預約／報到人數",{exact:true}).locator("..").locator("strong");
   const dayPanel=async()=>{
    await staff.locator("[data-act=calendar-mode][data-mode=day]").click();
    await staff.locator("#calendar-jump-date").fill("2026-12-21");
    await staff.locator('[data-act="calendar-jump"]').click();
    assert.equal(await range.innerText(),"2026-12-21");
   };
   const book=async(room,code,party,label)=>{
    await nav(guest,"customer","reserve").click();
    await guest.locator("#customer-day").fill("2026-12-21");
    await guest.locator('[data-act="unit-choose"][data-id="'+room+'"]').click();
    await guest.locator('#customer-book-name').fill("試用同時段");
    await guest.locator('#customer-party').fill(String(party));
    await guest.locator('[data-act="unit-book-review"]').click();
    await guest.locator('[data-act="unit-book-final"]').click();
    await detail.getByText("預約編號 "+code,{exact:true}).waitFor();
    await detail.locator(".customer-detail-heading").getByText(label+" ・ 門診",{exact:false}).waitFor();
    await detail.getByText("09:00",{exact:true}).waitFor();
   };
   const actual=process.env.QM_BASELINE==="1";
   await book("unit2","P003",2,"第二診間");await book("unit1","P004",3,"第一診間");
   await nav(staff,"staff","calendar").click();
   await dayPanel();
   await expectCount(2);assert.equal(await people.innerText(),"5");
   await row("P003").waitFor();await row("P004").waitFor();
   if(actual){
    assert.equal(await roomFilter.count(),0,"no room filter in old date view");
    assert.equal(await row("P003").getByText(/第二診間/).count(),0,"old row does not identify its own room");
    assert.equal(await row("P004").getByText(/第一診間/).count(),0);
    await shot(stateFilter.locator('xpath=../..'),"calendar-controls");
    await shot(row("P003").locator("strong"),"P003-calendar-row");
   }else{
    await row("P003").getByText("服務窗口／場次：第二診間 ・ 門診",{exact:true}).waitFor();
    await row("P004").getByText("服務窗口／場次：第一診間 ・ 門診",{exact:true}).waitFor();
    assert.equal(await row("P003").getByText(/第一診間/).count(),0);
    assert.equal(await row("P004").getByText(/第二診間/).count(),0);
    await roomFilter.selectOption("unit2");await expectCount(1);await row("P003").waitFor();assert.equal(await row("P004").count(),0);assert.equal(await people.innerText(),"2");
    await staff.getByText("當日 1 筆預約，其中待處理 1 筆。",{exact:true}).waitFor();
    await shot(stateFilter.locator('xpath=../..'),"calendar-controls");
    await shot(row("P003").locator("[data-calendar-destination]"),"P003-calendar-row");
    await staff.locator("[data-act=calendar-mode][data-mode=week]").click();
    assert.equal(await roomFilter.inputValue(),"unit2");await expectCount(1);
    await staff.getByRole("gridcell",{name:"2026-12-21，共 1 筆預約"}).click();
    assert.equal(await roomFilter.inputValue(),"unit2");await expectCount(1);
    await staff.locator("[data-act=calendar-mode][data-mode=month]").click();
    assert.equal(await roomFilter.inputValue(),"unit2");await expectCount(2);
    // The same room also has the seeded P002 on the previous day.
    await staff.getByRole("gridcell",{name:"2026-12-20，共 1 筆預約"}).waitFor();
    await staff.getByRole("gridcell",{name:"2026-12-21，共 1 筆預約"}).click();
    assert.equal(await roomFilter.inputValue(),"unit2");await expectCount(1);
    await roomFilter.selectOption("unit1");await row("P004").waitFor();assert.equal(await row("P003").count(),0);assert.equal(await people.innerText(),"3");
    await roomFilter.selectOption("");await expectCount(2);
    await roomFilter.selectOption("unit2");
   }
   const openReceipt=async code=>{
    await nav(guest,"customer","mine").click();
    await guest.locator('[data-act="open-cross-booking"]').filter({hasText:code}).click();
    await detail.getByText("預約編號 "+code,{exact:true}).waitFor();
   };
   await openReceipt("P003");
   await page.clock.setFixedTime(new Date("2026-12-21T01:05:00Z"));
   if(process.env.QM_CALENDAR_HANDOFF==="1"){
    await row("P003").getByRole("button",{name:"處理預約 P003",exact:true}).click();
    await staff.locator("#calendar-desk-title:focus").waitFor();
    assert.equal(await staff.locator("article.staff-record").count(),1);
    assert.match(await staff.locator("article.staff-record").innerText(),/第二診間/);
   }else await nav(staff,"staff","bookings").click();
   await set("reservation","P003","CHECKED_IN");
   await board.getByText("C2-16",{exact:true}).first().waitFor();
   if(process.env.QM_CALENDAR_HANDOFF==="1"){
    await staff.getByRole("button",{name:"返回預約日曆",exact:true}).click();
    await row("P003").getByRole("button",{name:"處理預約 P003",exact:true}).waitFor();
    assert.equal(await roomFilter.inputValue(),"unit2");assert.equal(await row("P004").count(),0);
   }
   await nav(staff,"staff","queue").click();
   await staff.locator("#staff-unit-session").selectOption("unit2-2026-12-21");
   await staff.locator("[data-act=unit-call]").click();
   await board.locator(".queue-board-current").getByText("C2-16",{exact:true}).waitFor();
   await nav(staff,"staff","bookings").click();
   await set("reservation","P003","COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await nav(staff,"staff","calendar").click();await stateFilter.selectOption("COMPLETED");
   await expectCount(1);await row("P003").waitFor();assert.equal(await row("P004").count(),0);assert.equal(await people.innerText(),"0");
   if(!actual){
    assert.equal(await roomFilter.inputValue(),"unit2");
    await roomFilter.selectOption("unit1");await expectCount(0);assert.equal(await row("P003").count(),0);
    await roomFilter.selectOption("unit2");await expectCount(1);
   }
   await openReceipt("P003");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await shot(detail.locator(".customer-detail-heading"),"customer-reopened");
   await openReceipt("P004");await detail.getByRole("heading",{name:"預約成功",exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline:actual,roomFilterAvailable:!actual,slot:"2026-12-21 09:00",completed:"P003 第二診間 C2-16",otherUnchanged:"P004 第一診間",customerHistoryReopened:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Match two simultaneous clinic calendar bookings to their own rooms");
