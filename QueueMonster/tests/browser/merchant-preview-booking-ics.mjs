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


   const baseline=process.env.QM_BASELINE==="1", evidence=process.env.EVIDENCE_PREFIX;
   const nav=guest.locator('[data-nav="customer"][data-tab="reserve"]').filter({visible:true}).first();
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const button=detail.locator('[data-act="booking-ics"]');
   const merchant=staff.locator("article.staff-record").filter({hasText:"P003"});
   const storage=[];
   const shot=async(el,name)=>{if(evidence)await el.screenshot({path:evidence+name+"-"+width+".png"})};
   const download=async(utc)=>{
    const pending=page.waitForEvent("download");await button.click();const file=await pending;
    await detail.getByRole("status").filter({hasText:/尚未加入您的行事曆/}).waitFor();
    assert.match(file.suggestedFilename(),/試用.*\.ics$/);
    const raw=await readFile(await file.path(),"utf8");
    const unfolded=raw.replace(/\r\n[ \t]/g,"");
    assert.match(unfolded,/BEGIN:VEVENT\r\n/);assert.match(unfolded,/SUMMARY:[^\r\n]*試用/);
    assert.match(unfolded,/一次性行事曆匯出/);assert.ok(!/0912345678|試用顧客 P003/.test(raw));
    assert.match(unfolded,new RegExp("DTSTART:20261220T"+utc+"00Z"));
    const uid=unfolded.match(/^UID:(.+)\r$/m)[1];storage.push(uid);
    if(evidence)await file.saveAs(evidence+utc+"-"+width+".ics");
   };
   await nav.click();await guest.locator("#customer-day").fill("2026-12-20");
   await guest.locator("#customer-book-name").fill("試用顧客 P003");
   await guest.locator("#customer-book-phone").fill("0912345678");
   await guest.locator('[data-slot="14:00"]').click();await guest.locator('[data-act="book"]').click();await guest.locator('[data-act="book-final"]').click();
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   const inStaff=async(time)=>{await merchant.waitFor({state:"attached"});if(!await merchant.isVisible())await merchant.locator("xpath=ancestor::details[1]/summary").click();await merchant.getByText(new RegExp("預約 P003.*"+time)).waitFor()};
   await inStaff("14:00");await button.waitFor();assert.equal(await button.isDisabled(),baseline);
   if(baseline)assert.match(await button.getAttribute("title"),/不在本次試用/);else await download("0600");
   await shot(detail,"first");
   await detail.getByRole("button",{name:"修改預約日期／人數",exact:true}).click();
   await detail.locator("#edit-book-time").selectOption("15:00");await detail.getByRole("button",{name:"儲存預約修改",exact:true}).click();
   await detail.getByText("15:00",{exact:true}).waitFor();await inStaff("15:00");
   await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/預約 P003/}).click();
   await detail.getByText("15:00",{exact:true}).waitFor();assert.equal(await button.isDisabled(),baseline);
   if(!baseline){await download("0700");assert.equal(storage[1],storage[0],"the same booking retains its calendar UID");}
   await shot(detail,"rescheduled");await shot(merchant,"staff");
   page.once("dialog",dialog=>dialog.accept());await detail.getByRole("button",{name:"取消預約",exact:true}).click();
   await detail.getByRole("heading",{name:"預約已取消"}).waitFor();assert.equal(await detail.locator('[data-act="booking-ics"]').count(),0);
   await merchant.locator('input[data-status-kind="reservation"][value="CANCELLED"]:checked').waitFor({state:"attached"});
   await shot(detail,"cancelled");
   assert.deepEqual(errors,[]);
   console.log(width+"px PASS ["+(live?"public MAIN":"isolated release build")+"]: P003 created 14:00 → seller confirmed → "+(baseline?"ICS excluded (disabled)":"ICS download DTSTART 06:00Z")+ " → changed to 15:00, reopened from customer history, same merchant record → "+(baseline?"ICS still disabled":"ICS download DTSTART 07:00Z, same UID, trial label, no personal contact")+" → cancelled both views; no calendar control remains.");
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Trial booking calendar");
