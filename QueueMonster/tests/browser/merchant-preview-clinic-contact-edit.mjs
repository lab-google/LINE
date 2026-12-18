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
 for(const [width,height] of [[390,844],[1366,768]]){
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


   const baseline=process.env.QM_BASELINE==="1";
   const nav=guest.locator('[data-nav="customer"][data-tab="reserve"]').filter({visible:true}).first();
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const book=async number=>{
    await nav.click();await guest.locator('[data-act="unit-choose"][data-id="unit2"]').click();
    await guest.locator('#customer-day').fill("2026-12-20");
    await guest.locator("#customer-book-name").fill("林小星");
    await guest.locator("#customer-book-phone").fill("0912345678");
    await guest.locator('[data-act="unit-book-review"]').click();await guest.locator('[data-act="unit-book-final"]').click();
    await detail.getByText("預約編號 "+number,{exact:true}).waitFor();
   };
   const row=number=>staff.locator("article.staff-record").filter({hasText:new RegExp("預約 "+number+"(?:\\b|\\s)")});
   const merchant=async number=>{
    const el=row(number);await el.waitFor({state:"attached"});
    if(!await el.isVisible())await el.locator("xpath=ancestor::details[1]/summary").click();
    return el;
   };
   const edit=detail.locator('[data-act="edit-book-contact"]');
   const dialog=guest.getByRole("dialog",{name:"修改預約聯絡資料"});
   const shot=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   await book("P003");await detail.getByText("0912345678",{exact:true}).waitFor();
   const initial=await merchant("P003");
   await initial.getByText("0912345678",{exact:true}).waitFor();
   assert.equal(await edit.isDisabled(),baseline);
   await shot(detail,"guest-initial-actions");
   if(!baseline){
    await edit.click();await shot(dialog,"guest-edit-form");await dialog.getByRole("textbox",{name:"預約姓名"}).fill("取消不應儲存");
    await dialog.getByRole("textbox",{name:"預約姓名"}).press("Escape");await dialog.waitFor({state:"hidden"});
    await detail.getByText("林小星",{exact:true}).waitFor();
    await edit.click();
    await dialog.getByRole("textbox",{name:"預約姓名"}).fill("月光聯絡");
    await dialog.getByRole("textbox",{name:"聯絡手機"}).fill("0912");
    await dialog.getByRole("button",{name:"儲存修改"}).click();
    await dialog.getByRole("alert").getByText(/有效的台灣手機/).waitFor();
    await initial.getByText("0912345678",{exact:true}).waitFor();
    await dialog.getByRole("textbox",{name:"聯絡手機"}).fill("+886 987-654-321");
    await dialog.getByRole("button",{name:"儲存修改"}).click();
    await dialog.waitFor({state:"hidden"});
    await detail.getByText("月光聯絡",{exact:true}).waitFor();
    await detail.getByText("0987654321",{exact:true}).waitFor();
    await initial.getByText("0987654321",{exact:true}).waitFor();
    assert.match(await initial.innerText(),/月光聯絡/);
   }
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await detail.getByText("2026-12-20",{exact:true}).waitFor();
   await detail.getByText("09:00",{exact:true}).waitFor();
   await detail.getByText("1 位",{exact:true}).waitFor();
   await initial.getByText(/第二診間/).first().waitFor();
   await shot(detail,"guest-contact-result");await shot(initial,"staff-contact-result");
   page.once("dialog",d=>d.accept());await detail.locator('[data-act="cancel-my-book"]').click();
   await detail.getByRole("heading",{name:"預約已取消"}).waitFor();
   assert.equal(await edit.count(),0);
   const closed=await merchant("P003");
   await closed.getByText("已取消",{exact:true}).first().waitFor();
   await closed.getByText(baseline?"0912345678":"0987654321",{exact:true}).waitFor();
   assert.match(await (await merchant("P002")).innerText(),/示範顧客二/);
   if(!baseline){
    await book("P004");await edit.click();await dialog.waitFor();
    const other=await merchant("P004");
    await other.locator("label").filter({has:staff.locator('input[value="CANCELLED"]')}).click();
    await detail.getByRole("heading",{name:"預約已取消"}).waitFor();await dialog.waitFor({state:"hidden"});
    await detail.getByText("0912345678",{exact:true}).waitFor();
   }
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,baseline,editEnabled:!baseline,appointment:"P003",cancelled:true,anotherAppointmentProtected:true}));
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Clinic trial contact edit");
