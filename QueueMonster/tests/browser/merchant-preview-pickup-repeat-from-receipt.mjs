import assert from "node:assert/strict";
import {isPreviewPickupConfirmation} from "./accept-preview-pickup-confirmations.mjs";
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
   const mine=guest.locator('[data-nav="customer"][data-tab="mine"]').filter({visible:true}).first();
   const orderPage=guest.getByRole("button",{name:"線上點餐",exact:true});
   const note=guest.locator("#pickup-note"),board=page.frameLocator("#board-preview");
   const row=(scope,number)=>scope.locator('.inset').filter({has:scope.getByText(number,{exact:true})}).filter({visible:true}).first();
   const history=number=>guest.locator('[data-act="open-cross-order"]').filter({hasText:new RegExp(number)});
   const item=(label,verb="增加")=>guest.getByRole("button",{name:verb+" "+label,exact:true});
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const click=(number,label)=>row(staff,number).getByRole("button",{name:label,exact:true}).click();
   const verifyReceipt=async number=>receipt.getByText("訂單編號 "+number,{exact:true}).waitFor();
   const place=async number=>{
    await guest.locator('[data-act="pickup-review"]').click();
    await guest.locator('[data-act="pickup-submit"]').click();await verifyReceipt(number);
   };
   const fulfill=async number=>{
    await page.clock.runFor(16000);
    await click(number,"接單");await click(number,"已完成待取");
    await board.locator("#ready").getByText(number,{exact:true}).waitFor();
    await click(number,"確認已取餐");await complete.waitFor();
    await board.locator("#ready").getByText(number,{exact:true}).waitFor({state:"detached"});
   };
   const prompts=[];let acceptReplace=false;
   page.on("dialog",async dialog=>{
    if(isPreviewPickupConfirmation(dialog)){await dialog.accept();return;}
    assert.equal(dialog.type(),"confirm");prompts.push(dialog.message());
    if(acceptReplace)await dialog.accept();else await dialog.dismiss();
   });
   await item("招牌蛋餅").click();await item("奶茶").click();
   await note.fill("匿名舊單備註，不沿用");
   await place("B003");
   assert.equal(await receipt.getByRole("button",{name:"用這筆餐點再點一次",exact:true}).count(),0,"pending receipt keeps the original cancel path");
   await fulfill("B003");
   await orderPage.click();
   await item("火腿蛋吐司").click();await note.fill("未送出的測試草稿");
   await mine.click();assert.equal(await history("B002").count(),0,"another customer's trial order is not in my history");
   await history("B003").click();await verifyReceipt("B003");await complete.waitFor();
   const repeat=receipt.getByRole("button",{name:"用這筆餐點再點一次",exact:true});
   let action=repeat;
   if(baseline){
    assert.equal(await repeat.count(),0,"completed receipts don't offer reorder; it is elsewhere");
    await shot(receipt,"completed-receipt");
    await orderPage.click();
    action=row(guest,"B003").getByRole("button",{name:"再點一次",exact:true});
   }else{
    await repeat.waitFor();await shot(receipt,"completed-receipt");
   }
   await action.click();assert.equal(prompts.length,1);assert.match(prompts[0],/不會送出訂單/);
   if(!baseline){
    await verifyReceipt("B003");await orderPage.click();
   }
   assert.equal(await note.inputValue(),"未送出的測試草稿");
   assert.ok(await guest.getByText("共 1 份",{exact:true}).isVisible());
   if(!baseline){await mine.click();await history("B003").click();await verifyReceipt("B003")}
   acceptReplace=true;await action.click();
   const staged=guest.getByRole("status").filter({hasText:"已帶入 B003 的餐點"});
   await staged.waitFor();await shot(staged,"draft-status");
   assert.equal(await note.inputValue(),"","do not carry either old note or replaced note into the cart");
   assert.equal(await row(staff,"B004").count(),0);
   assert.equal(await receipt.count(),0);
   await item("招牌蛋餅").click(); // editable: two egg pancakes, one tea
   await note.fill("本次測試新備註");
   await guest.locator('[data-act="pickup-review"]').click();
   const checkout=guest.locator('[data-pickup-review-controls]');
   const summary=await checkout.getByText(/^餐點：/).innerText();
   assert.match(summary,/招牌蛋餅 × 2/);assert.match(summary,/奶茶 × 1/);assert.doesNotMatch(summary,/火腿蛋吐司/);
   assert.equal(await row(staff,"B004").count(),0,"only actual submission starts handoff");
   await shot(checkout.getByText(/^餐點：/),"fresh-checkout");
   await guest.locator('[data-act="pickup-submit"]').click();await verifyReceipt("B004");
   assert.equal(await row(staff,"B004").count(),0,"15-second local cancellation period is retained");
   await fulfill("B004");
   assert.match(await row(staff,"B004").innerText(),/招牌蛋餅 × 2/);
   assert.match(await row(staff,"B004").innerText(),/奶茶 × 1/);
   assert.match(await receipt.innerText(),/本次測試新備註/);
   assert.doesNotMatch(await receipt.innerText(),/原單|匿名舊單備註|未送出的測試草稿/);
   await receipt.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await history("B003").click();await verifyReceipt("B003");await complete.waitFor();
   assert.match(await receipt.innerText(),/招牌蛋餅 × 1/);assert.match(await receipt.innerText(),/匿名舊單備註/);
   await receipt.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await history("B004").click();await verifyReceipt("B004");await complete.waitFor();
   await shot(receipt,"new-order-history");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,receiptReorder:!baseline,priorDraftPreservedOnDecline:true,cartSeparateFromPurchase:true,order:"B003 → B004",summary,staffAndGuestCompleted:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Repeat your completed trial pickup order from its receipt");
