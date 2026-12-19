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
   const page=await context.newPage();page.setDefaultTimeout(30000);acceptPreviewPickupConfirmations(page);
   const errors=[],alerts=[];page.on('pageerror',error=>errors.push(error.message));
   page.on('dialog',dialog=>{if(dialog.type()==='alert')alerts.push(dialog.message());});
   // Observe real Web Audio scheduling in the staff frame, without replacing its playback.
   await page.addInitScript(()=>{
    if(new URLSearchParams(location.search).get("pane")!=="staff")return;
    const native=window.OscillatorNode?.prototype.start;
    window.__chimeStarts=[];
    if(native)window.OscillatorNode.prototype.start=function(...params){
     const result=native.apply(this,params);
     window.__chimeStarts.push({frequency:this.frequency.value,state:this.context.state});
     return result;
    };
   });
   await page.clock.install({time:new Date("2026-12-19T01:00:00Z")});
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=breakfast'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const board=page.frameLocator("#board-preview");
   const started=()=>staff.locator("body").evaluate(()=>window.__chimeStarts);
   const count=async()=>((await started())||[]).length;
   const audio=staff.locator('[data-act="pickup-sound-toggle"]'),newCount=staff.getByRole("status").filter({hasText:"新增 1 筆訂單"});
   const receipt=guest.locator('[data-customer-detail="order"]');
   const card=number=>staff.locator(".inset").filter({has:staff.getByText(number,{exact:true})}).filter({visible:true}).first();
   const order=async(item,number)=>{
    await guest.getByRole("button",{name:"線上點餐",exact:true}).click();
    await guest.getByRole("button",{name:"增加 "+item,exact:true}).click();
    await guest.locator('[data-act="pickup-review"]').click();
    await guest.locator('[data-act="pickup-submit"]').click();
    await receipt.getByText("訂單編號 "+number,{exact:true}).waitFor();
   };
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const click=(code,label)=>card(code).getByRole("button",{name:label,exact:true}).click();
   const waitAudio=async total=>{
    const frame=await (await page.locator("#staff-root").elementHandle()).contentFrame();
    await frame.waitForFunction(total=>window.__chimeStarts?.length===total,total,{timeout:3500});
   };
   await audio.waitFor();
   assert.equal(await count(),0,"the browser must not play on load");
   if(baseline){
    assert.ok(await audio.isDisabled());
    assert.equal(await audio.getAttribute("data-preview-unavailable"),"true");
    await shot(audio.locator(".."),"sound-control");
   }else{
    await audio.click();
    await staff.getByRole("button",{name:"關閉接單提示音",exact:true}).waitFor();
    await waitAudio(2);
    assert.deepEqual(await started(),[{frequency:880,state:"running"},{frequency:1175,state:"running"}]);
   }
   const initial=baseline?0:2;
   await order("招牌蛋餅","B003");
   assert.equal(await card("B003").count(),0);assert.equal(await count(),initial);
   await receipt.getByRole("button",{name:"取消訂單",exact:true}).click();
   await receipt.getByRole("heading",{name:"訂單已取消",exact:true}).waitFor();
   await page.clock.runFor(16000);
   await staff.getByRole("button",{name:"重新整理訂單",exact:true}).click();
   assert.equal(await card("B003").count(),0);assert.equal(await count(),initial);
   await order("奶茶","B004");
   assert.equal(await card("B004").count(),0);assert.equal(await count(),initial);
   await page.clock.runFor(12000);
   assert.equal(await card("B004").count(),0);assert.equal(await count(),initial);
   await page.clock.runFor(4000);
   await card("B004").getByText("待接單",{exact:true}).waitFor();
   if(!baseline){
    await waitAudio(4);await newCount.waitFor();
    assert.deepEqual((await started()).slice(2),[{frequency:880,state:"running"},{frequency:1175,state:"running"}]);
    await shot(newCount.locator(".."),"sound-control");
   }else assert.equal(await count(),0);
   await staff.getByRole("button",{name:"廚房大字模式",exact:true}).click();
   await staff.getByRole("region",{name:"訂單 B004",exact:true}).waitFor();
   const expectedButton=baseline?"開啟接單提示音":"關閉接單提示音";
   await staff.getByRole("button",{name:expectedButton,exact:true}).waitFor();
   assert.equal(await count(),baseline?0:4);
   await staff.getByRole("button",{name:"返回一般訂單",exact:true}).click();
   await staff.getByRole("button",{name:"重新整理訂單",exact:true}).click();
   await click("B004","接單");
   await receipt.getByText("已接單・待製作",{exact:true}).first().waitFor();
   await click("B004","已完成待取");
   await board.locator("#ready").getByText("B004",{exact:true}).waitFor();
   await click("B004","確認已取餐");
   await receipt.getByRole("heading",{name:"已完成取餐",exact:true}).waitFor();
   await receipt.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/B004/}).click();
   await receipt.getByRole("heading",{name:"已完成取餐",exact:true}).waitFor();
   await photoReceipt();
   assert.equal(await count(),baseline?0:4,"explicit refresh and merchant status changes do not create a new alert");
   await card("B004").locator("summary").click();
   await click("B004","恢復待接單");
   await card("B004").getByText("待接單",{exact:true}).waitFor();
   assert.equal(await count(),baseline?0:4,"an already delivered order restored to NEW is not a new delivery");
   await click("B004","接單");await click("B004","已完成待取");await click("B004","確認已取餐");
   await receipt.getByRole("heading",{name:"已完成取餐",exact:true}).waitFor();
   if(!baseline){
    await audio.click();await staff.getByRole("button",{name:"開啟接單提示音",exact:true}).waitFor();
   }
   await order("火腿蛋吐司","B005");await page.clock.runFor(16000);
   await card("B005").getByText("待接單",{exact:true}).waitFor();
   assert.equal(await count(),baseline?0:4,"new order remains visible but mute means no audio");
   await click("B005","接單");await receipt.getByText("已接單・待製作",{exact:true}).first().waitFor();
   await click("B005","已完成待取");await click("B005","確認已取餐");
   await receipt.getByRole("heading",{name:"已完成取餐",exact:true}).waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(alerts,[]);
   console.log(JSON.stringify({width,live,baseline,oneNewOrderChime:!baseline,enabledSampleOscillators:initial,newOrderOscillators:baseline?0:2,quietOnLoadAndCancel:true,onlyAfterGrace:true,refreshAndStatusSilent:true,modeSwitchKeepsAudioChoice:true,restoringOldOrderSilent:true,muteStillReceives:true,completed:["B004","B005"]}));
   async function photoReceipt(){await shot(receipt.locator(".customer-detail-heading"),"completed-b004")}
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Breakfast new-order chime");
