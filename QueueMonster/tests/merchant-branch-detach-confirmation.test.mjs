import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const src=readFileSync(new URL("../saas/app/actions/account-platform.js",import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
async function detach({result=true,accept=true,known=true,hop=""}={}){
 const route={view:"staff",slug:"store-a"},auth={session:{user:{id:"qa"}}},staff={businessGroups:[{id:"g",name:"測試總店",branches:known?[{slug:"branch-b",name:"北門分店"}]:[]}]};
 const events=[],writes=[],confirmations=[];
 const f=new Function("routeState","authState","staffState","showActionFeedback","confirm","rpc","act",src+"\nreturn handleAccountPlatform;")(
 route,auth,staff,msg=>events.push(["error",msg]),msg=>{confirmations.push(msg);if(hop==="before")route.slug="store-c";return accept;},
 async(name,params)=>{writes.push([name,params]);if(hop==="after")route.slug="store-c";return result;},async job=>{try{events.push(["success",await job()])}catch(e){events.push(["error",e.message])}});
 await f(null,{dataset:{group:"g",slug:"branch-b"},isConnected:true},"detach-business-branch","");
 return {events,writes,confirmations};
}
test("confirm identifies exact group and branch; declining makes no write",async()=>{
 const r=await detach({accept:false});assert.match(r.confirmations[0],/測試總店.*北門分店.*branch-b/);assert.deepEqual(r.writes,[]);
});
test("missing branch or pre-dispatch navigation cannot detach",async()=>{
 for(const setup of [{known:false},{hop:"before"}]){const r=await detach(setup);assert.deepEqual(r.writes,[]);assert.equal(r.events[0][0],"error");}
});
test("already removed and malformed receipt do not claim successful removal",async()=>{
 for(const [result,expect] of [[false,/已不在/],[null,/無法確認/],[{ok:true},/無法確認/]]){
  const r=await detach({result});assert.equal(r.writes.length,1);assert.equal(r.events[0][0],"error");assert.match(r.events[0][1],expect);}
});
test("true scoped acknowledgment uses exact group and branch; late result cannot report success on a different store",async()=>{
 const r=await detach();assert.deepEqual(r.writes,[["so_detach_business_branch",{p_group_id:"g",p_slug:"branch-b"}]]);assert.match(r.events[0][1],/測試總店.*北門分店/);
 const switched=await detach({hop:"after"});assert.equal(switched.events[0][0],"error");assert.match(switched.events[0][1],/回原總店/);
});
