import assert from "node:assert/strict";
import {acceptPreviewPickupConfirmations} from "./accept-preview-pickup-confirmations.mjs";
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
   const page=await context.newPage();acceptPreviewPickupConfirmations(page);page.setDefaultTimeout(7000);
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   await page.clock.install({time:new Date("2026-12-18T00:49:00Z")});
   await page.goto(origin+"/queue-preview.html?embed=1&scene=breakfast",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),board=page.frameLocator("#board-preview");
   const submitted=guest.locator('[data-customer-detail="order"]');
   await guest.locator('[data-act="pickup-method"][data-value="scheduled"]').click();
   await guest.locator("#pickup-day").fill("2026-12-18");
   await guest.locator("#pickup-slot").selectOption("09:00");
   await guest.getByRole("button",{name:"增加 招牌蛋餅",exact:true}).click();
   await guest.locator('[data-act="pickup-review"]').click();
   await guest.locator('[data-act="pickup-submit"]').click();
   await submitted.getByText("訂單編號 B003",{exact:true}).waitFor();
   await submitted.getByText("2026-12-18 09:00",{exact:true}).waitFor();
   const order=staff.locator('.inset').filter({has:staff.getByText("B003",{exact:true})}).filter({visible:true}).first();
   assert.equal(await order.count(),0,"grace window is unaffected");
   await page.clock.runFor(16000);
   // Re-read once after the 15-second boundary. Keep the prep opening test below automatic.
   await staff.getByRole("button",{name:"重新整理訂單",exact:true}).click();
   await order.getByRole("button",{name:"接單",exact:true}).waitFor();
   const earlyReady=await order.getByRole("button",{name:"已完成待取",exact:true}).isEnabled();
   await order.getByRole("button",{name:"接單",exact:true}).click();
   await submitted.getByText("已接單・待製作",{exact:true}).first().waitFor();
   const prepText=await order.getByText(/建議開始製作：/).innerText();
   await order.locator("summary").click();
   const earlyPrep=await order.getByRole("button",{name:"開始製作",exact:true}).isEnabled();
   const earlyBoard=await board.locator("#preparing").getByText("B003",{exact:true}).count();
   const capture=async name=>{if(process.env.EVIDENCE_PREFIX)await (name.includes("guest")?submitted:name.includes("board")?board.locator("main"):name.includes("kitchen")?staff.getByRole("region",{name:"訂單 B003"}):order).screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"});};
   await capture("before-window-staff");
   await staff.getByRole("button",{name:"廚房大字模式",exact:true}).click();
   const kitchen=staff.getByRole("region",{name:"訂單 B003"});
   await kitchen.waitFor();
   const earlyKitchen=await kitchen.getByRole("button",{name:"完成待取",exact:true}).isEnabled();
   await capture("before-window-kitchen");
   // Wait for the clock boundary, not a user-triggered reload or status change.
   const toBoundary=Date.parse("2026-12-18T00:50:00Z")-await page.evaluate(()=>Date.now());
   assert.ok(toBoundary>0,"scenario must inspect pre-window controls first");
   await page.clock.runFor(toBoundary+120);
   await kitchen.getByRole("button",{name:"開始製作",exact:true}).waitFor();
   await kitchen.getByRole("button",{name:"開始製作",exact:true}).click();
   await submitted.getByText("製作中",{exact:true}).first().waitFor();
   await kitchen.getByRole("button",{name:"完成待取",exact:true}).click();
   await submitted.getByText("餐點已完成待取",{exact:true}).waitFor();
   await board.locator("#ready").getByText("B003",{exact:true}).waitFor();
   await capture("ready-board");
   await kitchen.getByRole("button",{name:"已取餐",exact:true}).click();
   await submitted.getByText("已完成取餐",{exact:true}).waitFor();
   await submitted.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/B003/}).click();
   await submitted.getByText("訂單編號 B003",{exact:true}).waitFor();
   await submitted.getByText("已完成取餐",{exact:true}).waitFor();
   await capture("done-guest");
   assert.deepEqual(errors,[],"no unhandled page errors");
   console.log(JSON.stringify({width,prepText,earlyReady,earlyPrep,earlyBoard,earlyKitchen}));
   if(!prepText.includes("08:50")||!prepText.includes("尚未到")||earlyReady||earlyPrep||earlyBoard||earlyKitchen)
    process.exitCode=1;
  }finally{await context.close()}
 }
}finally{await browser.close()}
