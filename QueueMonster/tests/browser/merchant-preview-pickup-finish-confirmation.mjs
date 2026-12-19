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
   await page.clock.install({time:new Date("2026-12-19T00:45:00Z")});
   await page.clock.pauseAt(new Date("2026-12-19T00:45:01Z"));
   await page.goto(origin+siteBase+'queue-preview.html?embed=1&scene=breakfast'+(live?'&qa='+Date.now():''),{waitUntil:'commit',timeout:40000});
   const expected=process.env.QM_EXPECTED_BUILD;
   if(expected){
    assert.equal(await page.locator('meta[name="line-saas-build"]').getAttribute('content'),expected);
    assert.match(await page.locator('script[type="module"][src*="queue-preview"]').getAttribute('src'),new RegExp('build='+expected));
   }
   const staff=page.frameLocator('#staff-root'),guest=page.frameLocator('#customer-root');





   const tv=page.frameLocator("#board-preview"),detail=guest.locator('[data-customer-detail="order"]');
   const baseline=process.env.QM_BASELINE==="1";
   const panel=staff.getByRole("heading",{name:"取餐訂單管理",exact:true}).locator("..");
   const card=num=>staff.getByRole("region",{name:"訂單 "+num,exact:true});
   const order=num=>panel.locator(':scope > .inset').filter({has:staff.getByText(num,{exact:true})});
   const submit=async number=>{
    const nav=guest.locator('[data-nav="customer"][data-tab="order"]').filter({visible:true}).first();
    if(await nav.count())await nav.click();
    await guest.getByRole("button",{name:"增加 招牌蛋餅",exact:true}).click();
    await guest.locator('[data-act="pickup-review"]').click();
    await guest.locator('[data-act="pickup-submit"]').click();
    await detail.getByText("訂單編號 "+number,{exact:true}).waitFor();
   };
   const shot=async(el,name)=>{if(process.env.EVIDENCE_PREFIX)await el.screenshot({path:process.env.EVIDENCE_PREFIX+name+"-"+width+".png"})};
   let prompts=[];
   const clickWithDecision=async(button,number,accept)=>{
    if(!baseline){
     page.once('dialog',async dialog=>{prompts.push(dialog.message());if(accept)await dialog.accept();else await dialog.dismiss()});
    }
    await button.click();
    if(!baseline)assert.match(prompts.at(-1),new RegExp(number),"confirm must identify the exact order");
   };
   await submit("B003");
   await page.clock.fastForward(16000);
   await order("B003").waitFor();await staff.getByRole("button",{name:"廚房大字模式",exact:true}).click();
   await card("B003").getByRole("button",{name:"接單",exact:true}).click();
   await card("B003").getByRole("button",{name:"完成待取",exact:true}).click();
   await detail.getByText("餐點已完成待取",{exact:true}).waitFor();
   await tv.locator("#ready").getByText("B003",{exact:true}).waitFor();
   await clickWithDecision(card("B003").getByRole("button",{name:"已取餐",exact:true}),"B003",false);
   if(baseline){
     await detail.getByText("已完成取餐",{exact:true}).waitFor();
     await tv.locator("#ready").getByText("B003",{exact:true}).waitFor({state:"detached"});
   }else{
     await detail.getByText("餐點已完成待取",{exact:true}).waitFor();
     await tv.locator("#ready").getByText("B003",{exact:true}).waitFor();
   }
   await shot(detail,"guest-after-first-pickup-click");await shot(tv.locator("#ready"),"board-after-first-pickup-click");
   if(!baseline)await clickWithDecision(card("B003").getByRole("button",{name:"已取餐",exact:true}),"B003",true);
   await detail.getByText("已完成取餐",{exact:true}).waitFor();
   await tv.locator("#ready").getByText("B003",{exact:true}).waitFor({state:"detached"});
   await staff.getByRole("button",{name:"返回一般訂單",exact:true}).click();
   await submit("B004");await page.clock.fastForward(16000);
   await order("B004").waitFor();
   await clickWithDecision(order("B004").getByRole("button",{name:"取消訂單",exact:true}),"B004",false);
   if(!baseline){await order("B004").getByText("待接單",{exact:true}).waitFor();await detail.getByText("訂單已送出",{exact:true}).waitFor();}
   else await detail.getByRole("heading",{name:"店家未接單"}).waitFor();
   await shot(detail,"guest-after-first-cancel-click");
   if(!baseline)await clickWithDecision(order("B004").getByRole("button",{name:"取消訂單",exact:true}),"B004",true);
   await detail.getByRole("heading",{name:baseline?"店家未接單":"店家已取消訂單"}).waitFor();
   await submit("B005");
   // The customer's 15-second self-withdraw intentionally remains a single click, without a dialog.
   const unexpected=async dialog=>{prompts.push("unexpected");await dialog.dismiss()};
   page.on('dialog',unexpected);
   await detail.getByRole("button",{name:"取消訂單",exact:true}).click();
   page.off('dialog',unexpected);
   await detail.getByRole("heading",{name:"訂單已取消"}).waitFor();
   await page.clock.fastForward(16000);
   assert.equal(await panel.getByText("B005",{exact:true}).count(),0);
   assert.equal(prompts.length,baseline?0:4);
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,baseline,receivedByMistake:baseline,cancelledByMistake:baseline,prompts,customerWithdraw:true}));
  }catch(error){failures.push(error);console.error(width+'px FAIL:',error.message)}
  finally{await context.close()}
 }
}finally{await browser.close()}
if(failures.length)throw new AggregateError(failures,"Pickup staff transition confirmation");
