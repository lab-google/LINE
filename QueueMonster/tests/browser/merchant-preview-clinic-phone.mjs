import assert from "node:assert/strict";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

// Run against the actual static release build; block all remote services.
const dist=process.argv[2], live=dist==="live", current=live&&process.env.QM_CURRENT==="1";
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
   const page=await context.newPage();page.setDefaultTimeout(12000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=clinic'+(live?'&qa='+Date.now():''),{waitUntil:'domcontentloaded'});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');
   const nav=guest.locator('[data-nav="customer"][data-tab="reserve"]').filter({visible:true}).first();
   const evidence=process.env.EVIDENCE_PREFIX;
   const shot=async(locator,name)=>{if(evidence)await locator.screenshot({path:evidence+name+'-'+width+'.png'})};
   for(const [phone,number] of [['+886 912-345-678','P003'],['0912-345-678','P004']]){
    await nav.click();
    await guest.locator('[data-act="unit-choose"][data-id="unit2"]').click();
    const input=guest.locator('#customer-book-phone'),review=guest.locator('[data-act="unit-book-review"]');
    await input.fill('0912');assert.equal(await review.isEnabled(),false);
    await input.fill(phone);await review.click();
    const confirmation=guest.locator('[data-unit-booking-review]');
    await confirmation.getByText(/第二診間/).waitFor();
    await shot(confirmation,'customer-review-'+number);
    await guest.locator('[data-act="unit-book-final"]').click();
    const detail=guest.locator('[data-customer-detail="reservation"]');
    const row=staff.locator('article.staff-record').filter({hasText:new RegExp('預約 '+number)});
    try{await detail.getByText('預約編號 '+number,{exact:true}).waitFor({timeout:4500})}
    catch(error){assert.equal(await row.count(),0);await shot(confirmation,'customer-no-receipt-'+number);throw Error('accepted phone '+phone+' got no appointment '+number,{cause:error})}
    await detail.getByText('0912345678',{exact:true}).waitFor();
    await row.waitFor({state:'attached'});
    if(!await row.isVisible())await staff.locator('summary').filter({hasText:'待處理預約'}).click();
    assert.equal(await row.count(),1);
    await row.getByText('0912345678',{exact:true}).waitFor();
    await shot(detail,'customer-success-'+number);await shot(row,'merchant-receipt-'+number);
   }
   assert.deepEqual(errors,[]);
   console.log(width+': +886 and dashed local numbers both reached the merchant as exact, normalized appointments');
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,'Clinic trial phone-formats failed');
