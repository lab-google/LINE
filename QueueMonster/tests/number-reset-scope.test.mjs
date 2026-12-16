import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
const source=readFileSync(new URL("../saas/app/actions/merchant-settings.js",import.meta.url),"utf8");
const block=source.slice(source.indexOf('  if(a==="reset-serial"){'),source.indexOf('  if(a==="resource-save"){'));
function fixture(preview,result={},agree=true){
 const calls=[],notes=[],routeState={slug:"shop-a",view:"staff"};
 const authState={session:{user:{id:"owner-a"}}},staffState={staff:{role:"OWNER"}};
 const run=Object.getPrototypeOf(async()=>{}).constructor("a","b","rpc","routeState","authState","staffState","feedbackState","showActionFeedback","confirm","act",block);
 let prompts=0;
 const start=()=>run("reset-serial",{isConnected:true,dataset:{kind:"queue"}},async(name,args)=>{
   calls.push([name,args]);return name==="so_number_reset_preview"?preview:result;
 },routeState,authState,staffState,{},(...x)=>notes.push(x),()=>{prompts++;return agree;},async fn=>{
   try{notes.push([await fn(),"success"])}catch(e){notes.push([e.message,"error"])}
 });
 return {start,calls,notes,routeState,authState,prompts:()=>prompts};
}
const valid={kind:"queue",still_open:0};
test("wrong kind and missing count cannot start reset",async()=>{
 for(const payload of [{kind:"booking",still_open:0},{kind:"queue",still_open:null}]){
  const x=fixture(payload);await x.start();assert.equal(x.prompts(),0);assert.equal(x.calls.length,1);
 }
});
test("changing store or user before preview is returned cannot trigger confirmation or write",async()=>{
 for(const change of [x=>x.routeState.slug="shop-b",x=>x.authState.session.user.id="owner-b"]){
  let release;const x=fixture(new Promise(r=>release=r));const pending=x.start();change(x);release(valid);
  await pending;assert.equal(x.prompts(),0);assert.equal(x.calls.length,1);
 }
});
test("cancel stays read-only and correct receipt can confirm a single same-store reset",async()=>{
 const no=fixture(valid,{},false);await no.start();assert.equal(no.calls.length,1);
 const yes=fixture(valid,{next_number:1,round:2,prefix:"",still_open:0});await yes.start();
 assert.equal(yes.calls.length,2);assert.equal(yes.calls[1][1].p_slug,"shop-a");assert.equal(yes.notes[0][1],"success");
});
test("malformed mutation result is uncertain, never successful or resent",async()=>{
 const x=fixture(valid,{next_number:1,round:2,prefix:"Q-",still_open:null});
 await x.start();assert.equal(x.calls.length,2);assert.deepEqual(x.notes,[["無法確認是否已重置，請先讀取目前編號再決定是否重試。","error"]]);
});
