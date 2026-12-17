import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const file=readFileSync(new URL("../saas/app/actions/staff-queue-actions.js",import.meta.url),"utf8");
const block=file.slice(file.indexOf('if(a==="undo-staff")'),file.indexOf(' if(a==="call-selected")'));
const run=new Function("a","b","sharedUiState","routeState","staffState","authState","canUndoStaffChange","act","rpc","jsStatus","sendLineNotice","ticketStatusRpc","return (async()=>{"+block+"})()");
function make({kind="ticket",unit=false,after="CALLED",receipt,before=()=>{},onReply=()=>{}}={}){
 const prior={kind,id:"original",label:"A2",before:kind==="reservation"?"CONFIRMED":"WAITING",after,slug:"a",day:"2030-01-01",unitCallScope:unit?"scope":null};
 const f={prior,ui:{lastStaffChange:prior},route:{slug:"a",view:"staff",day:prior.day},auth:{session:{user:{id:"employee"}}},
  staff:{staffTab:"queue",staff:{role:"MANAGER",tenant:{slug:"a"}}},calls:[],notices:[],success:[]};
 f.exec=()=>run("undo-staff",{isConnected:true},f.ui,f.route,f.staff,f.auth,()=>true,
  async cb=>{before(f);f.success.push(await cb());},async(proc,payload)=>{f.calls.push([proc,payload]);onReply(f);return receipt;},
  String,async(...args)=>{f.notices.push(args);return "fixture";},()=>"so_staff_set_ticket_status");
 return f;
}
test("ordinary no change, wrong ID, wrong status or missing restore event do not confirm or notify",async()=>{
 for(const receipt of [null,{changed:false},{changed:true,ticket_id:"other",status:"WAITING",previous_status:"CANCELLED"},{changed:true,ticket_id:"original",status:"PASSED",previous_status:"CANCELLED"},{changed:true,ticket_id:"original",status:"WAITING",previous_status:"CANCELLED"}]){
  const f=make({after:"CANCELLED",receipt});await assert.rejects(f.exec(),/無法確認/);
  assert.deepEqual(f.success,[]);assert.deepEqual(f.notices,[]);assert.equal(f.ui.lastStaffChange,null);
 }
});
test("stale start sends no write; stale receipt preserves the newly selected undo",async()=>{
 const first=make({before:f=>{f.route.slug="b";}});await assert.rejects(first.exec(),/未送出/);assert.equal(first.calls.length,0);
 const replacement={id:"new"};
 const f=make({onReply:f=>{f.ui.lastStaffChange=replacement;},receipt:{changed:true,ticket_id:"original",status:"WAITING",previous_status:"CALLED"}});
 await assert.rejects(f.exec(),/無法確認/);assert.equal(f.ui.lastStaffChange,replacement);assert.deepEqual(f.notices,[]);
});
test("matches ordinary, reservation and the legacy unit receipt, notifying legitimate restorations once",async()=>{
 for(const [opts,receipt,proc,notice] of [
  [{after:"CANCELLED"},{changed:true,ticket_id:"original",status:"WAITING",previous_status:"CANCELLED",line_restore_event_id:"event"},"so_staff_set_ticket_status","notify-ticket-restored"],
  [{kind:"reservation",after:"CANCELLED"},{changed:true,reservation_id:"original",status:"CONFIRMED",previous_status:"CANCELLED"},"so_staff_set_reservation_status","notify-reservation-restored"],
  [{unit:true},{changed:true,ticket_id:"original"},"so_unit_set_ticket_status",null]
 ]){
  const f=make({...opts,receipt});await f.exec();
  assert.equal(f.calls[0][0],proc);assert.match(f.success[0],/^已還原/);
  assert.equal(f.notices[0]?.[0]??null,notice);assert.equal(f.ui.lastStaffChange,null);
 }
});
