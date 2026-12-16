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
 const writes=[];let selectedOptions=[{disabled:true,value:"stopped"}];
 const fields={"rule-service":{value:"B"},"rule-duration":{value:"30"},"rule-buffer":{value:"0"},"rule-show-duration":{checked:true}};
 const routeState={slug:"qa",$:id=>id==="rule-resource"?{selectedOptions}:fields[id]};
 const act=async f=>f();const rpc=async (...v)=>writes.push(v);
 const f=new Function("routeState","staffState","act","rpc","val",source+"\nreturn handleMerchantSettings")(routeState,{staff:{resourceContext:{resources:[{id:"stopped",active:false}]}}},act,rpc,id=>fields[id]?.value||"");
 await assert.rejects(f(null,null,"service-rule-save"),/已停用/);
 selectedOptions=[];await assert.rejects(f(null,null,"service-rule-save"),/無法確認/);
 assert.equal(writes.length,0);
 selectedOptions=[{disabled:false,value:""}];await f(null,null,"service-rule-save");
 assert.equal(writes[0][1].p_resource_id,null);
});
