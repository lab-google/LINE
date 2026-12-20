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
   const page=await context.newPage();page.setDefaultTimeout(45000);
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
   const detail=guest.locator('[data-customer-detail="reservation"]'),board=guest.locator(".queue-board");
   const dialog=guest.getByRole("dialog",{name:"修改預約聯絡資料"});
   const name=dialog.getByRole("textbox",{name:"預約姓名"}),phone=dialog.getByRole("textbox",{name:"聯絡手機"});
   const oldContact="原試用掛號資料",draftName="第二診間新的聯絡姓名",draftPhone="0987654321";
   const card=code=>staff.locator("article.staff-record").filter({hasText:"預約 "+code});
   const input=(row,value)=>row.locator('input[data-status-kind="reservation"][value="'+value+'"]');
   const set=async(code,value)=>{
    const row=card(code);await row.waitFor({state:"attached"});
    if(!await row.isVisible())await row.locator("xpath=ancestor::details[1]/summary").click();
    await input(row,value).locator("..").click();
    await row.locator('input[data-status-kind="reservation"][value="'+value+'"]:checked').waitFor({state:"attached"});
   };
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png",animations:"disabled"})};
   const ref=code=>detail.getByText("預約編號 "+code,{exact:true});
   const history=async code=>{
    await nav(guest,"customer","mine").click();
    assert.equal(await guest.locator('[data-act="open-cross-booking"]').filter({hasText:"P002"}).count(),0);
    await guest.locator('[data-act="open-cross-booking"]').filter({hasText:code}).click();
    await ref(code).waitFor();
   };
   await ref("P001").waitFor();
   await nav(guest,"customer","reserve").click();
   await guest.locator("#customer-day").fill("2026-12-20");
   await guest.locator('[data-act="unit-choose"][data-id="unit2"]').click();
   await guest.locator("#customer-book-name").fill(oldContact);
   await guest.locator('[data-act="unit-book-review"]').click();
   await guest.locator('[data-act="unit-book-final"]').click();
   await ref("P003").waitFor();
   assert.ok(await input(card("P003"),"CONFIRMED").isChecked());
   const edit=detail.locator('[data-act="edit-book-contact"]');
   const type=async()=>{
    await edit.click();await dialog.waitFor();await name.fill(draftName);await phone.fill(draftPhone);
   };
   await type();assert.equal(await dialog.locator("[data-reference]").innerText(),"預約 P003");
   await set("P001","CHECKED_IN");
   const firstNumber=board.getByText("C1-16",{exact:true}).first();
   const optionalLink=detail.locator('[data-trial-clinic-checkins] [data-act="open-linked-ticket"]').filter({hasText:"查看候診 C1-16（第一診間）"});
   if(baseline){
    await firstNumber.waitFor();
    await dialog.waitFor({state:"hidden"});
    assert.equal(await ref("P003").count(),0);
    await shot(firstNumber,"unrelated-visit");
    await history("P003");
    await edit.click();assert.equal(await name.inputValue(),oldContact,"reopening cannot recover the unsubmitted edit");
    await name.fill(draftName);await phone.fill(draftPhone);
   }else{
    await ref("P003").waitFor();
    await optionalLink.waitFor({state:"attached"});
    assert.ok(await dialog.isVisible());
    assert.equal(await name.inputValue(),draftName);assert.equal(await phone.inputValue(),draftPhone);
    assert.equal(await board.count(),0);
    assert.equal(await dialog.locator("[data-reference]").innerText(),"預約 P003");
    await name.focus();
    if(width===1366)await shot(dialog.locator("[data-reference]"),"editing-original-visit");
   }
   await name.press("Enter");
   await dialog.waitFor({state:"hidden"});
   await ref("P003").waitFor();
   await detail.getByText(draftName,{exact:true}).waitFor();
   assert.match(await card("P003").innerText(),new RegExp(draftName));
   assert.doesNotMatch(await card("P001").innerText(),new RegExp(draftName));
   await shot(detail.locator(".customer-detail-heading"),"other-receipt-saved");
   if(baseline){
    await history("P001");
    await detail.getByRole("button",{name:"查看本次預約的即時叫號進度",exact:true}).click();
   }else{
    await shot(optionalLink.locator("xpath=../.."),"separate-wait-link");
    await optionalLink.click();
   }
   await firstNumber.waitFor();
   await board.getByText(/服務窗口：第一診間/).waitFor();
   await nav(staff,"staff","queue").click();
   const next=staff.getByRole("button",{name:"叫下一位",exact:true}).first();
   for(const code of ["C1-2","C1-16"]){
    await next.click();
    await page.locator("#preview-feedback").getByText(new RegExp("已叫號 "+code)).waitFor();
   }
   await board.locator(".queue-board-current").getByText("C1-16",{exact:true}).waitFor();
   await nav(staff,"staff","bookings").click();await set("P001","COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await history("P003");await ref("P003").waitFor();
   await detail.getByText(draftName,{exact:true}).waitFor();
   if(!baseline)assert.equal(await optionalLink.count(),0,"the completed visit must stop prompting ongoing wait");
   assert.ok(await input(card("P003"),"CONFIRMED").isChecked());
   assert.ok(await input(card("P002"),"CONFIRMED").isChecked());
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,unrelatedCheckinDisplacedEdit:baseline,editing:"P003",separateVisit:"P001 C1-16",contactSavedToCorrectBooking:true,firstVisitCompleted:true,otherCustomerUnchanged:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"A clinic check-in cannot dismiss another reservation's contact edit");
