import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";
const file="QueueMonster/saas/app/actions/merchant-settings.js",old=!!process.env.BASELINE;
const source=old?execFileSync("git",["show","HEAD:"+file],{encoding:"utf8"}):readFileSync(file,"utf8");
const body=source.split('if(a==="service-rule-save")')[1].split('if(a==="save-menu-modes")')[0];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN});
try{for(const width of [390,1366]){
 const page=await browser.newPage({viewport:{width,height:760}});
 await page.setContent('<meta name="viewport" content="width=device-width"><main style="font:17px sans-serif;padding:18px"><h1>服務預約規則</h1><label>服務<select id="rule-service"><option value="test-service">測試服務</option></select></label><p><label>服務時間 <input type="number" id="rule-duration" value="30"></label></p><p><label>緩衝時間 <input type="number" id="rule-buffer" value="0"></label></p><p><label>指定資源<select id="rule-resource"><option value="">不指定</option></select></label></p><p><label><input type="checkbox" id="rule-show-duration">顯示時長</label></p><button id="save">儲存服務規則</button><p role="status"></p></main>');
 await page.evaluate(body=>{
   const $=id=>document.getElementById(id), status=document.querySelector('[role="status"]');
   const routeState={view:"staff",slug:"shop-a",$},authState={session:{user:{id:"tester"}}};
   const staffState={staffTab:"menu",staff:{tenant:{slug:"shop-a"},role:"OWNER",resourceContext:{resources:[]}}};
   window.qa={reset(mode){this.mode=mode;this.calls=[];this.fieldsLocked=false;routeState.slug="shop-a";$("rule-buffer").value=mode==="blank"?"":"0";status.textContent="";}};
   const val=id=>$(id).value;
   const rpc=async(name,args)=>{
    qa.calls.push([name,args]);
    if(name==="so_staff_resource_context")return {service_rules:[{item_id:"test-service",duration_minutes:30,buffer_minutes:0,resource_id:null,show_duration_to_customer:qa.mode==="wrong-read"}]};
    qa.fieldsLocked=$("rule-buffer").disabled&&$("rule-show-duration").disabled;
    return {item_id:qa.mode==="wrong-receipt"?"other":args.p_item_id,duration_minutes:args.p_duration,buffer_minutes:args.p_buffer,resource_id:args.p_resource_id};
   };
   const showActionFeedback=msg=>status.textContent=msg;
   const act=async fn=>{try{if(qa.mode==="switch-before")routeState.slug="shop-b";status.textContent=await fn();}catch(e){status.textContent=e.message;}};
   $("save").onclick=e=>void new Function("b","routeState","authState","staffState","val","act","rpc","showActionFeedback","return async()=>"+body)(e.currentTarget,routeState,authState,staffState,val,act,rpc,showActionFeedback)();
 },body);
 for(const mode of ["blank","switch-before","wrong-receipt","wrong-read","success"]){
  await page.evaluate(mode=>qa.reset(mode),mode);await page.getByRole("button",{name:"儲存服務規則"}).click();
  const expected=old||mode==="success"?"既有預約保留":mode==="blank"?"請明確填 0":mode==="switch-before"?"未送出修改":"無法確認原門市的服務規則";
  await page.getByRole("status").filter({hasText:expected}).waitFor();
  const qa=await page.evaluate(()=>qa);
  assert.equal(qa.calls.length,old?1:({blank:0,"switch-before":0,"wrong-receipt":1,"wrong-read":2,success:2}[mode]));
  if(!old&&qa.calls.length){assert.equal(qa.fieldsLocked,true);assert.deepEqual(qa.calls[0],["so_service_rule_save",{p_slug:"shop-a",p_item_id:"test-service",p_duration:30,p_buffer:0,p_resource_id:null,p_show_duration:false}]);}
  if(!old&&qa.calls.length===2)assert.deepEqual(qa.calls[1],["so_staff_resource_context",{p_slug:"shop-a"}]);
  assert.equal(await page.locator("#rule-buffer").isEnabled(),true);
  if(!old&&mode==="wrong-read"&&process.env.EVIDENCE_PREFIX)await page.screenshot({path:process.env.EVIDENCE_PREFIX+width+".png"});
 }
 console.log(width,old?"baseline 5 false/unchecked success cases shown":"5/5 correct outcomes");
 await page.close();
}}finally{await browser.close();}
