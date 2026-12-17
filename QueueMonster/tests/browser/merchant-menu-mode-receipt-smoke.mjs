import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";
const path="QueueMonster/saas/app/actions/merchant-settings.js";
const old=Boolean(process.env.BASELINE);
const input=old?execFileSync("git",["show","HEAD:"+path],{encoding:"utf8"}):readFileSync(path,"utf8");
const body=input.split('if(a==="save-menu-modes")')[1].split('\nreturn false;')[0];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN});
try{for(const width of [390,1366]){
 const pg=await browser.newPage({viewport:{width,height:760}});
 await pg.setContent('<meta name="viewport" content="width=device-width"><main style="font:17px sans-serif;padding:18px"><h1>菜單與服務規則</h1><label>預約 <select id="menu-book-mode"><option value="OPTIONAL">選填</option><option value="">請選擇</option></select></label> <label>現場取號 <select id="menu-queue-mode"><option value="DISABLED">不開放填寫</option></select></label><p><button id="save">儲存選擇規則</button></p><p role="status"></p></main>');
 await pg.evaluate(body=>{
  const fields=id=>document.getElementById(id),status=document.querySelector('[role="status"]');
  const routeState={view:"staff",slug:"test-shop",$:fields},authState={session:{user:{id:"test-owner"}}},staffState={staffTab:"menu",staff:{role:"OWNER",tenant:{slug:"test-shop"}}};
  window.fixture={reset(mode){this.mode=mode;this.calls=[];this.fieldsLocked=false;routeState.slug="test-shop";authState.session.user.id="test-owner";fields("menu-book-mode").value=mode==="blank"?"":"OPTIONAL";status.textContent="";}};
  const val=id=>fields(id)?.value??"";
  const showActionFeedback=message=>status.textContent=message,menuModeLabel=v=>({OPTIONAL:"選填",DISABLED:"不開放填寫"}[v]??"未知");
  const rpc=async(name,data)=>{
   fixture.calls.push([name,data]);fixture.fieldsLocked=fields("menu-book-mode").disabled&&fields("menu-queue-mode").disabled;
   if(fixture.mode==="late")authState.session.user.id="other-owner";
   return {booking:fixture.mode==="wrong"?"DISABLED":data.p_booking_mode,queue:data.p_queue_mode};
  };
  const act=async fn=>{try{if(fixture.mode==="before")routeState.slug="different";status.textContent=await fn();}catch(e){status.textContent=e.message;}};
  fields("save").addEventListener("click",ev=>void new Function("b","routeState","authState","staffState","val","act","rpc","menuModeLabel","showActionFeedback","return async()=>"+body)(ev.currentTarget,routeState,authState,staffState,val,act,rpc,menuModeLabel,showActionFeedback)());
 },body);
 for(const mode of ["wrong","late","blank","before","good"]){
  await pg.evaluate(mode=>fixture.reset(mode),mode);
  await pg.getByRole("button",{name:"儲存選擇規則"}).click();
  const text=old||mode==="good"?"菜單及服務規則已儲存":mode==="blank"?"再確認兩項設定":mode==="before"?"未送出修改":"無法確認原門市的選擇規則";
  await pg.getByRole("status").filter({hasText:text}).waitFor();
  const {calls,fieldsLocked}=await pg.evaluate(()=>fixture);
  assert.equal(calls.length,old||!["blank","before"].includes(mode)?1:0);
  if(!old&&calls.length){
   assert.equal(fieldsLocked,true);
   assert.deepEqual(calls[0],["so_menu_set_modes",{p_slug:"test-shop",p_booking_mode:"OPTIONAL",p_queue_mode:"DISABLED"}]);
  }
  assert.equal(await pg.locator("#menu-book-mode").isEnabled(),true);
  if(!old&&mode==="wrong"&&process.env.EVIDENCE_PREFIX)await pg.screenshot({path:process.env.EVIDENCE_PREFIX+width+".png"});
 }
 console.log(width,old?"baseline accepted all five":"5/5 pinned settings scenarios");
 await pg.close();
}}finally{await browser.close();}
