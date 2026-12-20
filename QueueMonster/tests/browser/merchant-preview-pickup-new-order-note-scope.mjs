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
   const receipt=guest.locator('[data-customer-detail="order"]');
   const complete=receipt.getByRole("heading",{name:"已完成取餐",exact:true});
   const orderPage=guest.getByRole("button",{name:"線上點餐",exact:true});
   const review=guest.locator('[data-pickup-review-controls]');
   const note=guest.locator("#pickup-note"),phone=guest.locator("#pickup-customer-phone");
   const board=page.frameLocator("#board-preview");
   const row=number=>staff.locator(".inset").filter({has:staff.getByText(number,{exact:true})}).filter({visible:true}).first();
   const history=number=>guest.locator('[data-act="open-cross-order"]').filter({hasText:new RegExp(number)});
   const item=label=>guest.getByRole("button",{name:"增加 "+label,exact:true});
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const action=(number,label)=>row(number).getByRole("button",{name:label,exact:true}).click();
   const confirm=()=>guest.locator('[data-act="pickup-review"]').click();
   const opened=number=>receipt.getByText("訂單編號 "+number,{exact:true}).waitFor();
   const submit=async number=>{await guest.locator('[data-act="pickup-submit"]').click();await opened(number)};
   const handoff=async number=>{
    assert.equal(await row(number).count(),0,"nothing reaches staff during the 15-second cancellation period");
    await page.clock.runFor(16000);await row(number).waitFor();
   };
   const fulfill=async number=>{
    await action(number,"接單");await action(number,"已完成待取");
    await board.locator("#ready").getByText(number,{exact:true}).waitFor();
    await action(number,"確認已取餐");await complete.waitFor();
    await board.locator("#ready").getByText(number,{exact:true}).waitFor({state:"detached"});
   };
   const noteA="這筆蛋餅不要加醬";
   const back=()=>receipt.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await item("招牌蛋餅").click();
   const retainedContact=await phone.inputValue();
   await note.fill(noteA);await confirm();
   await review.getByText("備註："+noteA,{exact:true}).waitFor();
   await guest.locator('[data-act="pickup-review-back"]').click();
   assert.equal(await note.inputValue(),noteA,"back from confirmation retains the current unsent draft");
   await confirm();
   await submit("B003");await handoff("B003");
   await row("B003").getByText(new RegExp(noteA)).waitFor();
   await fulfill("B003");
   await receipt.getByText(noteA,{exact:true}).waitFor();

   await orderPage.click();
   await note.waitFor();
   const carryOver=await note.inputValue();
   assert.equal(carryOver,baseline?noteA:"");
   assert.equal(await phone.inputValue(),retainedContact,"reusable contact is not the prior order note");
   await item("奶茶").click();
   // The second order is independent: don't type in or touch its note at all.
   await confirm();assert.equal(await row("B004").count(),0);
   const shown=review.getByText("備註："+(baseline?noteA:"無"),{exact:true});
   await shown.waitFor();await shot(shown,"second-review-note");
   await submit("B004");await handoff("B004");
   const merchantNote=row("B004").getByText(baseline?new RegExp(noteA):/無備註/);
   await merchantNote.waitFor();await shot(merchantNote,"second-merchant-note");
   assert.match(await row("B004").innerText(),/奶茶 × 1/);
   await fulfill("B004");
   await back();await history("B003").click();await opened("B003");
   await receipt.getByText(noteA,{exact:true}).waitFor();
   await shot(receipt.getByText(noteA,{exact:true}),"first-history-note");
   await back();await history("B004").click();await opened("B004");await complete.waitFor();
   assert.equal(await receipt.getByText(noteA,{exact:true}).count(),baseline?1:0);
   assert.equal(await receipt.getByRole("heading",{name:"給店家的備註",exact:true}).count(),baseline?1:0);
   await shot(receipt.locator(".customer-detail-heading"),"second-history");
   if(process.env.QM_LATE_NOTE==="1"){
    await orderPage.click();await item("火腿蛋吐司").click();
    await note.fill("送出的備註");await confirm();
    // The original click and input run before the queued parent postMessage
    // acknowledgement. This uses the real checkout and the normal input handler.
    await guest.locator('[data-act="pickup-submit"]').evaluate(button=>{
     button.click();
     const field=document.querySelector("#pickup-note");
     field.value="稍後編輯的新草稿";
     field.dispatchEvent(new Event("input",{bubbles:true}));
    });
    await opened("B005");
    await receipt.getByText("送出的備註",{exact:true}).waitFor();
    await orderPage.click();await note.waitFor();
    assert.equal(await note.inputValue(),"稍後編輯的新草稿");
   }
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,first:"B003 蛋餅",second:"B004 奶茶",oldNoteCarriedToSecond:baseline,firstNotePreserved:true,unsubmittedNotePreserved:true,sameReusableContact:true,bothCompletedInTrial:true,...(process.env.QM_LATE_NOTE==="1"?{typedAfterSubmitPreserved:true}:{})}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"A new trial pickup order starts with its own note");
