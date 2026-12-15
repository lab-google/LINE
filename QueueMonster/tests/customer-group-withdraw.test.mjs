import {readFileSync} from "node:fs";import {test} from "node:test";import assert from "node:assert/strict";
const src=readFileSync(new URL("../saas/app/pickup-mode.js",import.meta.url),"utf8");
const panel=src.slice(src.indexOf("function pickupGroupPanel"),src.indexOf("function renderPickupOptionEditor"));
const branch=src.slice(src.indexOf(' if(a==="pickup-group-leave"'),src.indexOf(' if(a==="pickup-group-copy"'));
function fixture({owner=false,submitted=false,result={saved:true},confirm=true,hop=false,revisit=false}={}){
 const mine={mine:true,name:"QA participant",items:[{id:"qa-item",qty:1}]};
 const other={mine:false,name:"QA host",items:[{id:"qa-item",qty:2}]};
 const state={groupId:"g",groupData:{owner,submitted,participants:[mine,other]},customer:{items:[{id:"qa-item",name:"蛋餅"}]}};
 let scope="scope-a",generation=1,cleared=0;const writes=[],feedback=[];
 const args={pickupState:state,location:{href:"https://example.invalid/?group=g"},history:{replaceState(){}},btn:(_l,a)=>a,esc:String,pickupChosen:()=>[],pickupStatusLabel:String,render:()=>{},
 pickupGroupShareUrl:(u)=>new URL(u),pickupGroupLeaveUrl:(u)=>new URL(u),clearPickupGroupDraft:()=>{cleared++;state.groupId="";state.groupData=null;},
 pickupGroupDraftReceipt:()=>state.groupData&&!submitted?{scope,slug:"qa",id:"g",generation}:null,window:{confirm:()=>confirm},
 act:async fn=>{try{feedback.push(["success",await fn()])}catch(e){feedback.push(["error",e.message]);}},
 rpc:async(n,p)=>{writes.push([n,p]);if(result?.saved===true)mine.items=[];if(hop)scope="scope-b";if(revisit)generation++;return result;}};
 const api=new Function(...Object.keys(args),panel+"\nasync function handle(a){"+branch+"return false;}\nreturn {handle,pickupGroupPanel};")(...Object.values(args));
 return {api,mine,other,writes,feedback,cleared:()=>cleared};
}
test("participant withdrawal removes only their saved meals before leaving",async()=>{
 const f=fixture();assert.match(f.api.pickupGroupPanel(),/pickup-group-withdraw/);await f.api.handle("pickup-group-withdraw");
 assert.deepEqual(f.writes,[["so_pickup_group_save",{p_slug:"qa",p_group:"g",p_items:[]}]]);
 assert.equal(f.cleared(),1);assert.deepEqual(f.mine.items,[]);assert.equal(f.other.items.length,1);
});
test("return, decline, submitted group and owner actions do not remove meals",async()=>{
 for(const [options,action] of [[{},"pickup-group-leave"],[{owner:true},"pickup-group-withdraw"],[{submitted:true},"pickup-group-withdraw"],[{confirm:false},"pickup-group-withdraw"]]){
 const f=fixture(options);await f.api.handle(action);assert.deepEqual(f.writes,[]);assert.equal(f.mine.items.length,1);}
});
test("unknown acknowledgment or different group never clears the current screen",async()=>{
 for(const options of [{result:{saved:false}},{hop:true},{revisit:true}]){
 const f=fixture(options);await f.api.handle("pickup-group-withdraw");assert.equal(f.cleared(),0);assert.equal(f.feedback[0][0],"error");assert.equal(f.other.items.length,1);}
});
