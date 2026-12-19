import assert from "node:assert/strict";
import {acceptPreviewPickupConfirmations} from "./accept-preview-pickup-confirmations.mjs";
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
   const page=await context.newPage();acceptPreviewPickupConfirmations(page);page.setDefaultTimeout(30000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.install({time:new Date("2026-12-19T01:00:00Z")});
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=breakfast'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const panel=guest.locator('[data-pickup-review-controls]');
   const notice=panel.getByRole("status").filter({hasText:"訂餐內容已修改，請重新確認。"});
   const review=panel.locator('[data-act="pickup-review"]'),submit=panel.locator('[data-act="pickup-submit"]');
   const landline=process.env.QM_PHONE_TYPE==="landline";
   const phone=guest.locator(landline?"#pickup-customer-local":"#pickup-customer-phone"),note=guest.locator("#pickup-note");
   const detail=guest.locator('[data-customer-detail="order"]');
   const merchant=staff.locator('.inset').filter({has:staff.getByText("B003",{exact:true})}).filter({visible:true}).first();
   const shot=async(el,name)=>{if(evidence)await el.screenshot({path:evidence+name+"-"+width+".png"})};
   const oldNote="備註 A：請加辣",newNote="備註 B：不要加辣";
   const oldPhone=landline?"0223456789":"0912345678",newPhone=landline?"0228765432":"0987654321";
   const input=number=>landline?number.slice(2):number;
   const focused=el=>el.evaluate(node=>node===node.ownerDocument.activeElement);
   await guest.locator('[data-act="pickup-method"][data-value="immediate"]').click();
   await guest.getByRole("button",{name:"增加 招牌蛋餅",exact:true}).click();
   if(landline){await guest.locator("#pickup-phone-type").selectOption("landline");await guest.locator("#pickup-customer-area").selectOption("02");}
   await phone.fill(input(oldPhone));await note.fill(oldNote);await review.click();
   await panel.getByText("備註："+oldNote,{exact:true}).waitFor();
   await panel.getByText("聯絡電話："+oldPhone,{exact:true}).waitFor();
   await note.fill(newNote);
   if(baseline){
    assert.equal(await panel.getByText("備註："+oldNote,{exact:true}).isVisible(),true);
    assert.equal(await submit.isEnabled(),true);
   }else{
    await notice.waitFor();
    assert.equal(await submit.count(),0);assert.ok(await focused(note));
    assert.equal(await note.inputValue(),newNote);
    await shot(panel,"note-invalidated");
    await review.click();
    await panel.getByText("備註："+newNote,{exact:true}).waitFor();
   }
   await phone.fill(input(newPhone));
   if(baseline){
    assert.equal(await panel.getByText("聯絡電話："+oldPhone,{exact:true}).isVisible(),true);
    assert.equal(await submit.isEnabled(),true);
    await shot(panel,"stale-summary");
   }else{
    await notice.waitFor();assert.ok(await focused(phone));
    assert.equal(await submit.count(),0);
    assert.equal(await staff.getByText("B003",{exact:true}).count(),0);
    await shot(panel,"phone-invalidated");
    await review.click();
    await panel.getByText("聯絡電話："+newPhone,{exact:true}).waitFor();
    await panel.getByText("備註："+newNote,{exact:true}).waitFor();
    await shot(panel,"fresh-summary");
   }
   await panel.getByText("餐點：招牌蛋餅 × 1",{exact:true}).waitFor();
   await submit.click();
   await detail.getByText("訂單編號 B003",{exact:true}).waitFor();
   assert.equal(await merchant.count(),0,"staff must not get the order during the customer's 15-second grace period");
   await page.clock.runFor(16000);
   await merchant.getByText(/備註：備註 B：不要加辣/).waitFor();
   assert.match(await merchant.innerText(),new RegExp(newPhone));
   assert.doesNotMatch(await merchant.innerText(),new RegExp(oldPhone));
   await shot(merchant,"staff-received");
   const accept=merchant.getByRole("button",{name:"接單",exact:true});
   await accept.click();await detail.getByText("已接單・待製作",{exact:true}).first().waitFor();
   await merchant.getByRole("button",{name:"已完成待取",exact:true}).click();await detail.getByText("餐點已完成待取",{exact:true}).waitFor();
   await merchant.getByRole("button",{name:"確認已取餐",exact:true}).click();await detail.getByText("已完成取餐",{exact:true}).waitFor();
   await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/B003/}).click();
   await detail.getByText("訂單編號 B003",{exact:true}).waitFor();
   await detail.getByText("已完成取餐",{exact:true}).waitFor();
   await detail.getByText(newNote,{exact:true}).waitFor();
   await detail.getByText("招牌蛋餅 × 1",{exact:true}).waitFor();
   await shot(detail,"customer-history");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,contact:landline?"landline":"mobile",oldReviewCouldSubmit:baseline,merchantActual:{"note":newNote,"phone":newPhone},receivedAfterGrace:true,customerHistoryCompleted:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Preview pickup review freshness");
