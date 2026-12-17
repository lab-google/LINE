import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const code=readFileSync(new URL("../saas/app/pickup-mode.js",import.meta.url),"utf8");
const block=code.slice(code.indexOf(' if(a==="pickup-staff-permissions-save"){'),code.indexOf(' if(a==="pickup-save"){'));
const reader=code.slice(code.indexOf("function verifiedStaffPickupPermissions("),code.indexOf("export function currentStaffPickupOrders("));
const panel=code.slice(code.indexOf("function renderPickupStaffPermissions("),code.indexOf("function pickupGroupPanel("));
function harness({snapshot={staff_can_view:true,staff_can_update:true},canView=true,canUpdate=false,role="OWNER",missing=false,rpcHook=null}={}){
 const authState={session:{user:{id:"a"}}},ctrl={isConnected:true,type:"checkbox"};
 const view={...ctrl,checked:canView},update={...ctrl,checked:canUpdate};
 const routeState={view:"staff",slug:"fixture",$(id){return id==="pickup-staff-view"?view:missing?null:update;}};
 const staffState={staff:{tenant:{slug:"fixture"},role},staffTab:"settings",settingsSection:"catalog"};
 const output=[],calls=[];
 const result=vm.runInNewContext(reader+panel+"\n({renderPickupStaffPermissions,handle:async(b,a)=>{"+block+"}})",{
  authState,staffState,routeState,currentStaffPickupSnapshot:()=>snapshot,
  act:async fn=>{try{output.push(await fn());}catch(e){output.push(e.message);}},
  showActionFeedback:(m)=>output.push(m),
  rpc:async(name,p)=>{calls.push({name,p});return rpcHook?rpcHook(p):{staff_can_view:p.p_can_view,staff_can_update:p.p_can_update};},
  box:(title,text)=>title+text,btn:(label,a)=>'<button data-act="'+a+'">'+label+'</button>'
 });
 return {result,run:()=>result.handle({isConnected:true},"pickup-staff-permissions-save"),output,calls,routeState,view,update};
}
test("failed or inconsistent reads don't show permission switches as already granted",()=>{
 for(const snapshot of [null,{}, {staff_can_view:false,staff_can_update:true},{staff_can_view:true}]){
  const html=harness({snapshot}).result.renderPickupStaffPermissions();
  assert.match(html,/無法確認本門市/);assert.doesNotMatch(html,/pickup-staff-view|pickup-staff-permissions-save/);
 }
 const html=harness({snapshot:{staff_can_view:false,staff_can_update:false}}).result.renderPickupStaffPermissions();
 assert.match(html,/pickup-staff-permissions-save/);assert.doesNotMatch(html,/checked/);
});
test("only exact valid controls with current manager context can send, and explicit false is valid",async()=>{
 for(const cfg of [{snapshot:{}},{missing:true},{role:"STAFF"},{canView:false,canUpdate:true}]){
  const x=harness(cfg);await x.run();assert.equal(x.calls.length,0);
 }
 const x=harness({canView:false,canUpdate:false});await x.run();
 assert.equal(x.calls[0].p.p_slug,"fixture");
 assert.equal(x.calls[0].p.p_can_view,false);assert.equal(x.calls[0].p.p_can_update,false);
 assert.match(x.output[0],/已更新/);
});
test("wrong or missing save receipt never claims a permission update",async()=>{
 for(const reply of [null,{staff_can_view:true},{staff_can_view:true,staff_can_update:true}]){
  const x=harness({rpcHook:()=>reply});await x.run();assert.equal(x.calls.length,1);
  assert.match(x.output[0],/無法確認/);assert.equal(x.view.disabled,false);
 }
});
test("late save receipt cannot confirm permissions against another store",async()=>{
 let resolve;const x=harness({rpcHook:()=>new Promise(r=>{resolve=r;})});
 const run=x.run();assert.equal(x.view.disabled,true);
 x.routeState.slug="other";resolve({staff_can_view:true,staff_can_update:false});await run;
 assert.equal(x.calls[0].p.p_slug,"fixture");assert.match(x.output[0],/無法確認/);
});
