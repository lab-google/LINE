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
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=salon'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const nav=tab=>guest.locator('[data-nav="customer"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const edit=detail.locator('[data-act="edit-book-contact"]');
   const dialog=guest.getByRole("dialog",{name:"修改預約聯絡資料"});
   const name=dialog.getByRole("textbox",{name:"預約姓名"}),phone=dialog.getByRole("textbox",{name:"聯絡手機"});
   const save=dialog.getByRole("button",{name:"儲存修改",exact:true});
   const trail=staff.locator("[data-preview-staff-undo]"),undo=trail.getByRole("button",{name:"還原上一步",exact:true}),blocked=trail.locator("[data-preview-undo-blocked]");
   const outside=page.locator("#preview-feedback");
   const row=number=>staff.locator("article.staff-record").filter({hasText:"預約 "+number});
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const book=async(number,time,person)=>{
    await nav("reserve").click();await guest.locator("#customer-day").fill("2026-12-19");
    await guest.locator("#customer-book-name").fill(person);
    await guest.locator("#customer-book-phone").fill("0912345678");
    await guest.locator('[data-slot="'+time+'"]').click();await guest.locator('[data-act="book"]').click();
    await guest.locator('[data-act="book-final"]').click();await detail.getByText("預約編號 "+number,{exact:true}).waitFor();
   };
   const set=async(code,status)=>{
    const r=row(code);await r.waitFor({state:"attached"});
    if(!await r.isVisible())await r.locator("xpath=ancestor::details[1]/summary").click();
    await r.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+status+'"]')}).click();
    await r.locator('input[data-status-kind="reservation"][value="'+status+'"]:checked').waitFor({state:"attached"});
   };
   const original="試用本人資料",corrected="試用聯絡已修改",originalOther="試用隔離對照";
   await book("P003","11:00",originalOther);await book("P004","14:00",original);
   await set("P003","CHECKED_IN");await undo.waitFor();
   await edit.click();await phone.fill("+886 912-345-678");await save.click();
   if(baseline){
    await dialog.waitFor({state:"hidden"});
    await outside.getByText(/已更新預約 P004 的聯絡資料/).waitFor();
    await blocked.waitFor();assert.equal(await undo.count(),0);
    await shot(trail,"unchanged-staff");
    await shot(outside,"unchanged-guest");
   }else{
    const note=dialog.getByText("姓名與手機和原資料相同，沒有儲存變更。",{exact:true});
    await note.waitFor();assert.ok(await save.isEnabled());await undo.waitFor();
    assert.equal(await blocked.count(),0);
    await outside.getByText(/預約 P004 的聯絡資料未變更/).waitFor();
    // Close the modal before scrolling the outer preview to the staff screenshot.
    await dialog.getByRole("button",{name:"取消",exact:true}).click();
    await dialog.waitFor({state:"hidden"});
    await shot(trail,"unchanged-staff");
    await shot(outside,"unchanged-guest");
    await undo.click();
    await row("P003").locator('input[value="CONFIRMED"]:checked').waitFor({state:"attached"});
    await set("P003","CHECKED_IN");await undo.waitFor();
   }
   await detail.getByText(original,{exact:true}).waitFor();
   await detail.getByText("0912345678",{exact:true}).waitFor();
   await row("P004").getByText("0912345678",{exact:true}).waitFor();
   await edit.click();await name.fill(corrected);await phone.fill("0912");await save.click();
   await dialog.getByRole("alert").getByText(/有效的台灣手機/).waitFor();
   await row("P004").getByText("0912345678",{exact:true}).waitFor();
   await phone.fill("+886 987-654-321");await save.click();await dialog.waitFor({state:"hidden"});
   await detail.getByText(corrected,{exact:true}).waitFor();await detail.getByText("0987654321",{exact:true}).waitFor();
   await row("P004").getByText("0987654321",{exact:true}).waitFor();
   assert.match(await row("P004").innerText(),new RegExp(corrected));
   assert.match(await row("P003").innerText(),new RegExp(originalOther));
   await row("P003").getByText("0912345678",{exact:true}).waitFor();
   await detail.getByText("14:00",{exact:true}).waitFor();
   await blocked.waitFor();
   await set("P004","CHECKED_IN");await set("P004","COMPLETED");await set("P003","COMPLETED");
   await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   assert.equal(await edit.count(),0);
   await nav("mine").click();await guest.getByRole("button",{name:/預約 P004/}).click();
   await detail.getByText(corrected,{exact:true}).waitFor();await detail.getByText("0987654321",{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,noChangeLostMerchantUndo:baseline,actualChangeUpdatedOnly:"P004",originalP003Unchanged:true,bothCompleted:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Salon unchanged contact does not alter a booking");
