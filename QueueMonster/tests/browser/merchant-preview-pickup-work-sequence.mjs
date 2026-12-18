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
   const page=await context.newPage();acceptPreviewPickupConfirmations(page);page.setDefaultTimeout(45000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.install({time:new Date("2026-12-19T00:45:00Z")});
   await page.clock.pauseAt(new Date("2026-12-19T00:45:01Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=breakfast'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');




   const tv=page.frameLocator("#board-preview"),detail=guest.locator('[data-customer-detail="order"]');
   const baseline=process.env.QM_BASELINE==="1";
   const panel=staff.getByRole("heading",{name:"取餐訂單管理",exact:true}).locator("..");
   const kitchen=staff.locator(".qm-kitchen-grid"),card=num=>kitchen.getByRole("region",{name:"訂單 "+num,exact:true});
   const slot=guest.locator("#pickup-slot");
   const submit=async(time,number)=>{
    const nav=guest.locator('[data-nav="customer"][data-tab="order"]').filter({visible:true}).first();
    if(await nav.count())await nav.click();
    await guest.locator('[data-act="pickup-method"][data-value="scheduled"]').click();
    await guest.locator("#pickup-day").fill("2026-12-19");await slot.selectOption(time);
    await guest.getByRole("button",{name:"增加 招牌蛋餅",exact:true}).click();
    await guest.locator('[data-act="pickup-review"]').click();
    await guest.locator('[data-act="pickup-submit"]').click();
    await detail.getByText("訂單編號 "+number,{exact:true}).waitFor();
    await detail.getByText("2026-12-19 "+time,{exact:true}).waitFor();
   };
   const shot=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   await submit("14:00","B003");await submit("09:00","B004");
   assert.equal(await panel.getByText("B004",{exact:true}).count(),0,"not before the 15-second handoff");
   await page.clock.runFor(16000);
   await panel.locator(':scope > .inset').getByText("B004",{exact:true}).waitFor();
   const order=baseline?["B001","B002","B003","B004"]:["B004","B001","B002","B003"];
   assert.deepEqual(await panel.locator(':scope > .inset .listline strong:first-child').allTextContents(),order);
   await staff.getByRole("button",{name:"廚房大字模式",exact:true}).click();
   await card("B004").waitFor();
   assert.deepEqual(await kitchen.locator(".qm-kitchen-number").allTextContents(),order);
   await shot(kitchen,"kitchen-order");
   await card("B004").getByRole("button",{name:"接單",exact:true}).click();
   await detail.getByText("已接單・待製作",{exact:true}).first().waitFor();
   assert.equal(await card("B004").getByRole("button",{name:"開始製作",exact:true}).count(),0);
   await page.clock.runFor(Date.parse("2026-12-19T00:50:00Z")-await page.evaluate(()=>Date.now())+200);
   await card("B004").getByRole("button",{name:"開始製作",exact:true}).click();
   await card("B004").getByRole("button",{name:"完成待取",exact:true}).click();
   await detail.getByText("餐點已完成待取",{exact:true}).waitFor();
   await tv.locator("#ready").getByText("B004",{exact:true}).waitFor();
   assert.deepEqual(await tv.locator("#ready").getByText(/^B00[24]$/).allTextContents(),baseline?["B002","B004"]:["B004","B002"]);
   await shot(tv.locator("#ready"),"public-board");
   await card("B004").getByRole("button",{name:"已取餐",exact:true}).click();
   await detail.getByText("已完成取餐",{exact:true}).waitFor();await shot(detail,"customer-picked-up");
   await card("B004").waitFor({state:"detached"});
   await card("B003").getByText("待接單",{exact:true}).waitFor();
   await staff.getByRole("button",{name:"返回一般訂單",exact:true}).click();
   const b003=panel.locator(':scope > .inset').filter({has:staff.getByText("B003",{exact:true})});
   await b003.getByRole("button",{name:"取消訂單",exact:true}).click();
   await staff.locator('.pickup-history-panel .inset').filter({has:staff.getByText("B003",{exact:true})}).getByText("店家已取消訂單",{exact:true}).waitFor();
   await detail.getByText("已完成取餐",{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,baseline,order,pickedUp:"B004",cancelled:"B003",previousReady:"B002"}));
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Breakfast preparation sequence");
