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
 for(const [width,height] of [[390,844],[1366,768]]){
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
   await page.clock.setFixedTime(new Date("2026-12-19T01:45:00Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=repair'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');



   const tv=page.frameLocator("#board-preview"),board=guest.locator(".queue-board");
   const baseline=process.env.QM_BASELINE==="1";
   const card=number=>staff.locator("article.staff-record").filter({has:staff.locator(".staff-record-title").filter({hasText:new RegExp("^"+number+"　")})});
   const selected=card("R014").locator('[data-act="call-selected"]');
   const see=async(label,num)=>{const current=board.locator(".queue-board-current");await current.getByText(num,{exact:true}).waitFor();await board.getByText(label,{exact:true}).waitFor()};
   const set=(num,value)=>card(num).locator("label").filter({has:staff.locator('input[value="'+value+'"]')}).click();
   const shot=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   await see("等候中","R012");
   if(baseline){
    await selected.click();
    await see("已叫號","R014");
    await card("R012").getByText("已過號",{exact:true}).first().waitFor();
   }else{
    assert.equal(await selected.isDisabled(),true);
    await staff.locator("#preview-selected-call-blocked").filter({hasText:/先處理 R012/}).waitFor();
    await shot(staff.locator("#preview-selected-call-blocked"),"staff-warning");
    await card("R012").getByText("已叫號",{exact:true}).first().waitFor();
   }
   await tv.locator("#current").getByText(baseline?"R014":"R012",{exact:true}).waitFor();
   await shot(card("R014"),"staff-first-attempt");
   await shot(board,"guest-first-attempt");
   await page.locator("#reset-preview").click();
   await see("等候中","R012");
   await set("R012","COMPLETED");
   await see("等候中","—");
   if(!baseline){
    page.once("dialog",dialog=>dialog.dismiss());await selected.click();
    await see("等候中","—");
    page.once("dialog",dialog=>dialog.accept("短"));await selected.click();
    await card("R014").locator("[data-preview-call-error]").filter({hasText:/請輸入 2～200 字/}).waitFor();
    await see("等候中","—");
    page.once("dialog",dialog=>{assert.match(dialog.message(),/指定叫號 R014/);void dialog.accept("優先檢查")});
   }
   await selected.click();await see("已叫號","R014");
   await card("R013").getByText("等候中",{exact:true}).waitFor();
   await tv.locator("#current").getByText("R014",{exact:true}).waitFor();
   await tv.locator("#upcoming").getByText("R013",{exact:true}).waitFor();
   await shot(board,"guest-called-after-handled");
   await set("R014","COMPLETED");
   await board.getByText("您的服務已完成。").waitFor();
   await board.getByRole("button",{name:"返回歷史紀錄"}).click();
   await guest.getByRole("button",{name:/我的號碼 R014/}).click();
   await board.getByText("您的服務已完成。").waitFor();
   await staff.locator('[data-act="call"]').first().click();
   await tv.locator("#current").getByText("R013",{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,baseline,prior:"R012",target:"R014",next:"R013",unconfirmedCallDisplaced:baseline,completed:true}));
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,'Repair trial selected-call guard');
