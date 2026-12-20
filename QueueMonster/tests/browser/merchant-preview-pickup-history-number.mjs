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
   const page=await context.newPage();acceptPreviewPickupConfirmations(page);page.setDefaultTimeout(live?45000:14500);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.install({time:new Date("2026-12-19T01:00:00Z")});
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=breakfast'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),board=page.frameLocator("#board-preview");
   const receipt=guest.locator('[data-customer-detail="order"]'), completed=receipt.getByRole("heading",{name:"已完成取餐",exact:true});
   const ordersTab=guest.getByRole("button",{name:"線上點餐",exact:true});
   const list=staff.locator(".pickup-history-panel"),scope=list.locator(".staff-actionbar").first();
   const entry=number=>list.locator(".inset").filter({has:staff.getByText(number,{exact:true})});
   const active=number=>staff.locator(".inset").filter({has:staff.getByText(number,{exact:true})}).filter({visible:true}).first();
   const query=list.locator("#trial-pickup-order-number"), form=list.locator("[data-trial-pickup-history-search]");
   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"});};
   const setFilter=filter=>list.locator('[data-act="pickup-history-filter"][data-filter="'+filter+'"]').click();
   const runQuery=async value=>{await query.fill(value);await query.press("Enter");};
   const read=number=>receipt.getByText("訂單編號 "+number,{exact:true}).waitFor();
   const oldCode="B003",newCode="B004";
   const buy=async code=>{
    await guest.getByRole("button",{name:"增加 招牌蛋餅",exact:true}).click();
    await guest.locator('[data-act="pickup-review"]').click();
    await guest.locator('[data-act="pickup-submit"]').click();
    await read(code);
   };
   const handoff=async code=>{
    assert.equal(await active(code).count(),0);
    await page.clock.runFor(16000);
    await active(code).waitFor();
   };
   const fulfill=async code=>{
    const current=active(code);
    await current.getByRole("button",{name:"接單",exact:true}).click();
    await current.getByRole("button",{name:"已完成待取",exact:true}).click();
    await board.locator("#ready").getByText(code,{exact:true}).waitFor();
    await current.getByRole("button",{name:"確認已取餐",exact:true}).click();
    await completed.waitFor();
   };
   await buy(oldCode);await handoff(oldCode);await fulfill(oldCode);
   await ordersTab.click();await buy(newCode);
   if(!baseline){
    await runQuery(newCode);
    await list.getByText("目前沒有符合條件的訂單。",{exact:true}).waitFor();
    assert.equal(await entry(newCode).count(),0,"the customer's unhanded order is not a history record");
   }
   await handoff(newCode);
   if(!baseline){
    await entry(newCode).getByText("待接單",{exact:true}).waitFor();
    assert.equal(await query.inputValue(),newCode,"the scoped filter persists through actual handoff");
    assert.equal(await entry(oldCode).count(),0);
    assert.equal(await entry(newCode).locator('[data-act="pickup-status"]').count(),0);
    await form.getByRole("button",{name:"清除單號",exact:true}).click();
   }
   await fulfill(newCode);
   await setFilter("closed");
   await entry(oldCode).getByText("已取餐",{exact:true}).waitFor();
   await entry(newCode).getByText("已取餐",{exact:true}).waitFor();
   assert.match(await entry(oldCode).innerText(),/招牌蛋餅 × 1/);
   assert.match(await entry(newCode).innerText(),/招牌蛋餅 × 1/);
   if(baseline){
    assert.equal(await query.count(),0,"old published order history requires manually comparing the list");
    await shot(scope,"merchant-no-order-lookup");
   }else{
    await runQuery("  b004 ");
    const chosen=entry(newCode);
    await chosen.getByText("已取餐",{exact:true}).waitFor();
    assert.equal(await entry(oldCode).count(),0);
    assert.equal(await chosen.getByText(/聯絡電話/).count(),0);
    assert.equal(await chosen.locator('[data-act="pickup-status"]').count(),0);
    assert.match(await chosen.innerText(),/招牌蛋餅 × 1/);
    assert.match(await chosen.innerText(),/NT\$\s*40/);
    await shot(chosen,"merchant-exact-found");
    await shot(form,"merchant-search");
    await setFilter("active");
    await list.getByText("目前沒有符合條件的訂單。",{exact:true}).waitFor();
    assert.equal(await entry(newCode).count(),0);
    assert.ok(await board.locator("#ready").getByText("B002",{exact:true}).count(),"history lookup must not change the live board");
    await setFilter("closed");
    await chosen.waitFor();
    await runQuery("B00");await form.getByText(/請輸入完整試用單號/).waitFor();
    assert.equal(await entry(oldCode).count(),0);assert.equal(await entry(newCode).count(),0);
    await runQuery("B999");await list.getByText("目前沒有符合條件的訂單。",{exact:true}).waitFor();
    await runQuery(oldCode);await entry(oldCode).getByText("已取餐",{exact:true}).waitFor();
    assert.equal(await entry(newCode).count(),0);
    await form.getByRole("button",{name:"清除單號",exact:true}).click();
    await entry(oldCode).waitFor();await entry(newCode).waitFor();
   }
   const back=()=>receipt.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   const history=code=>guest.locator('[data-act="open-cross-order"]').filter({hasText:new RegExp(code)});
   await back();await history(newCode).click();await read(newCode);await completed.waitFor();
   await shot(receipt.locator(".customer-detail-heading"),"same-customer-receipt");
   await back();await history(oldCode).click();await read(oldCode);await completed.waitFor();
   await back();assert.equal(await history("B002").count(),0);
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,exactNumberLookup:!baseline,first:"B003 蛋餅",second:"B004 蛋餅",bothFulfilled:true,customerCanReopenBoth:true,livePickupBoardUnaffected:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Find the exact fulfilled order with the guest receipt number");
