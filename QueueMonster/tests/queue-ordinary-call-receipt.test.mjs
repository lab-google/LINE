import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "./helpers/source-fs.mjs";
const source=readFileSync(new URL("../saas/app/actions/staff-queue-actions.js",import.meta.url),"utf8");
const code=source.split("\n").filter(line=>!line.startsWith("import ")).join("\n").replaceAll("export ","");
const receipt={success:true,ticket_id:"own",number:"Q-019",line_call_event_id:"event-1"};
async function execute(action,result,move){
 const route={view:"staff",slug:"qa-a",day:"2026-12-16"}, staff={staffTab:"queue",staff:{}},
 auth={session:{user:{id:"owner"}}},shared={lastStaffChange:null},requests=[],notices=[];
 let success="",error="";
 const run=new Function("routeState","staffState","authState","sharedUiState","act","rpc","notifyLineCalled","staffUndoOperatorScope","jsStatus","customerNoticeSuffix",code+"\nreturn handleStaffQueueActions;")(
  route,staff,auth,shared,async job=>{try{success=await job()}catch(e){error=e.message}},
  async(_,args)=>{requests.push(args);if(move==="receipt"){route.slug="qa-b";shared.lastStaffChange={slug:"qa-b",id:"new"};}return result},
  async(...args)=>{notices.push(args);if(move==="notice"){route.slug="qa-b";shared.lastStaffChange={slug:"qa-b",id:"new"};}return "測試"},
  ()=>"fixture-operator",x=>x,()=>"",
 );
 await run(null,null,action,"own");return {success,error,requests,notices,undo:shared.lastStaffChange};
}
for(const [label,action,result,move] of [
 ["empty","call",{}],["no event","call",{...receipt,line_call_event_id:null}],["wrong recall","recall",{...receipt,ticket_id:"other"}],["moved at receipt","call",receipt,"receipt"],["moved at notice","call",receipt,"notice"],
]){
 test("M08: "+label+" blocks false success without resending",async()=>{
  const out=await execute(action,result,move);assert.equal(out.requests.length,1);assert.equal(out.requests[0].p_slug,"qa-a");
  assert.equal(out.success,"");assert.match(out.error,/核對/);assert.equal(out.notices.length,move==="notice"?1:0);
  assert.deepEqual(out.undo,move?{slug:"qa-b",id:"new"}:null);
 });
}
for(const action of ["call","recall"])test("M08: valid "+action+" acknowledges one verified receipt",async()=>{
 const out=await execute(action,receipt);assert.equal(out.error,"");assert.equal(out.requests.length,1);
 assert.deepEqual(out.notices,[["Q-019","own","event-1"]]);assert.match(out.success,/Q-019/);
 assert.equal(out.requests[0].p_ticket_id,action==="recall"?"own":null);
 assert.equal(out.undo?.slug,action==="call"?"qa-a":undefined);
});
