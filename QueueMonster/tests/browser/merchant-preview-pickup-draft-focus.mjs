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
   const page=await context.newPage();acceptPreviewPickupConfirmations(page);page.setDefaultTimeout(30000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.install({time:new Date("2026-12-19T01:00:00Z")});
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=breakfast'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');




   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const receipt=guest.locator('[data-customer-detail="order"]'),board=page.frameLocator("#board-preview");
   const review=guest.locator('[data-pickup-review-controls]'),note=guest.locator("#pickup-note");
   const landline=process.env.QM_DRAFT_PHONE==="landline",phoneId=landline?"pickup-customer-local":"pickup-customer-phone";
   const phone=guest.locator("#"+phoneId);
   const orderPage=guest.getByRole("button",{name:"線上點餐",exact:true});
   const openHistory=number=>guest.locator('[data-act="open-cross-order"]').filter({hasText:new RegExp(number)}).click();
   const row=number=>staff.locator(".inset").filter({has:staff.getByText(number,{exact:true})}).filter({visible:true}).first();
   const item=label=>guest.getByRole("button",{name:"增加 "+label,exact:true});
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const action=(number,label)=>row(number).getByRole("button",{name:label,exact:true}).click();
   const confirm=()=>guest.locator('[data-act="pickup-review"]').click();
   const opened=number=>receipt.getByText("訂單編號 "+number,{exact:true}).waitFor();
   const submit=async number=>{await guest.locator('[data-act="pickup-submit"]').click();await opened(number)};
   const fulfill=async number=>{
    await action(number,"接單");await action(number,"已完成待取");
    await board.locator("#ready").getByText(number,{exact:true}).waitFor();
    await action(number,"確認已取餐");
    await board.locator("#ready").getByText(number,{exact:true}).waitFor({state:"detached"});
   };
   const back=()=>receipt.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   const focus=el=>el.evaluate(input=>({id:document.activeElement?.id||"",start:input.selectionStart,end:input.selectionEnd,direction:input.selectionDirection}));
   const select=async(el,start,end)=>{await el.focus();await page.keyboard.press("Home");for(let i=0;i<end;i++)await page.keyboard.press("ArrowRight");for(let i=end;i>start;i--)await page.keyboard.press("Shift+ArrowLeft");};
   await item("招牌蛋餅").click();await note.fill("蛋餅不要加醬");await confirm();await submit("B003");
   assert.equal(await row("B003").count(),0);
   await orderPage.click();await item("奶茶").click();
   await note.fill("Tea hot please");
   await select(note,4,7);
   await note.evaluate(input=>{
    window.savedDraftInput=input;
    window.lastCheckedDraftState=false;
    window.addEventListener("message",function onHandoff(event){
     if(event.origin!==location.origin||event.source!==parent||event.data?.type!=="qm-preview-state"||
        !event.data.state?.orders?.some(order=>order.number==="B003"))return;
     window.removeEventListener("message",onHandoff);
     // The actual customer listener was installed before this observer.
     queueMicrotask(()=>{window.lastCheckedDraftState=true;});
    });
   });
   const noteBefore=await focus(note);
   assert.deepEqual(noteBefore,{id:"pickup-note",start:4,end:7,direction:"backward"});

   // Compensate for wall time but do not touch orders or bypass the real handoff timer.
   await page.clock.runFor(16000);await row("B003").waitFor();
   assert.equal(await row("B004").count(),0);
   await page.waitForFunction(()=>document.querySelector("#customer-root").contentWindow.lastCheckedDraftState);
   const noteAfter=await focus(note);
   const sameNoteInput=await note.evaluate(input=>window.savedDraftInput===input);
   assert.equal(sameNoteInput,!baseline,"Keep the actual input node so IME and mobile keyboard are not intentionally interrupted");
   assert.equal(await note.inputValue(),"Tea hot please");
   if(baseline)assert.equal(noteAfter.id,"");
   else assert.deepEqual(noteAfter,noteBefore);
   await page.keyboard.type("iced");
   const sentNote=baseline?"Tea hot please":"Tea iced please";
   assert.equal(await note.inputValue(),sentNote);
   await shot(note.locator(".."),"second-note-after-first-handoff-and-typing");

   // A clerk update to that same first order must also preserve the second draft's phone cursor.
   if(landline){await guest.locator("#pickup-phone-type").selectOption("landline");await phone.fill("23456789");}
   await select(phone,2,4);
   const phoneBefore=await focus(phone);
   assert.deepEqual(phoneBefore,{id:phoneId,start:2,end:4,direction:"backward"});
   // The merchant is another person; invoke its real control without stealing focus in this shared test tab.
   await row("B003").getByRole("button",{name:"接單",exact:true}).evaluate(button=>button.click());
   await guest.locator("[data-pickup-grace-record]").filter({has:guest.getByText("B003",{exact:true})}).getByText("店家已接單，無法自行取消。",{exact:true}).waitFor();
   const phoneAfter=await focus(phone);
   assert.equal(phoneAfter.id,baseline?"":phoneId);
   if(!baseline)assert.deepEqual(phoneAfter,phoneBefore);
   await action("B003","已完成待取");await board.locator("#ready").getByText("B003",{exact:true}).waitFor();
   await action("B003","確認已取餐");
   await confirm();await review.getByText("備註："+sentNote,{exact:true}).waitFor();
   await review.getByText("餐點：奶茶 × 1",{exact:true}).waitFor();
   await shot(review.getByText("備註："+sentNote,{exact:true}),"second-reviewed-note");
   await submit("B004");assert.equal(await row("B004").count(),0);
   await page.clock.runFor(16000);await row("B004").waitFor();
   const merchantNote=row("B004").getByText(new RegExp(sentNote));await merchantNote.waitFor();
   assert.match(await row("B004").innerText(),/奶茶 × 1/);
   assert.doesNotMatch(await row("B004").innerText(),/招牌蛋餅/);
   await shot(merchantNote,"second-merchant-note");
   await fulfill("B004");await back();await openHistory("B003");await opened("B003");
   await receipt.getByRole("heading",{name:"已完成取餐",exact:true}).waitFor();
   await receipt.getByText("蛋餅不要加醬",{exact:true}).waitFor();
   await back();await openHistory("B004");await opened("B004");
   await receipt.getByRole("heading",{name:"已完成取餐",exact:true}).waitFor();
   await receipt.getByText(sentNote,{exact:true}).waitFor();
   assert.equal(await receipt.getByText("蛋餅不要加醬",{exact:true}).count(),0);
   await shot(receipt.getByText(sentNote,{exact:true}),"second-completed-receipt-note");
   // Reset is intentional: a new demo run must not retain the old focused field or its draft.
   await orderPage.click();await note.fill("這是尚未送出的下一輪前草稿");await note.focus();
   await note.evaluate(input=>{window.savedDraftInput=input;});
   await page.locator("#reset-preview").evaluate(button=>button.click());
   await page.waitForFunction(()=>document.querySelector("#customer-root").contentDocument.querySelector("#pickup-note")?.value==="");
   assert.equal(await note.inputValue(),"");
   assert.equal(await guest.locator('[data-act="pickup-review"]').isDisabled(),true);
   assert.equal(await note.evaluate(input=>window.savedDraftInput===input),false);
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,build:expected,baseline,noteBefore,noteAfter,phoneBefore,phoneAfter,
    enteredDuringSync:"iced",sameNoteInput,landline,resetDoesNotRetainDraft:true,secondCartMilkTeaOnly:true,secondCustomerAndMerchantNote:sentNote,independentOriginalOrder:true,
    sameTwoOrdersCompleted:true,net:"static GET only"}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Updating an older order does not interrupt the next checkout draft");
