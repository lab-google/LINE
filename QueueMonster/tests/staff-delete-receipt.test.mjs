import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../saas/app/form-events.js",import.meta.url),"utf8");
const block=source.slice(source.indexOf(" if(el.dataset.deleteKind)"),source.indexOf(" if(el.dataset.statusKind)"));
const run=new Function("el","feedbackState","routeState","staffState","authState","authReady","sharedUiState","confirm","render","act","rpc","return (async()=>{"+block+"})()");
function fixture({kind="reservation",deleted=true,receipt,before=()=>{},reply=()=>{},accept=true}={}){
 const original={kind,id:"origin"};
 const f={ui:{lastStaffChange:original},original,view:{slug:"a",view:"staff",day:"2030-01-01"},auth:{session:{user:{id:"employee"}}},
  staff:{staffTab:kind==="ticket"?"queue":"bookings",staff:{role:"MANAGER",tenant:{slug:"a"}}},
  control:{isConnected:true,dataset:{deleteKind:kind,id:"origin"},checked:deleted},calls:[],success:[],prompts:[],renders:0};
 f.exec=()=>run(f.control,{},f.view,f.staff,f.auth,()=>true,f.ui,text=>{f.prompts.push(text);return accept;},()=>f.renders++,
  async cb=>{before(f);f.success.push(await cb());},async(proc,args)=>{f.calls.push({proc,args});reply(f);return receipt;});
 return f;
}
test("changed receipt requires exact record, requested deletion and no notification",async()=>{
 for(const receipt of [{},{changed:true,id:"other",deleted:true,line_notified:false},{changed:true,id:"origin",deleted:false,line_notified:false},
   {changed:true,id:"origin",deleted:true,line_notified:true},{changed:true,id:"origin",deleted:true}]){
  const f=fixture({receipt});await assert.rejects(f.exec(),/無法確認/);
  assert.equal(f.calls.length,1);assert.equal(f.success.length,0);assert.strictEqual(f.ui.lastStaffChange,f.original);
 }
});
test("valid hide and restore, and explicit same-state no-op preserve expected semantics",async()=>{
 for(const [kind,deleted] of [["reservation",true],["ticket",false]]){
  const f=fixture({kind,deleted,receipt:{changed:true,id:"origin",deleted,line_notified:false}});
  await f.exec();assert.equal(f.prompts.length,Number(deleted));
  assert.deepEqual(f.calls,[{proc:"so_staff_set_record_deleted",args:{p_slug:"a",p_kind:kind,p_id:"origin",p_deleted:deleted}}]);
  assert.match(f.success[0],deleted?/^已刪除預約/:/^已恢復號碼牌/);
  assert.equal(f.ui.lastStaffChange,null);
 }
 const same=fixture({receipt:{changed:false,deleted:true}});await same.exec();
 assert.match(same.success[0],/^無須變更/);assert.strictEqual(same.ui.lastStaffChange,same.original);
});
test("cancelled confirmation, detached control or store switch never submits",async()=>{
 const decline=fixture({accept:false});await decline.exec();assert.equal(decline.renders,1);assert.equal(decline.calls.length,0);
 for(const before of [f=>{f.view.slug="b";},f=>{f.control.isConnected=false;},f=>{f.staff.staffTab="dashboard";},f=>{f.auth.session.user.id="new";}]){
  const f=fixture({before});await assert.rejects(f.exec(),/未送出/);assert.equal(f.calls.length,0);
 }
});
test("late response is not confirmed against a new screen, and unrelated undo is preserved",async()=>{
 const receipt={changed:true,id:"origin",deleted:true,line_notified:false}, next={kind:"ticket",id:"next"};
 const stale=fixture({receipt,reply:f=>{f.view.slug="b";f.ui.lastStaffChange=next;}});
 await assert.rejects(stale.exec(),/無法確認/);assert.strictEqual(stale.ui.lastStaffChange,next);
 const valid=fixture({receipt});valid.ui.lastStaffChange=next;await valid.exec();assert.strictEqual(valid.ui.lastStaffChange,next);
});
