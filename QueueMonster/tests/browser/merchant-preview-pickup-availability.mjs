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
   const dialogs=[];page.on("dialog",async d=>{if(isPreviewPickupConfirmation(d)){await d.accept();return}dialogs.push(d.message());await d.dismiss()});
   await page.clock.install({time:new Date("2026-12-18T12:12:00Z")}); // 20:12 Taipei.
   await page.goto(origin+"/queue-preview.html?embed=1&scene=breakfast",{waitUntil:"domcontentloaded"});
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root");
   const slot=guest.locator("#pickup-slot"),day=guest.locator("#pickup-day"),note=guest.locator("#pickup-note");
   const review=guest.locator('[data-act="pickup-review"]'),submit=guest.locator('[data-act="pickup-submit"]');
   const submitted=guest.locator('[data-customer-detail="order"]');
   const draftNote="留在草稿的試用備註";
   await guest.locator('[data-act="pickup-method"][data-value="scheduled"]').click();
   await slot.selectOption("09:00");
   await guest.getByRole("button",{name:"增加 招牌蛋餅",exact:true}).click();
   await note.fill(draftNote);
   await day.fill("2026-12-18");
   const invalidOptions=await slot.locator('option[value]:not([value=""])').count();
   const staleTime=await slot.inputValue();
   const disabled=await review.isDisabled();
   const noSlot=await guest.getByText(/本日沒有可預約時段/).isVisible();
   const capture=async (target,name)=>{if(process.env.EVIDENCE_PREFIX)await target.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"});};
   await capture(slot.locator("xpath=../.."),"spent-day");
   await day.fill("2026-12-19");
   const resetOnDayChange=await slot.inputValue()==="";
   await slot.selectOption("09:00");
   await review.click();
   await guest.getByText("預計取餐：2026-12-19 09:00",{exact:true}).waitFor();
   const fastForward=async iso=>{
    const delta=Date.parse(iso)-await page.evaluate(()=>Date.now());
    assert.ok(delta>0,"test should start before the business threshold");
    await page.clock.fastForward(delta+100);
   };
   await fastForward("2026-12-19T01:00:00Z"); // Simulate leaving the review open until 09:00.
   await submit.click();
   const expiryNotice=await guest.getByText(/所選時段已停止接單/).isVisible();
   const expiryCleared=await slot.inputValue()==="";
   const noteKept=await note.inputValue()===draftNote;
   assert.equal(await staff.getByText("B003",{exact:true}).count(),0);
   await capture(guest.locator('[data-pickup-review-controls]'),"cutoff");
   await slot.selectOption("10:00");
   await review.click();
   await guest.getByText("預計取餐：2026-12-19 10:00",{exact:true}).waitFor();
   await submit.click();
   await submitted.getByText("訂單編號 B003",{exact:true}).waitFor();
   await page.clock.runFor(16000);
   await staff.getByRole("button",{name:"重新整理訂單",exact:true}).click();
   const merchant=staff.locator(".inset").filter({has:staff.getByText("B003",{exact:true})}).first();
   await merchant.getByText(/約定取餐 2026-12-19 10:00/).waitFor();
   await merchant.getByText("備註："+draftNote+" ・ NT$ 40",{exact:true}).waitFor();
   await merchant.getByRole("button",{name:"接單",exact:true}).click();
   await submitted.getByText("已接單・待製作",{exact:true}).first().waitFor();
   await fastForward("2026-12-19T01:50:00Z");
   await merchant.getByRole("button",{name:"已完成待取",exact:true}).click();
   await merchant.getByRole("button",{name:"確認已取餐",exact:true}).click();
   await submitted.getByText("已完成取餐",{exact:true}).waitFor();
   await submitted.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   await guest.getByRole("button",{name:/B003/}).click();
   await submitted.getByText("訂單編號 B003",{exact:true}).waitFor();
   await submitted.getByText("2026-12-19 10:00",{exact:true}).waitFor();
   await submitted.getByText(draftNote,{exact:true}).waitFor();
   await capture(submitted,"history");
   assert.deepEqual(errors,[]);
   const ok=invalidOptions===0&&staleTime===""&&disabled&&noSlot&&resetOnDayChange&&expiryNotice&&expiryCleared&&noteKept&&dialogs.length===0;
   console.log(JSON.stringify({width,ok,invalidOptions,staleTime,disabled,noSlot,resetOnDayChange,expiryNotice,expiryCleared,noteKept,dialogs}));
   if(!ok)process.exitCode=1;
  }finally{await context.close()}
 }
}finally{await browser.close()}
