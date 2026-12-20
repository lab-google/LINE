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
   const staff=page.frameLocator("iframe#staff-root"),guest=page.frameLocator("iframe#customer-root"),tv=page.frameLocator("iframe#board-preview");
   const progress=guest.locator(".queue-board"), personal=progress.locator(".queue-board-stat").first();
   const hold=progress.getByRole("button",{name:"保留候位",exact:true}),resume=progress.getByRole("button",{name:"恢復候位",exact:true});
   const counterNext=staff.locator('[data-act="call"]').first(),current=tv.locator("#current");
   const baseline=process.env.QM_BASELINE==="1";
   const card=number=>staff.locator("article.staff-record").filter({
    has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+number+"　")})
   });
   const status=(number,value)=>card(number).locator('input[value="'+value+'"]');
   const set=async(number,value)=>{
    const r=card(number);await r.waitFor({state:"attached"});
    if(!await r.isVisible())await r.locator("xpath=ancestor::details[1]/summary").click();
    await status(number,value).locator("..").click();
    await status(number,value).and(staff.locator(":checked")).waitFor({state:"attached"});
   };
   const shot=async(el,label)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+label+"-"+width+".png"})};
   const nav=tab=>guest.locator('[data-nav="customer"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const reopen=async(number)=>{
    await nav("mine").click();
    await guest.getByRole("button",{name:new RegExp("我的號碼 "+number)}).click();
    await personal.getByText(number,{exact:true}).waitFor();
   };
   const privateHint=progress.locator("[data-trial-hold-allowance]");
   const waiting=()=>personal.getByText("等候中",{exact:true}).waitFor();
   const held=()=>personal.getByText("保留候位",{exact:true}).waitFor();
   await personal.getByText("R014",{exact:true}).waitFor();
   await hold.click();await held();
   await status("R014","HOLD").and(staff.locator(":checked")).waitFor({state:"attached"});
   await resume.click();await waiting();
   if(!baseline)await privateHint.getByText("本號碼已使用 1／2 次保留。",{exact:true}).waitFor();
   await set("R014","HOLD");await held();
   await resume.click();await waiting();
   assert.equal(await tv.locator("#upcoming").getByText("R014",{exact:true}).count(),1);
   if(baseline){
    assert.equal(await hold.isEnabled(),true);assert.equal(await status("R014","HOLD").isEnabled(),true);
    await hold.click();await held();
    await status("R014","HOLD").and(staff.locator(":checked")).waitFor({state:"attached"});
    await shot(progress,"guest-third-attempt");
    await resume.click();await waiting();
   }else{
    await privateHint.getByText("本號碼已使用 2／2 次保留。已達試用上限，您仍在候位。",{exact:true}).waitFor();
    assert.equal(await hold.isDisabled(),true);
    assert.equal(await status("R014","HOLD").isDisabled(),true);
    const staffNotice=card("R014").locator("[data-trial-hold-allowance]");
    await staffNotice.getByText("已使用 2／2 次保留，不能再保留此號碼。",{exact:true}).waitFor();
    await shot(staffNotice,"clerk-third-blocked");
    await shot(progress,"guest-third-attempt");
   }
   await reopen("R014");await waiting();
   if(!baseline)assert.equal(await hold.isDisabled(),true);
   assert.equal(await tv.getByText(/已使用.*次保留|試用上限/).count(),0);
   await set("R012","COMPLETED");
   await counterNext.click();await current.getByText("R013",{exact:true}).waitFor({state:"attached"});
   await set("R013","COMPLETED");
   await counterNext.click();await current.getByText("R014",{exact:true}).waitFor({state:"attached"});
   await personal.getByText("已叫號",{exact:true}).waitFor();
   await set("R014","COMPLETED");
   await progress.getByText("您的服務已完成。",{exact:true}).waitFor();
   if(!baseline)assert.equal(await status("R014","HOLD").isDisabled(),true,"a terminal-state card cannot bypass the same exhausted quota");
   await nav("queue").click();await guest.locator('[data-act="take"]').click();
   await personal.getByText("R015",{exact:true}).waitFor();
   await hold.click();await held();
   if(!baseline)await privateHint.getByText("本號碼已使用 1／2 次保留。",{exact:true}).waitFor();
   await shot(progress,"new-ticket-hold");
   await resume.click();await waiting();
   await counterNext.click();await current.getByText("R015",{exact:true}).waitFor({state:"attached"});
   await set("R015","COMPLETED");await progress.getByText("您的服務已完成。",{exact:true}).waitFor();
   await reopen("R014");await progress.getByText("您的服務已完成。",{exact:true}).waitFor();
   await shot(progress,"original-completed-and-reopened");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,baseline,firstHold:"customer",secondHold:"merchant",thirdWorked:baseline,thirdStaffEnabled:baseline,servedInOrder:["R013","R014","R015"],newTicketOwnAllowance:true,boardPrivateCounters:0}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"One repair ticket shares the trial hold allowance");
