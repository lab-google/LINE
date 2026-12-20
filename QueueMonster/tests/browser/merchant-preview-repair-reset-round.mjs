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


   const baseline=process.env.QM_BASELINE==="1", evidence=process.env.EVIDENCE_PREFIX;
   const board=guest.locator(".queue-board");
   const tv=page.frameLocator("#board-preview");
   const card=(code)=>staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+code+"　")})});
   const seal=el=>el.getByText(/試用編號批次/);
   const first=()=>board.locator(".queue-board-stat strong").first();
   const shot=async(el,name)=>{if(evidence)await el.screenshot({path:evidence+name+"-"+width+".png"})};
   let accept=false;
   const prompts=[];
   page.on("dialog",async d=>{
    if(d.message().startsWith("確定取消試用候位 ")){await d.accept();return}
    prompts.push(d.message());if(accept)await d.accept();else await d.dismiss()
   });
   const reset=staff.locator('[data-act="reset-serial"]');
   const resetOnce=async yes=>{accept=yes;const prior=prompts.length;await view(reset);await reset.click();assert.equal(prompts.length,prior+1);return prompts.at(-1)};
   const take=async()=>{await guest.locator('[data-nav="customer"][data-tab="queue"]').filter({visible:true}).first().click();await guest.getByRole("button",{name:"立即線上取號",exact:true}).click();await first().getByText("R001",{exact:true}).waitFor()};
   const view=async(el)=>{await el.waitFor({state:"attached"});if(!await el.isVisible())await el.locator("xpath=ancestor::details[1]/summary").click()};
   const radio=(el,value)=>el.locator('input[value="'+value+'"]');
   const set=async(el,value)=>{
    await view(el);const id=await radio(el,value).getAttribute("data-id");
    await el.locator("label").filter({has:staff.locator('input[value="'+value+'"]')}).click();
    await staff.locator('input[data-id="'+id+'"][value="'+value+'"]:checked').waitFor({state:"attached"});
   };
   const stateCard=value=>card("R001").filter({has:staff.locator('input[value="'+value+'"]:checked')});
   const cancel=()=>board.getByRole("button",{name:"取消排隊",exact:true}).click();
   await first().getByText("R014",{exact:true}).waitFor();await cancel();
   await board.getByText("這張號碼已取消，不再參與候位。").waitFor();
   const preview=await resetOnce(false);
   if(!baseline){assert.match(preview,/2 筆未結案/);assert.match(preview,/批次 2/)}
   else assert.equal(preview,"重置試用流水號？既有號碼不變。");
   const settings=reset.locator("xpath=ancestor::details[1]");
   assert.match(await settings.locator(".serial-value").innerText(),baseline?/R14/:/R014/);
   await shot(settings,"reset-settings");
   await resetOnce(true);
   await page.locator("#preview-feedback").getByText(/已重置試用/).waitFor();
   await take();
   if(!baseline)await board.getByText("試用編號批次：2",{exact:true}).waitFor();
   await cancel();
   await board.getByText("這張號碼已取消，不再參與候位。").waitFor();
   await view(stateCard("CANCELLED"));
   const next=await resetOnce(true);
   if(!baseline)assert.match(next,/批次 3/);
   await page.locator("#preview-feedback").getByText(/已重置試用/).waitFor();
   await take();
   await tv.locator("#upcoming").getByText("R001",{exact:true}).waitFor();
   const fresh=stateCard("WAITING");await view(fresh);
   if(!baseline){
    await board.getByText("試用編號批次：3",{exact:true}).waitFor();
    await fresh.getByText("試用編號批次：3",{exact:true}).waitFor();
    await view(stateCard("CANCELLED"));
    await stateCard("CANCELLED").getByText("試用編號批次：2",{exact:true}).waitFor();
   }else{
    assert.equal(await seal(fresh).count(),0);
    assert.equal(await seal(board).count(),0);
   }
   assert.equal(await card("R001").count(),2);
   await shot(fresh,"staff-new");await shot(stateCard("CANCELLED"),"staff-old");await shot(board,"customer-waiting");
   // The batch check should not use a manual status edit to skip a previous guest.
   await set(card("R012"),"COMPLETED");
   await set(fresh,"CALLED");
   await tv.locator("#current").getByText("R001",{exact:true}).waitFor();
   await board.getByText("已叫到您的號碼，請依現場人員指示報到。").waitFor();
   await set(stateCard("CALLED"),"COMPLETED");
   await board.getByText("您的服務已完成。").waitFor();
   await view(stateCard("COMPLETED"));
   await view(stateCard("CANCELLED"));
   await guest.getByRole("button",{name:"我的紀錄",exact:true}).filter({visible:true}).first().click();
   const oldAndNew=guest.locator('[data-act="open-cross-ticket"]').filter({hasText:"R001"});
   await oldAndNew.first().waitFor();
   assert.equal(await oldAndNew.count(),2);
   await shot(oldAndNew.first().locator("xpath=.."),"history-list");
   if(!baseline){
    const batch2=oldAndNew.filter({hasText:"試用編號批次：2"}),batch3=oldAndNew.filter({hasText:"試用編號批次：3"});
    await batch2.click();await board.getByText("這張號碼已取消，不再參與候位。").waitFor();
    await board.getByText("試用編號批次：2",{exact:true}).waitFor();
    await board.getByRole("button",{name:"返回歷史紀錄"}).click();
    await batch3.click();await board.getByText("您的服務已完成。").waitFor();
    await board.getByText("試用編號批次：3",{exact:true}).waitFor();
   }else{
    assert.ok((await oldAndNew.allTextContents()).every(t=>!t.includes("批次")));
    await oldAndNew.first().click();
    await board.getByText(/這張號碼已取消|您的服務已完成/).waitFor();
   }
   await shot(board,"customer-history");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,resetPrompt:preview,secondResetPrompt:next,displayNumbers:["R001","R001"],status:["CANCELLED","COMPLETED"],separateBatches:!baseline}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Trial queue number reset");
