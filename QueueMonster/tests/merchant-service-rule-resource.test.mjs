import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {test} from "node:test";
const read=p=>readFileSync(new URL("../saas/app/"+p,import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const source=read("staff/menu.js")+"\n"+read("actions/merchant-settings.js");
test("preserve and label inactive, missing and existing default assignments without offering them elsewhere",()=>{
 const resources=[{id:"stopped",name:"舊房間",active:false},{id:"active",name:"新房間",active:true},{id:"default",name:"預設",active:true}];
 const f=new Function("staffState","serviceUnitsState","esc",source+"\nreturn serviceRuleResourceOptions")({staff:{resourceContext:{resources}}},{unitConfig:{units:[{id:"default",is_default:true}]}},String);
 assert.match(f("stopped"),/value="stopped" selected disabled/);assert.match(f("stopped"),/舊房間（已停用）/);
 assert.match(f("gone"),/value="gone" selected disabled/);assert.match(f("default"),/value="default" selected/);
 assert.doesNotMatch(f(null),/value="(stopped|default)"/);
});
test("only an explicit valid selection can send the service rule save",async()=>{
 const calls=[],alerts=[];
 const resource={value:"stopped",selectedOptions:[{disabled:true,value:"stopped"}]};
 const fields={"rule-service":{value:"B"},"rule-duration":{value:"30"},"rule-buffer":{value:"0"},"rule-resource":resource,"rule-show-duration":{checked:true}};
 const routeState={view:"staff",slug:"qa",$:id=>fields[id]};
 const staffState={staffTab:"menu",staff:{role:"OWNER",tenant:{slug:"qa"},resourceContext:{resources:[{id:"stopped",active:false}]}}};
 const authState={session:{user:{id:"test-actor"}}};
 const receipt={item_id:"B",duration_minutes:30,buffer_minutes:0,resource_id:null};
 const act=async f=>f(),rpc=async (name,body)=>{
  calls.push([name,body]);
  return name==="so_service_rule_save"?receipt:{service_rules:[{...receipt,show_duration_to_customer:true}]};
 };
 const f=new Function("routeState","staffState","authState","act","rpc","showActionFeedback",source+"\nreturn handleMerchantSettings")(routeState,staffState,authState,act,rpc,msg=>alerts.push(msg));
 const run=()=>f(null,{isConnected:true},"service-rule-save");
 await run(); assert.match(alerts.at(-1),/已停用/);
 resource.selectedOptions=[];await run();assert.match(alerts.at(-1),/無法確認/);
 assert.equal(calls.length,0);
 resource.value="";resource.selectedOptions=[{disabled:false,value:""}];await run();
 assert.equal(calls.length,2);
 assert.equal(calls[0][1].p_resource_id,null);
 assert.deepEqual(calls[1],["so_staff_resource_context",{p_slug:"qa"}]);
});
test("service rule interrupted write asks for reconciliation and restores controls",async()=>{
 const calls=[];
 const fields={"rule-service":{value:"B"},"rule-duration":{value:"30"},"rule-buffer":{value:"0"},
  "rule-resource":{selectedOptions:[{value:""}]},"rule-show-duration":{checked:true,disabled:true}};
 const routeState={view:"staff",slug:"qa",$:id=>fields[id]};
 const staffState={staffTab:"menu",staff:{role:"OWNER",tenant:{slug:"qa"}}};
 const authState={session:{user:{id:"test-actor"}}};
 const rpc=async name=>{calls.push(name);throw Error("Failed to fetch");};
 const handler=new Function("routeState","staffState","authState","act","rpc",source+"\nreturn handleMerchantSettings")
  (routeState,staffState,authState,async f=>f(),rpc);
 await assert.rejects(handler(null,{isConnected:true},"service-rule-save"),/不要直接重送/);
 assert.deepEqual(calls,["so_service_rule_save"]);
 assert.equal(fields["rule-show-duration"].disabled,true);
 assert.ok(Object.entries(fields).filter(([id])=>id!=="rule-show-duration").every(([,f])=>!f.disabled));
});
