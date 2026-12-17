import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const s=readFileSync(new URL("../saas/app/actions/merchant-settings.js",import.meta.url),"utf8");
const part=s.split('if(a==="resource-toggle")')[1].split('if(a==="service-rule-save")')[0];
async function run({active=true,receipt,stage,disagree,timeout,cancel}={}){
 const row={id:"room",name:"二號室",kind:"ROOM",active};
 const routeState={slug:"store-a",view:"staff"},authState={session:{user:{id:"actor-a"}}};
 const staffState={staffTab:"settings",settingsSection:"catalog",staff:{tenant:{slug:"store-a"},role:"OWNER",resourceContext:{resources:[row]}}};
 const b={isConnected:true,dataset:{resourceActive:String(active)}};
 if(disagree)b.dataset.resourceActive=String(!active);
 let calls=[],result,detail,prompt;
 const rpc=async(name,args)=>{calls.push([name,args]);if(timeout)throw Error("timeout");
  if(stage==="after")authState.session.user.id="actor-b";
  return receipt??{...row,active:!active};};
 const act=async fn=>{try{result=await fn()}catch(e){detail=e.message}};
 const confirm=msg=>{prompt=msg;return !cancel};
 const feedback=msg=>{detail=msg};
 if(stage==="before")routeState.slug="store-b";
 if(stage==="role")staffState.staff.role="STAFF";
 await new Function("b","id","routeState","authState","staffState","rpc","act","confirm","showActionFeedback",
     "return async()=>"+part)(b,row.id,routeState,authState,staffState,rpc,act,confirm,feedback)();
 return {calls,result,detail,prompt};
}
test("changed shop, role, stale button and declined confirmation never write",async()=>{
 for(const options of [{stage:"before"},{stage:"role"},{disagree:true},{cancel:true}]){
  const out=await run(options);assert.deepEqual(out.calls,[]);assert.equal(out.result,undefined);
 }
});
test("desired state and matching receipt honor both enable and disable",async()=>{
 for(const active of [true,false]){
  const out=await run({active});
  assert.match(out.prompt,/二號室.*既有預約不會更改/);
  assert.deepEqual(out.calls,[["so_resource_upsert",{p_slug:"store-a",p_name:"二號室",p_kind:"ROOM",p_active:!active,p_resource_id:"room"}]]);
  assert.equal(out.result,"資源「二號室」已"+(active?"停用":"重新啟用"));
 }
});
test("wrong id, name, kind, state, lost and late receipts fail without replay",async()=>{
 const good={id:"room",name:"二號室",kind:"ROOM",active:false};
 for(const opt of [{receipt:{...good,id:"other"}},{receipt:{...good,name:"另一間"}},{receipt:{...good,kind:"STAFF"}},
  {receipt:{...good,active:"false"}},{receipt:{...good,active:true}},{receipt:{}},{stage:"after"},{timeout:true}]){
  const out=await run(opt);assert.equal(out.calls.length,1);assert.equal(out.result,undefined);assert.match(out.detail,/請重新讀取核對，不要直接重送/);
 }
});
