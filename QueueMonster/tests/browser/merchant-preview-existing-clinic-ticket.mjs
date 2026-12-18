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
   const page=await context.newPage();page.setDefaultTimeout(12000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=clinic'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');

   const nav=role=>role.locator('[data-nav="customer"][data-tab="queue"]').filter({visible:true}).first();
   const choose=async id=>{await nav(guest).click();await guest.locator('[data-act="unit-choose"][data-id="'+id+'"]').click()};
   const btn=guest.locator('[data-act="unit-take"]'),board=guest.locator(".queue-board");
   const see=num=>board.getByText(num,{exact:true}).first().waitFor();
   const shot=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   const stTab=staff.locator('[data-nav="staff"][data-tab="queue"]').filter({visible:true}).first();
   const card=num=>staff.locator("article.staff-record").filter({hasText:num}).first();
   const row=async num=>{const r=card(num);await r.waitFor({state:"attached"});if(!await r.isVisible())await r.locator("xpath=ancestor::details[1]/summary").click();return r};
   const set=async(num,val)=>{const r=await row(num);await r.locator("label").filter({has:staff.locator('input[value="'+val+'"]')}).click()};
   const repeat=guest.locator('[data-act="open-linked-ticket"]'), unit=guest.locator('article,section,.card').filter({has:guest.locator('#unit-session')}).last();
   await choose('unit1');await btn.click();await see('C1-16');
   await stTab.click();await row('C1-16');
   await choose('unit1');const old=await btn.count()>0;
   if(old){await btn.click();await btn.waitFor();assert.equal(await board.count(),0);assert.equal(await card('C1-16').count(),1)}
   else{await repeat.getByText(/C1-16/).waitFor();assert.equal(await btn.count(),0)}
   await shot(unit,'existing-in-first-room');
   if(!old){await repeat.click();await see('C1-16')}
   await choose('unit2');await btn.click();await see('C2-17');
   await choose('unit1');
   if(!old){await repeat.click();await see('C1-16')}
   await set('C1-16','COMPLETED');
   await choose('unit1');await btn.click();await see('C1-18');
   await choose('unit2');
   if(!old){await repeat.click();await see('C2-17');await shot(board,'other-room-retained')}
   await choose('unit1');
   if(!old){await repeat.click();await see('C1-18')}
   const done=await row('C1-18');await shot(done,'merchant-replacement');await set('C1-18','COMPLETED');
   assert.deepEqual(errors,[]);console.log(JSON.stringify({width,old,first:"C1-16",other:"C2-17",replacement:"C1-18",sameRoomDeadEnd:old}));
   assert.equal(old,process.env.QM_BASELINE==="1","existing ticket should replace the dead duplicate button");
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,'Clinic existing ticket navigation');
