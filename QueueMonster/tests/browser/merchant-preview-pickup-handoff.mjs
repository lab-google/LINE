import assert from "node:assert/strict";
import path from "node:path";
import {readFile} from "node:fs/promises";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

// Run against the actual static release build; block all remote services.
const dist=process.argv[2];
if(!dist)throw Error("Pass the output directory of build-line-saas.mjs.");
const origin="https://preview-fixture.invalid", root=path.resolve(dist);
const browser=await chromium.launch({...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
try{
 for(const [width,height] of [[390,844],[1366,768]]){
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:"block"});
  try{
   await context.route("**/*",async route=>{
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
   const page=await context.newPage();page.setDefaultTimeout(7000);
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   page.on("dialog",dialog=>dialog.accept());
   // Observe the fixture frame payload as well as the visible merchant projection.
   await page.addInitScript(()=>{
    if(new URLSearchParams(location.search).get("pane")!=="staff")return;
    window.addEventListener("message",event=>{
     if(event.origin===location.origin&&event.source===parent&&event.data?.type==="qm-preview-state")
      window.__trialMerchantPickupNumbers=[...(event.data.state.orders||[]),...(event.data.state.staffOrders||[])].map(o=>o.number);
    });
   });
   await page.clock.install({time:new Date("2026-12-18T01:05:00Z")});
   await page.goto(origin+"/queue-preview.html?embed=1&scene=breakfast",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),board=page.frameLocator("#board-preview");
   const detail=guest.locator('[data-customer-detail="order"]');
   const staffHistory=staff.locator(".pickup-history-panel");
   const staffTab=staff.getByRole("heading",{name:"取餐訂單管理",exact:true});
   const card=number=>staff.locator(".inset").filter({has:staff.getByText(number,{exact:true})}).filter({visible:true}).first();
   const historyOrder=number=>staffHistory.locator(".inset").filter({has:staff.getByText(number,{exact:true})});
   const action=(number,name)=>card(number).getByRole("button",{name,exact:true}).click();
   const capture=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   const submit=async(item,number)=>{
    await guest.getByRole("button",{name:"線上點餐",exact:true}).click();
    await guest.getByRole("button",{name:"增加 "+item,exact:true}).click();
    await guest.locator('[data-act="pickup-review"]').click();
    await guest.locator('[data-act="pickup-submit"]').click();
    await detail.getByText("訂單編號 "+number,{exact:true}).waitFor();
   };
   const readGuestHistory=async number=>{
    await guest.getByRole("button",{name:"我的紀錄",exact:true}).click();
    await guest.getByRole("button",{name:new RegExp(number)}).click();
    await detail.getByText("訂單編號 "+number,{exact:true}).waitFor();
   };
   const staffReceived=()=>staff.locator("body").evaluate(()=>window.__trialMerchantPickupNumbers);
   await staffTab.waitFor();
   await submit("招牌蛋餅","B003");
   await detail.locator("[data-pickup-grace-until]").waitFor();
   assert.equal(await card("B003").count(),0);
   await detail.getByRole("button",{name:"取消訂單",exact:true}).click();
   await detail.getByRole("heading",{name:"訂單已取消",exact:true}).waitFor();
   const visibleImmediately=await historyOrder("B003").count();
   const sentToStaff=(await staffReceived()).includes("B003");
   const initialHistory=await staffHistory.locator(":scope > summary").innerText();
   await capture(staffHistory,"merchant-after-cancel");
   await capture(detail,"cancelled-receipt");
   await page.clock.runFor(16_000);
   await staff.getByRole("button",{name:"重新整理訂單",exact:true}).click();
   const visibleAfterHandoff=await historyOrder("B003").count();
   if(visibleImmediately||visibleAfterHandoff||sentToStaff){
    await historyOrder("B003").getByRole("button",{name:"已完成待取",exact:true}).click();
    await board.getByText("B003",{exact:true}).waitFor();
    await detail.getByText("餐點已完成，請前往店家取餐。",{exact:true}).waitFor();
    await capture(detail,"incorrect-ready-receipt");
    console.log(JSON.stringify({width,ok:false,visibleImmediately,visibleAfterHandoff,sentToStaff,initialHistory,revived:true}));
    process.exitCode=1;continue;
   }
   assert.match(initialHistory,/歷史訂單（2 筆/);
   assert.equal((await staffReceived()).includes("B003"),false);
   assert.equal(await board.getByText("B003",{exact:true}).count(),0);
   await readGuestHistory("B003");
   await detail.getByText("這張訂單已取消，不需要前往取餐。",{exact:true}).waitFor();
   await submit("奶茶","B004");
   assert.equal(await card("B004").count(),0);
   await page.clock.runFor(16_000);
   await card("B004").waitFor();
   assert.equal(await detail.getByRole("button",{name:"取消訂單",exact:true}).count(),0);
   assert.equal((await staffReceived()).filter(n=>n==="B004").length,1);
   await action("B004","取消訂單");
   await historyOrder("B004").getByText("店家已取消訂單",{exact:true}).waitFor();
   await capture(historyOrder("B004"),"delivered-staff-cancellation");
   await action("B004","接單");
   await action("B004","已完成待取");
   await board.getByText("B004",{exact:true}).waitFor();
   await action("B004","確認已取餐");
   await readGuestHistory("B004");
   await detail.getByText("已完成取餐",{exact:true}).waitFor();
   await capture(detail,"completed-receipt");
   await readGuestHistory("B003");
   await detail.getByRole("heading",{name:"訂單已取消",exact:true}).waitFor();
   assert.equal(await historyOrder("B003").count(),0);
   assert.equal((await staffReceived()).includes("B003"),false);
   assert.equal(await board.getByText("B003",{exact:true}).count(),0);
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,ok:true,visibleImmediately,visibleAfterHandoff,sentToStaff,initialHistory,normalHandoffAndMerchantRecovery:true}));
  }finally{await context.close()}
 }
}finally{await browser.close()}
