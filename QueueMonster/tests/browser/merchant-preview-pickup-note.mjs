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
   await page.clock.install({time:new Date("2026-12-18T01:05:00Z")});
   await page.goto(origin+"/queue-preview.html?embed=1&scene=breakfast",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const note="試用：不要加辣，請分開裝";
   const submitted=guest.locator('[data-customer-detail="order"]');
   await guest.locator('[data-act="pickup-method"][data-value="immediate"]').click();
   await guest.getByRole("button",{name:"增加 招牌蛋餅",exact:true}).click();
   await guest.locator("#pickup-customer-phone").fill("0912345678");
   await guest.locator("#pickup-note").fill(note);
   await guest.locator('[data-act="pickup-review"]').click();
   await guest.getByText("備註："+note,{exact:true}).waitFor();
   await guest.locator('[data-act="pickup-submit"]').click();
   await submitted.getByText("訂單編號 B003",{exact:true}).waitFor();
   const merchantOrder=staff.locator('.inset').filter({has:staff.getByText("B003",{exact:true})}).filter({visible:true}).first();
   assert.equal(await merchantOrder.count(),0,"store cannot read during customer cancel period");
   await page.clock.runFor(16000);
   await merchantOrder.getByText("備註："+note+" ・ NT$ 40",{exact:true}).waitFor();
   await merchantOrder.getByRole("button",{name:"接單",exact:true}).click();
   await submitted.getByText("已接單・待製作",{exact:true}).first().waitFor();
   await merchantOrder.getByRole("button",{name:"已完成待取",exact:true}).click();
   await submitted.getByText("餐點已完成待取",{exact:true}).waitFor();
   await merchantOrder.getByRole("button",{name:"確認已取餐",exact:true}).click();
   await submitted.getByText("已完成取餐",{exact:true}).waitFor();
   await submitted.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/B003/}).click();
   await submitted.getByText("訂單編號 B003",{exact:true}).waitFor();
   await submitted.getByText("招牌蛋餅 × 1",{exact:true}).waitFor();
   if(process.env.EVIDENCE_PREFIX)await submitted.screenshot({path:process.env.EVIDENCE_PREFIX+width+".png"});
   assert.ok(await submitted.getByText(note,{exact:true}).isVisible(),"customer must be able to read the saved order note from history, not only the draft");
   console.log(width+"px PASS: cart note → confirmation → customer grace → merchant note and pickup → same order’s customer history");
  }finally{await context.close()}
 }
}finally{await browser.close()}
