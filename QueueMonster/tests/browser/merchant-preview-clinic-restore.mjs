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
   const page=await context.newPage();page.setDefaultTimeout(16000);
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
   const book=async (number,party,unit="unit2")=>{
    await nav.click();await guest.locator('[data-act="unit-choose"][data-id="'+unit+'"]').click();
    await guest.locator('#customer-day').fill("2026-12-20");
    await guest.locator("#customer-party").fill(String(party));
    await guest.locator("#customer-book-name").fill("測試顧客"+number);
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
   const shot=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   const choose=async(number,value)=>{const card=await merchant(number);await card.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+value+'"]')}).click()};
   const check=async(number,value)=>await (await merchant(number)).locator('input[data-status-kind="reservation"][value="'+value+'"]').isChecked();
   const history=async number=>{await guest.locator('[data-nav="customer"][data-tab="mine"]').filter({visible:true}).first().click();
    await guest.getByRole("button",{name:new RegExp("預約 "+number)}).click();await detail.getByText("預約編號 "+number,{exact:true}).waitFor()};
   const cancel=async()=>{page.once("dialog",dialog=>dialog.accept());await detail.locator('[data-act="cancel-my-book"]').click();await detail.getByRole("heading",{name:"預約已取消"}).waitFor()};
   await book("P003",7);await cancel();await book("P004",6);await choose("P003","CONFIRMED");
   const isCancelled=await check("P003","CANCELLED"),full=await check("P004","CONFIRMED");
   await shot(await merchant("P003"),"restore-staff");
   await history("P003");const guestCancelled=await detail.getByRole("heading",{name:"預約已取消"}).isVisible();
   await shot(detail,"restore-guest");
   console.log(JSON.stringify({width,baseline,isCancelled,guestCancelled,otherBookingKept:full}));
   assert.equal(isCancelled,!baseline);assert.equal(guestCancelled,!baseline);assert.equal(full,true);
   if(!baseline){
    const alert=(await merchant("P003")).getByRole("alert");
    await alert.getByText(/第二診間.*剩 6 位.*7 位/).waitFor();
    await history("P004");await cancel();await choose("P003","CONFIRMED");assert.ok(await check("P003","CONFIRMED"));
    await history("P003");await detail.getByText("7 位",{exact:true}).waitFor();assert.equal(await detail.getByRole("heading",{name:"預約已取消"}).isVisible(),false);
    // A hidden confirmed booking also stops consuming capacity. The other room must not matter.
    const hide=async n=>{const card=await merchant(n);await card.locator("label").filter({has:staff.locator('input[data-delete-kind="reservation"]')}).click()};
    await hide("P003");await book("P005",6);await book("P006",12,"unit1");await hide("P003");
    assert.ok(await (await merchant("P003")).locator('input[data-delete-kind="reservation"]').isChecked());
    await history("P005");await cancel();await hide("P003");
    assert.equal(await (await merchant("P003")).locator('input[data-delete-kind="reservation"]').isChecked(),false);
    await history("P003");await detail.getByText("7 位",{exact:true}).waitFor();await shot(detail,"recovered-guest");
   }
   assert.deepEqual(errors,[]);
   console.log(width+"px PASS: "+(baseline?"public overbooking reproduced on both roles":"overbooked restore and unhide refused; cancellation releases the original room, without borrowing or blocking seats in the other"));
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Clinic trial capacity restore");
