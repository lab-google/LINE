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
   const page=await context.newPage();page.setDefaultTimeout(30000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date("2026-12-19T01:00:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=repair'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const nav=tab=>guest.locator('[data-nav="customer"][data-tab="'+tab+'"]').filter({visible:true}).first();
   const take=guest.locator('[data-act="take"]'),board=guest.locator(".queue-board"),tv=page.frameLocator("#board-preview");
   const own=board.locator(".queue-board-stat strong").first();
   const card=guest.locator("section.card").filter({has:guest.getByRole("heading",{name:"我的現場號碼",exact:true})});
   const expectedTicket="R015";
   const link=card.getByRole("button",{name:"查看 R015 的候位進度",exact:true});
   const previousActive=staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:/^R014　/})});
   const fresh=staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:/^R015　/})});
   const history=number=>guest.locator('[data-act="open-cross-ticket"]').filter({hasText:number});
   const state=async(el,status)=>{
    await el.waitFor({state:"attached"});
    if(!await el.isVisible())await el.locator("xpath=ancestor::details[1]/summary").click();
    await el.locator("label").filter({has:staff.locator('input[data-status-kind="ticket"][value="'+status+'"]')}).click();
    await el.locator('input[data-status-kind="ticket"][value="'+status+'"]:checked').waitFor({state:"attached"});
   };
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const show=async(status,label)=>{
    await card.locator(".ticket").getByText(expectedTicket,{exact:true}).waitFor();
    await card.getByText(status,{exact:true}).waitFor();
    assert.equal(await card.locator('[data-act="take"]').count(),0);
    if(baseline)assert.equal(await link.count(),0,"current public take-number view lacks an entry back to this ticket");
    else{
     await link.waitFor();
     assert.ok(await link.getAttribute("data-ticket"));
    }
    await shot(card,label);
    if(baseline){await nav("mine").click();await history(expectedTicket).click();}
    else await link.click();
    await own.getByText(expectedTicket,{exact:true}).waitFor();
    await board.getByText(status,{exact:true}).waitFor();
   };
   await own.getByText("R014",{exact:true}).waitFor();
   await state(previousActive,"CALLED");await state(previousActive,"COMPLETED");
   await nav("queue").click();await guest.locator("#customer-queue-party").fill("3");await take.click();
   await own.getByText(expectedTicket,{exact:true}).waitFor();
   await tv.locator("#upcoming").getByText(expectedTicket,{exact:true}).waitFor();
   await nav("home").click();await nav("queue").click();await show("等候中","waiting-card");
   assert.equal(await fresh.count(),1);
   assert.ok(await fresh.locator('input[value="WAITING"]:checked').isVisible());
   assert.equal(await board.getByText("我的候位人數：3 人／組",{exact:true}).count(),1);
   await nav("home").click();await nav("queue").click();
   const call=staff.getByRole("button",{name:"叫下一位",exact:true}).first();
   for(const number of ["R013",expectedTicket]){
    await call.click();
    await tv.locator("#current").getByText(number,{exact:true}).waitFor();
   }
   await show("已叫號","called-card");
   await board.getByText("已叫到您的號碼，請依現場人員指示報到。",{exact:true}).waitFor();
   await shot(board,"personal-status");
   await state(fresh,"COMPLETED");
   await board.getByText("您的服務已完成。",{exact:true}).waitFor();
   await nav("queue").click();await take.waitFor();
   assert.equal(await link.count(),0,"a completed ticket belongs in history, not the current queue card");
   await nav("mine").click();
   for(const n of [expectedTicket,"R014"]){
    const item=history(n);await item.waitFor();assert.equal(await item.count(),1);await item.click();
    await own.getByText(n,{exact:true}).waitFor();
    await board.getByText("您的服務已完成。",{exact:true}).waitFor();
    await board.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
   }
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,directReturn:!baseline,existingTicket:expectedTicket,waitAndCallVerified:true,notRetakenOrCancelled:true,historyBothCompleted:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Repair re-open personal queue progress");
