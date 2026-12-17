import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {chromium} from "../../../.github/frontend/node_modules/playwright/index.mjs";

const path="QueueMonster/saas/app/actions/merchant-settings.js";
const source=process.env.BASELINE?execFileSync("git",["show","HEAD:"+path],{encoding:"utf8"}):readFileSync(path,"utf8");
const body=source.split('if(a==="menu-toggle")')[1].split('if(a==="save-number-prefix")')[0];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN});
try{
 for(const width of [390,1366]){
  const page=await browser.newPage({viewport:{width,height:760}});
  await page.setContent('<meta name="viewport" content="width=device-width"><main style="font:16px sans-serif;padding:16px"><h1>菜單與服務</h1><p>測試餐點</p><button id="toggle">下架</button><p role="status"></p></main>');
  await page.evaluate(body=>{
   const routeState={slug:"shop-a",view:"staff"},authState={session:{user:{id:"owner-a"}}};
   const staffState={staffTab:"menu",staff:{tenant:{slug:"shop-a"},role:"OWNER",menu_items:[{id:"item-a",name:"測試餐點",kind:"MENU",price:80,sort_order:1,active:true}]}};
   const status=document.querySelector('[role=status]');
   window.qa={calls:[],mode:"wrong",routeState,authState,staffState};
   const rpc=async(name,req)=>{
    qa.calls.push([name,req]);
    if(qa.mode==="switch")authState.session.user.id="owner-b";
    return {id:qa.mode==="wrong"?"item-b":req.p_item_id,name:req.p_name,active:req.p_active};
   };
   const showActionFeedback=text=>status.textContent=text;
   const act=async work=>{try{status.textContent=await work()}catch(e){status.textContent=e.message;}};
   document.getElementById("toggle").onclick=e=>new Function("b","id","routeState","authState","staffState","rpc","act","showActionFeedback","return async()=>"+body)(e.currentTarget,"item-a",routeState,authState,staffState,rpc,act,showActionFeedback)();
  },body);
  const status=page.getByRole("status"),toggle=page.getByRole("button",{name:"下架"});
  const expected=process.env.BASELINE?"「測試餐點」已下架":"無法確認原門市的上下架結果";
  for(const mode of ["wrong","switch"]){
   await page.evaluate(mode=>{qa.mode=mode;document.querySelector('[role=status]').textContent="";},mode);
   await toggle.click();await status.filter({hasText:expected}).waitFor();
   if(mode==="wrong"&&process.env.EVIDENCE_PREFIX)await page.screenshot({path:process.env.EVIDENCE_PREFIX+width+".png"});
  }
  await page.evaluate(()=>{qa.mode="valid";qa.authState.session.user.id="owner-a";document.querySelector('[role=status]').textContent="";});
  await toggle.click();await status.filter({hasText:"「測試餐點」已下架"}).waitFor();
  const calls=await page.evaluate(()=>qa.calls);
  assert.equal(calls.length,3);
  assert.deepEqual(calls[0],["so_menu_save",{p_slug:"shop-a",p_kind:"MENU",p_name:"測試餐點",p_description:"",p_price:80,p_sort_order:1,p_active:false,p_item_id:"item-a"}]);
  console.log(width,"PASS",process.env.BASELINE?"baseline false confirmations reproduced":"correct receipt only");
  await page.close();
 }
}finally{await browser.close();}
