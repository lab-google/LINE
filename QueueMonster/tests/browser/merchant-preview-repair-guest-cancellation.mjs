import assert from "node:assert/strict";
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
   const page=await context.newPage();page.setDefaultTimeout(45000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-20T01:00:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=repair'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator("#staff-root"),guest=page.frameLocator("#customer-root"),tv=page.frameLocator("#board-preview");
   const progress=guest.locator(".queue-board"), own=progress.locator(".queue-board-stat").first();
   const nav=tab=>guest.locator('[data-nav="customer"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const old=process.env.QM_BASELINE==="1",fromCard=process.env.QM_FROM_QUEUE_CARD==="1";
   const card=code=>staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+code+"　")})});
   const status=(code,state)=>card(code).locator('input[value="'+state+'"]');
   const reveal=async r=>{await r.waitFor({state:"attached"});if(!await r.isVisible())await r.locator("xpath=ancestor::details[1]/summary").click();};
   const set=async(code,state)=>{await reveal(card(code));await status(code,state).locator("..").click();await status(code,state).and(staff.locator(":checked")).waitFor({state:"attached"})};
   const shot=async(el,label)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+label+"-"+width+".png"})};
   const reopen=async code=>{
    await nav("mine").click();
    await guest.getByRole("button",{name:new RegExp("我的號碼 "+code)}).click();
    await own.getByText(code,{exact:true}).waitFor();
   };
   const ownStatus=value=>own.getByText(value,{exact:true}).waitFor();
   const current=tv.locator("#current"),next=staff.locator('[data-act="call"]').first(),upcoming=tv.locator("#upcoming");
   const cancelButton=async()=>{
    if(fromCard){await nav("queue").click();return guest.getByRole("button",{name:"取消取號",exact:true});}
    return progress.getByRole("button",{name:"取消排隊",exact:true});
   };
   let accept=false;
   const prompts=[];
   page.on("dialog",async d=>{prompts.push(d.message());if(accept)await d.accept();else await d.dismiss()});
   await own.getByText("R014",{exact:true}).waitFor();await ownStatus("等候中");
   await current.getByText("R012",{exact:true}).waitFor({state:"attached"});
   await (await cancelButton()).click();
   if(old){
    assert.deepEqual(prompts,[]);
    if(fromCard)await reopen("R014");
    await ownStatus("已取消");await progress.getByText("這張號碼已取消，不再參與候位。",{exact:true}).waitFor();
    await status("R014","CANCELLED").and(staff.locator(":checked")).waitFor({state:"attached"});
    assert.equal(await upcoming.getByText("R014",{exact:true}).count(),0);
   }else{
    assert.equal(prompts.length,1);assert.match(prompts[0],/R014.*批次 1/);assert.match(prompts[0],/取消後.*重新取號/);
    if(fromCard)await reopen("R014");
    await ownStatus("等候中");
    await status("R014","WAITING").and(staff.locator(":checked")).waitFor({state:"attached"});
    await upcoming.getByText("R014",{exact:true}).waitFor({state:"attached"});
   }
   await shot(progress,"first-click-result");
   await upcoming.getByText("R013",{exact:true}).waitFor({state:"attached"});
   if(!old){
    accept=true;await (await cancelButton()).click();
    assert.equal(prompts.length,2);assert.equal(prompts[0],prompts[1]);
    if(fromCard)await reopen("R014");
    await ownStatus("已取消");
    await reveal(card("R014"));
    const note=card("R014").getByText("顧客自行取消（試用）",{exact:true});
    await note.waitFor();await shot(note,"clerk-cancel-source");
   }
   await nav("queue").click();await guest.locator('[data-act="take"]').click();
   await own.getByText("R015",{exact:true}).waitFor();await ownStatus("等候中");
   await set("R012","COMPLETED");await next.click();await current.getByText("R013",{exact:true}).waitFor({state:"attached"});
   await set("R013","COMPLETED");await next.click();await current.getByText("R015",{exact:true}).waitFor({state:"attached"});
   await ownStatus("已叫號");
   assert.equal(await progress.getByRole("button",{name:"取消排隊",exact:true}).count(),0,"a called guest still cannot change the queue from progress");
   await set("R015","COMPLETED");
   await progress.getByText("您的服務已完成。",{exact:true}).waitFor();
   await reopen("R014");await ownStatus("已取消");
   await reopen("R015");await progress.getByText("您的服務已完成。",{exact:true}).waitFor();
   await shot(progress,"new-number-completed");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,old,fromCard,firstTapLostQueue:old,dialogs:prompts.length,intentionalCancellation:"R014",clerkShowsGuestCancellation:!old,otherGuestNotAffected:"R013",replacementCompleted:"R015"}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Confirm leaving the correct trial queue");
