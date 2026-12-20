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
 for(const [width,height] of [[390,844],[1366,768]].filter(([w])=>!process.env.QM_WIDTH||Number(process.env.QM_WIDTH)===w)){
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
   await page.clock.install({time:new Date("2026-12-20T00:50:00Z")});
   await page.clock.pauseAt(new Date("2026-12-20T00:50:01Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=breakfast'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),tv=page.frameLocator("#board-preview");
   const detail=guest.locator('[data-customer-detail="order"]');
   const panel=staff.getByRole("heading",{name:"取餐訂單管理",exact:true}).locator("..");
   const kitchen=staff.locator(".qm-kitchen-grid"),card=num=>kitchen.getByRole("region",{name:"訂單 "+num,exact:true});
   const history=guest.getByRole("button",{name:"返回歷史紀錄",exact:true});
   const myOrder=code=>guest.getByRole("button",{name:new RegExp("訂單 "+code)});
   const old=process.env.QM_BASELINE==="1", moment="2026-12-20 09:00";
   const shot=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"});};
   const submit=async(method,num)=>{
    const nav=guest.locator('[data-nav="customer"][data-tab="order"]').filter({visible:true}).first();
    if(await nav.count())await nav.click();
    await guest.locator('[data-act="pickup-method"][data-value="'+method+'"]').click();
    if(method==="scheduled"){
     await guest.locator("#pickup-day").fill("2026-12-20");
     await guest.locator("#pickup-slot").selectOption("09:00");
    }
    await guest.getByRole("button",{name:"增加 招牌蛋餅",exact:true}).click();
    await guest.locator('[data-act="pickup-review"]').click();
    await guest.locator('[data-act="pickup-submit"]').click();
    await detail.getByText("訂單編號 "+num,{exact:true}).waitFor();
    await detail.getByText(moment,{exact:true}).waitFor();
    await detail.getByText(method==="scheduled"?"指定時間":"立即取餐",{exact:true}).waitFor();
   };
   const reopen=async(code)=>{
    await history.click();await myOrder(code).click();
    await detail.getByText("訂單編號 "+code,{exact:true}).waitFor();
   };
   await submit("scheduled","B003");await submit("immediate","B004");
   assert.equal(await panel.getByText("B003",{exact:true}).count(),0);
   assert.equal(await panel.getByText("B004",{exact:true}).count(),0);
   await page.clock.runFor(16000);
   await panel.locator(":scope > .inset").getByText("B004",{exact:true}).waitFor();
   await staff.getByRole("button",{name:"廚房大字模式",exact:true}).click();
   await card("B003").waitFor();await card("B004").waitFor();
   for(const n of ["B003","B004"])await card(n).getByText(new RegExp(moment)).waitFor();
   const beforeTypes=await Promise.all(["B003","B004"].map(n=>card(n).locator(".qm-kitchen-time").innerText()));
   assert.deepEqual(beforeTypes,old?["取餐 "+moment,"取餐 "+moment]:["指定時間取餐 "+moment,"立即取餐 "+moment]);
   await shot(card("B003").locator(".qm-kitchen-time").locator(".."),"staff-scheduled-at-nine");
   await shot(card("B004").locator(".qm-kitchen-time").locator(".."),"staff-immediate-at-nine");
   await reopen("B003");
   for(const code of ["B003","B004"]){
    await card(code).getByRole("button",{name:"接單",exact:true}).click();
    await card(code).getByRole("button",{name:"開始製作",exact:true}).click();
    await card(code).getByRole("button",{name:"完成待取",exact:true}).click();
    await tv.locator("#ready").getByText(code,{exact:true}).waitFor();
   }
   const ready=detail.getByText(old?"餐點已完成，請前往店家取餐。":"餐點已完成，請依原訂取餐時間到店。",{exact:true});
   await ready.waitFor();await shot(detail,"guest-scheduled-ready");
   // Immediate remains actionable; the same scheduled order is still distinct
   // after the buyer navigates back and reopens it from their own history.
   await reopen("B004");
   await detail.getByText("餐點已完成，請前往店家取餐。",{exact:true}).waitFor();
   await shot(detail,"guest-immediate-ready");
   await reopen("B003");await ready.waitFor();
   const orderNav=guest.locator('[data-nav="customer"][data-tab="order"]').filter({visible:true}).first();
   const historyNav=guest.locator('[data-nav="customer"][data-tab="mine"]').filter({visible:true}).first();
   const listRow=code=>guest.locator("[data-pickup-grace-record]").filter({has:guest.getByText(code,{exact:true})});
   await orderNav.click();
   await listRow("B003").getByText(old?"餐點已完成，可以到店取餐！":"餐點已完成，請依原訂取餐時間到店。",{exact:true}).waitFor();
   await listRow("B004").getByText(old?"餐點已完成，可以到店取餐！":"餐點已完成，請前往店家取餐。",{exact:true}).waitFor();
   await shot(listRow("B003"),"guest-scheduled-list");
   await historyNav.click();await myOrder("B003").click();await ready.waitFor();
   assert.equal(await tv.locator("#ready").getByText(/指定時間取餐|立即取餐|招牌蛋餅/).count(),0);
   await card("B003").getByRole("button",{name:"已取餐",exact:true}).click();
   await detail.getByText("已完成取餐",{exact:true}).waitFor();
   assert.equal(await card("B003").count(),0);
   await reopen("B004");
   await card("B004").getByRole("button",{name:"已取餐",exact:true}).click();
   await detail.getByText("已完成取餐",{exact:true}).waitFor();
   await reopen("B003");await detail.getByText("已完成取餐",{exact:true}).waitFor();
   await shot(detail,"guest-scheduled-completed");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,old,kitchenLabels:beforeTypes,scheduledReady:old?"無差別請前往":"依原訂取餐時間",immediateReady:"請前往店家取餐",completed:["B003","B004"],listVerified:true,boardProductsOrModes:0}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Same-minute breakfast pickup commitments");
