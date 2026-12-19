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
const failures=[],blocked=!live&&process.env.QM_BLOCK_FULLSCREEN==="1";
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
     return route.fulfill({contentType:type||"application/octet-stream",body,
      ...(blocked&&u.pathname==="/queue-preview.html"&&!u.searchParams.has("pane")?{headers:{"permissions-policy":"fullscreen=()"}}:{})});
    }catch{return route.abort()}
   });
   const page=await context.newPage();page.setDefaultTimeout(30000);acceptPreviewPickupConfirmations(page);
   const errors=[],alerts=[];page.on('pageerror',error=>errors.push(error.message));
   page.on('dialog',dialog=>{if(dialog.type()==='alert')alerts.push(dialog.message());});
   await page.clock.install({time:new Date("2026-12-19T01:00:00Z")});
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=breakfast'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const board=page.frameLocator('#board-preview'), frame=page.locator("#staff-root");
   const staffPage=await (await frame.elementHandle()).contentFrame();
   const order=staff.locator('.inset').filter({has:staff.getByText("B003",{exact:true})}).filter({visible:true}).first();
   const detail=guest.locator('[data-customer-detail="order"]'), kitchen=staff.getByRole("region",{name:"訂單 B003"});
   const note="招牌蛋餅和奶茶請分開裝";
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png",timeout:10000})};
   await guest.locator('[data-act="pickup-method"][data-value="immediate"]').click();
   await guest.getByRole("button",{name:"增加 招牌蛋餅",exact:true}).click();
   await guest.getByRole("button",{name:"增加 招牌蛋餅",exact:true}).click();
   await guest.getByRole("button",{name:"增加 奶茶",exact:true}).click();
   await guest.locator("#pickup-note").fill(note);
   await guest.locator('[data-act="pickup-review"]').click();
   await guest.getByText("備註："+note,{exact:true}).waitFor();
   await guest.locator('[data-act="pickup-submit"]').click();
   await detail.getByText("訂單編號 B003",{exact:true}).waitFor();
   assert.equal(await order.count(),0);
   await page.clock.runFor(16000);
   await staff.getByRole("button",{name:"重新整理訂單",exact:true}).click();
   await order.getByRole("button",{name:"接單",exact:true}).click();
   await detail.getByText("已接單・待製作",{exact:true}).first().waitFor();
   await staff.getByRole("button",{name:"廚房大字模式",exact:true}).click();
   await kitchen.getByText("招牌蛋餅 × 2",{exact:true}).waitFor();
   await kitchen.getByText("奶茶 × 1",{exact:true}).waitFor();
   await kitchen.getByText("備註："+note,{exact:true}).waitFor();
   const fullscreen=staff.getByRole("button",{name:"切換全螢幕",exact:true});
   if(baseline){
    assert.ok(await fullscreen.isDisabled(),"old build shows the control but disables it in trial");
    assert.equal(await fullscreen.getAttribute("data-preview-unavailable"),"true");
   }else await fullscreen.click({timeout:7000});
   if(baseline||blocked){
    assert.equal(await staffPage.evaluate(()=>document.fullscreenElement),null);
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
    if(blocked){assert.deepEqual(alerts.map(message=>message.split("：")[0]),["此瀏覽器無法切換全螢幕"]);}
    else{assert.deepEqual(alerts,[]);}
    await shot(fullscreen.locator(".."),"button");
    if(evidence)await page.screenshot({path:evidence+"fullscreen-control-"+width+".png",timeout:10000});
   }else{
    await staffPage.waitForFunction(()=>document.fullscreenElement===document.documentElement);
    assert.equal(await page.evaluate(()=>document.fullscreenElement?.id),"staff-root");
    await shot(fullscreen.locator(".."),"button");
    if(evidence)await page.screenshot({path:evidence+"fullscreen-control-"+width+".png",timeout:10000});
   }
   await shot(kitchen,"kitchen-order");
   await kitchen.getByRole("button",{name:"開始製作",exact:true}).click();
   if(!baseline&&!blocked)assert.ok(await staffPage.evaluate(()=>document.fullscreenElement===document.documentElement),"data update must not leave kitchen fullscreen");
   await kitchen.getByRole("button",{name:"完成待取",exact:true}).click();
   await kitchen.getByText("已完成待取",{exact:true}).waitFor();
   if(!baseline&&!blocked){await fullscreen.click();await page.waitForFunction(()=>!document.fullscreenElement);assert.equal(await staffPage.evaluate(()=>!document.fullscreenElement),true);}
   await guest.getByRole("heading",{name:"餐點已完成待取",exact:true}).waitFor();
   await board.locator("#ready").getByText("B003",{exact:true}).waitFor();
   assert.equal(await board.getByText(note,{exact:true}).count(),0);
   await kitchen.getByRole("button",{name:"已取餐",exact:true}).click();
   await detail.getByRole("heading",{name:"已完成取餐",exact:true}).waitFor();
   await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/B003/}).click();
   await detail.getByText("招牌蛋餅 × 2",{exact:true}).waitFor();
   await detail.getByText("奶茶 × 1",{exact:true}).waitFor();
   await detail.getByText(note,{exact:true}).waitFor();
   await detail.getByRole("heading",{name:"已完成取餐",exact:true}).waitFor();
   await shot(detail,"guest-history");
   await staff.getByRole("button",{name:"返回一般訂單",exact:true}).click();
   await staff.locator(".pickup-history-panel").getByText("B003",{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,blocked,fullscreenOpened:!baseline&&!blocked,explicitUnsupportedMessage:blocked,sameOrderKept:true,completed:true,items:["招牌蛋餅 × 2","奶茶 × 1"],publicBoardNote:false,merchantAndCustomerHistory:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Trial kitchen fullscreen workflow");
