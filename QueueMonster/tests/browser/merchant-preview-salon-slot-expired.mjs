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
   const day=guest.locator("#customer-day"),name=guest.locator("#customer-book-name"),phone=guest.locator("#customer-book-phone"),party=guest.locator("#customer-party");
   const cut=guest.locator('input[data-menu-choice="booking"][value="cut"]');
   const review=guest.locator('[data-act="book"]'),final=guest.locator('[data-act="book-final"]');
   const confirmation=guest.getByRole("group",{name:"預約二次確認"});
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const merchant=staff.locator("article.staff-record").filter({hasText:"P003"});
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const fakeName="試用預約員";const fakePhone="0912345678";
   await day.fill("2026-12-19");await party.fill("2");await name.fill(fakeName);await phone.fill(fakePhone);await cut.check();
   await guest.locator('[data-slot="11:00"]').click();await review.click();
   await confirmation.getByText("時間：11:00",{exact:true}).waitFor();
   await page.clock.setFixedTime(new Date("2026-12-19T03:01:00Z"));
   await final.click();
   if(baseline){
    assert.equal(await confirmation.getByText("時間：11:00",{exact:true}).isVisible(),true);
    assert.doesNotMatch(await page.locator("#preview-feedback").innerText(),/未建立|預約失敗/);
    await shot(confirmation.locator("xpath=.."),"stale-confirmation");
    await guest.locator('[data-act="book-back"]').click();
   }else{
    const error=guest.getByRole("alert").filter({hasText:/所選時段已過.*沒有建立預約/});
    await error.waitFor();assert.equal(await final.count(),0);
    assert.ok(await error.evaluate(node=>node===node.ownerDocument.activeElement));
    await shot(day.locator("xpath=ancestor::section[1]"),"recoverable-error");
   }
   assert.equal(await merchant.count(),0);
   assert.equal(await guest.locator('[data-slot="11:00"]').count(),0);
   assert.equal(await day.inputValue(),"2026-12-19");
   assert.equal(await name.inputValue(),fakeName);assert.equal(await phone.inputValue(),fakePhone);
   assert.equal(await party.inputValue(),"2");assert.ok(await cut.isChecked());
   await guest.locator('[data-slot="14:00"]').click();await review.click();
   await confirmation.getByText("時間：14:00",{exact:true}).waitFor();
   await confirmation.getByText("人數：2 位",{exact:true}).waitFor();
   await confirmation.getByText("服務／品項：洗剪",{exact:true}).waitFor();
   await shot(confirmation.locator("xpath=.."),"new-confirmation");
   await final.click();
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();await detail.getByText("14:00",{exact:true}).waitFor();
   await merchant.getByText(/預約 P003.*14:00/).waitFor();
   assert.equal(await merchant.count(),1);
   await shot(merchant,"staff-accepted");
   const set=async status=>{
    const input=merchant.locator('input[data-status-kind="reservation"][value="'+status+'"]');
    await merchant.waitFor({state:"attached"});
    if(!await merchant.isVisible())await merchant.locator("xpath=ancestor::details[1]/summary").click();
    await merchant.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+status+'"]')}).click();
    await input.and(staff.locator(":checked")).waitFor({state:"attached"});
   };
   await set("CHECKED_IN");await detail.getByRole("heading",{name:"已完成報到",exact:true}).waitFor();
   await set("COMPLETED");await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/預約 P003/}).click();
   await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
   await detail.getByText("14:00",{exact:true}).waitFor();
   await shot(detail,"history");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,stale11StillVisible:baseline,recoverableError:!baseline,formPreserved:true,merchantP003:"14:00",customerHistoryCompleted:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Salon stale slot receipt");
