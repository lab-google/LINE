import assert from "node:assert/strict";
import {isPreviewPickupConfirmation} from "./accept-preview-pickup-confirmations.mjs";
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
   const prompts=[];let confirmReplace=false;
   page.on("dialog",async dialog=>{
    if(isPreviewPickupConfirmation(dialog)){await dialog.accept();return}
    prompts.push({type:dialog.type(),message:dialog.message()});
    if(confirmReplace)await dialog.accept();else await dialog.dismiss();
   });
   await page.clock.install({time:new Date("2026-12-18T01:05:00Z")});
   await page.goto(origin+"/queue-preview.html?embed=1&scene=breakfast",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const submitted=guest.locator('[data-customer-detail="order"]');
   const card=(scope,number)=>scope.locator('.inset').filter({has:scope.getByText(number,{exact:true})}).filter({visible:true}).first();
   const action=(number,label)=>card(staff,number).getByRole("button",{name:label,exact:true}).click();
   const fulfill=async number=>{
    await action(number,"接單");
    await action(number,"已完成待取");
    await action(number,"確認已取餐");
   };
   await fulfill("B001");
   const repeat=card(guest,"B001").getByRole("button",{name:"再點一次",exact:true});
   const note=guest.locator("#pickup-note");
   await guest.getByRole("button",{name:"增加 奶茶",exact:true}).click();
   await note.fill("目前奶茶草稿的備註");
   await repeat.click();
   const declineKeptOne=await guest.getByText("共 1 份",{exact:true}).isVisible();
   const declineKeptNote=await note.inputValue()==="目前奶茶草稿的備註";
   confirmReplace=true;
   await repeat.click();
   const noteCleared=await note.inputValue()==="";
   await repeat.click();
   const status=await guest.getByText(/已帶入 B001 的餐點/).isVisible();
   assert.equal(await staff.getByText("B003",{exact:true}).count(),0,"reorder must not submit to staff");
   await guest.locator('[data-act="pickup-review"]').click();
   const confirmBox=guest.locator('[data-pickup-review-controls]');
   const summary=await confirmBox.getByText(/^餐點：/).innerText();
   if(process.env.EVIDENCE_PREFIX)await confirmBox.screenshot({path:process.env.EVIDENCE_PREFIX+"review-"+width+".png"});
   await guest.locator('[data-act="pickup-submit"]').click();
   await submitted.getByText("訂單編號 B003",{exact:true}).waitFor();
   await page.clock.runFor(16000);
   const newOrder=card(staff,"B003");
   await newOrder.waitFor();
   const merchant=await newOrder.innerText();
   if(process.env.EVIDENCE_PREFIX)await newOrder.screenshot({path:process.env.EVIDENCE_PREFIX+"merchant-"+width+".png"});
   await fulfill("B003");
   await submitted.getByText("已完成取餐",{exact:true}).waitFor();
   await submitted.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/B003/}).click();
   await submitted.getByText("訂單編號 B003",{exact:true}).waitFor();
   await submitted.getByText("已完成取餐",{exact:true}).waitFor();
   const receipt=await submitted.innerText();
   if(process.env.EVIDENCE_PREFIX)await submitted.screenshot({path:process.env.EVIDENCE_PREFIX+"receipt-"+width+".png"});
   assert.deepEqual(errors,[]);
   const ok=prompts.length===2&&prompts.every(e=>e.type==="confirm"&&e.message.includes("不會送出訂單"))&&
    declineKeptOne&&declineKeptNote&&noteCleared&&status&&summary==="餐點：招牌蛋餅 × 1"&&
    [merchant,receipt].every(s=>s.includes("招牌蛋餅 × 1")&&s.includes("NT$ 40")&&!s.includes("奶茶"));
   console.log(JSON.stringify({width,ok,prompts:prompts.length,declineKeptOne,declineKeptNote,noteCleared,status,summary}));
   if(!ok)process.exitCode=1;
  }finally{await context.close()}
 }
}finally{await browser.close()}
