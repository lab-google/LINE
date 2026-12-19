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
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=salon'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');


   const baseline=process.env.QM_BASELINE==="1",evidence=process.env.EVIDENCE_PREFIX;
   const day=guest.locator("#customer-day"),name=guest.locator("#customer-book-name"),party=guest.locator("#customer-party");
   const slot=time=>guest.locator('[data-slot="'+time+'"]');
   const items=code=>guest.locator('input[data-menu-choice="booking"][value="'+code+'"]');
   const cut=items("cut"),color=items("color");
   const review=guest.locator('[data-act="book"]'),final=guest.locator('[data-act="book-final"]');
   const confirmation=guest.getByRole("group",{name:"預約二次確認"});
   const detail=guest.locator('[data-customer-detail="reservation"]');
   const rows=code=>staff.locator("article.staff-record").filter({hasText:"預約 "+code});
   const shot=async(el,label)=>{if(evidence)await el.screenshot({path:evidence+label+"-"+width+".png"})};
   const set=async(code,status)=>{
    const r=rows(code);await r.waitFor({state:"attached"});
    if(!await r.isVisible())await r.locator("xpath=ancestor::details[1]/summary").click();
    await r.locator("label").filter({has:staff.locator('input[data-status-kind="reservation"][value="'+status+'"]')}).click();
    await r.locator('input[data-status-kind="reservation"][value="'+status+'"]:checked').waitFor({state:"attached"});
   };
   const fakeName="試用接續預約";
   await day.fill("2026-12-19");await name.fill(fakeName);await party.fill("1");
   await cut.check();await color.check();await slot("11:00").click();await review.click();
   await confirmation.getByText("時間：11:00",{exact:true}).waitFor();
   const paired="已選餐點／服務：洗剪、染髮",dye="已選餐點／服務：染髮";
   await confirmation.getByText("服務／品項：洗剪、染髮",{exact:true}).waitFor();
   await final.click();
   await detail.getByText("預約編號 P003",{exact:true}).waitFor();
   await detail.getByText(paired,{exact:true}).waitFor();
   await rows("P003").getByText(paired,{exact:true}).waitFor();
   await guest.locator('[data-nav="customer"][data-tab="reserve"]').filter({visible:true}).first().click();
   await slot("11:00").waitFor();
   assert.equal(await cut.isChecked(),baseline);
   assert.equal(await color.isChecked(),baseline);
   assert.equal((await slot("11:00").getAttribute("class")).includes("active"),baseline);
   assert.equal(await review.isEnabled(),baseline);
   assert.equal(await final.count(),0,"review is distinct from sending a new appointment");
   assert.equal(await name.inputValue(),fakeName);
   assert.equal(await day.inputValue(),"2026-12-19");
   await shot(slot("11:00").locator("xpath=.."),"next-slot");
   await shot(cut.locator("xpath=ancestor::section[1]"),"next-services");
   if(baseline){console.log("Old public fresh form inherited confirmed 11:00 and both services.");await cut.uncheck();}
   else await color.check();
   await slot("14:00").click();await review.click();
   await confirmation.getByText("時間：14:00",{exact:true}).waitFor();
   await confirmation.getByText("服務／品項：染髮",{exact:true}).waitFor();
   await final.click();
   await detail.getByText("預約編號 P004",{exact:true}).waitFor();
   await detail.getByText(dye,{exact:true}).waitFor();
   await rows("P004").getByText(dye,{exact:true}).waitFor();
   assert.equal(await rows("P003").count(),1);assert.equal(await rows("P004").count(),1);
   for(const code of ["P003","P004"]){await set(code,"CHECKED_IN");await set(code,"COMPLETED");}
   for(const [code,label,time] of [["P004",dye,"14:00"],["P003",paired,"11:00"]]){
    await detail.getByRole("button",{name:"返回歷史紀錄",exact:true}).click();
    await guest.getByRole("button",{name:new RegExp("預約 "+code)}).click();
    await detail.getByRole("heading",{name:"預約已完成",exact:true}).waitFor();
    await detail.getByText(label,{exact:true}).waitFor();
    await detail.getByText(time,{exact:true}).waitFor();
   }
   await shot(detail.locator(".customer-detail-heading"),"finished-first");
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,live,baseline,successorInheritedOldTimeAndServices:baseline,freshByDefault:!baseline,prior:"P003 11:00 洗剪+染髮",next:"P004 14:00 染髮",bothCompleted:true}));
  }catch(error){failures.push(error);console.error(width+"px FAIL:",error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Salon consecutive booking drafts");
