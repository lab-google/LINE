import {readFileSync} from "node:fs";import {test} from "node:test";import assert from "node:assert/strict";
const code=readFileSync(new URL("../saas/app/actions/merchant-settings.js",import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
function fixture(){
 const item={id:"i",kind:"MENU",name:"QA",pickup_enabled:true,pickup_sold_out:false};
 const routeState={slug:"one",view:"staff"},staffState={staff:{role:"OWNER",tenant:{slug:"one"},menu_items:[item]}},calls=[],messages=[];
 const f={item,routeState,staffState,calls,messages,before:()=>{},after:()=>{},reply:{id:"i",pickup_enabled:true,pickup_sold_out:true}};
 const authState={session:{user:{id:"a"}}},act=async fn=>{f.before();try{messages.push(["ok",await fn()])}catch(e){messages.push(["error",e.message])}};
 const rpc=async (name,p)=>{calls.push([name,p]);f.after();return f.reply};
 const run=new Function("authState","routeState","staffState","act","rpc","showActionFeedback",code+"\nreturn handleMerchantSettings")(authState,routeState,staffState,act,rpc,(m,t)=>messages.push([t,m]));
 return {...f,invoke:()=>run(null,null,"pickup-menu-sold-out","i"),configure:(k,v)=>f[k]=v};
}
test("strictly match the item and both flags; unknown acknowledgment does not replay",async()=>{
 for(const reply of [false,{id:"wrong",pickup_enabled:true,pickup_sold_out:true},{id:"i",pickup_enabled:false,pickup_sold_out:true}]){
  const t=fixture();t.configure("reply",reply);await t.invoke();
  assert.equal(t.messages.at(-1)[0],"error");assert.equal(t.calls.length,1);
 }
 const t=fixture();await t.invoke();assert.equal(t.messages.at(-1)[0],"ok");
 assert.deepEqual(t.calls,[["so_pickup_menu_control",{p_slug:"one",p_item_id:"i",p_enabled:true,p_sold_out:true}]]);
});
test("stop stale scope or unknown flags; no old-scope success after a real receipt",async()=>{
 for(const before of [t=>t.routeState.slug="two",t=>t.item.pickup_enabled=false,t=>t.staffState.staff.role="EMPLOYEE"]){
  const t=fixture();t.configure("before",()=>before(t));await t.invoke();assert.equal(t.calls.length,0);
  assert.equal(t.messages.at(-1)[0],"error");
 }
 const unknown=fixture();unknown.item.pickup_enabled=null;await unknown.invoke();assert.equal(unknown.calls.length,0);
 const t=fixture();t.configure("after",()=>t.routeState.slug="two");await t.invoke();
 assert.equal(t.calls.length,1);assert.equal(t.messages.at(-1)[0],"error");
});
