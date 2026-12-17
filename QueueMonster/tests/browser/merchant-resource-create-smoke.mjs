import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

const path="QueueMonster/saas/app/actions/merchant-settings.js";
const code=process.env.BASELINE?execFileSync("git",["show","HEAD:"+path],{encoding:"utf8"}):readFileSync(path,"utf8");
const body=code.split('if(a==="resource-save")')[1].split('if(a==="resource-toggle")')[0];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN});
try{
 for(const width of [390,1366]){
  const page=await browser.newPage({viewport:{width,height:760}});
  await page.setContent('<meta name="viewport" content="width=device-width"><main style="font:16px sans-serif;padding:16px"><h1>新增預約資源</h1><p><label>資源名稱 <input id="resource-name" value="二號室"></label></p><p><label>類型 <select id="resource-kind"><option value="ROOM">房間</option></select></label></p><button id="save">新增資源</button><p role="status"></p></main>');
  await page.evaluate(body=>{
   const routeState={slug:"store-a",view:"staff"},authState={session:{user:{id:"owner-a"}}};
   const staffState={staffTab:"settings",settingsSection:"catalog",staff:{tenant:{slug:"store-a"},role:"OWNER"}};
   const val=id=>document.getElementById(id).value.trim(),status=document.querySelector('[role=status]');
   window.qa={calls:[],mode:"wrong",routeState,authState,staffState};
   const rpc=async(name,req)=>{
    qa.calls.push([name,req]);
    if(qa.mode==="switch")authState.session.user.id="owner-b";
    return {id:"abcd1234-abcd-abcd-abcd-abcdef123456",name:qa.mode==="wrong"?"另一間":req.p_name,kind:req.p_kind,active:true};
   };
   const act=async work=>{try{status.textContent=await work()}catch(e){status.textContent=e.message;}};
   document.getElementById("save").onclick=e=>new Function("b","routeState","authState","staffState","val","rpc","act","return async()=>"+body)(e.currentTarget,routeState,authState,staffState,val,rpc,act)();
  },body);
  const status=page.getByRole("status"),save=page.getByRole("button",{name:"新增資源"});
  await save.click();
  await status.filter({hasText:process.env.BASELINE?"已新增本店資源":"無法確認是否已新增原門市資源"}).waitFor();
  if(process.env.EVIDENCE_PREFIX)await page.screenshot({path:process.env.EVIDENCE_PREFIX+width+".png"});
  await page.evaluate(()=>{qa.mode="switch";document.querySelector('[role=status]').textContent="";});await save.click();
  await status.filter({hasText:process.env.BASELINE?"已新增本店資源":"無法確認是否已新增原門市資源"}).waitFor();
  await page.evaluate(()=>{qa.mode="valid";qa.authState.session.user.id="owner-a";document.querySelector('[role=status]').textContent="";});await save.click();
  await status.filter({hasText:"已新增本店資源：二號室"}).waitFor();
  const calls=await page.evaluate(()=>qa.calls);
  assert.equal(calls.length,3);
  assert.deepEqual(calls[0],["so_resource_upsert",{p_slug:"store-a",p_name:"二號室",p_kind:"ROOM",p_active:true,p_resource_id:null}]);
  console.log(width,"PASS",process.env.BASELINE?"baseline false confirmations reproduced":"correct receipt only");
  await page.close();
 }
}finally{await browser.close();}
