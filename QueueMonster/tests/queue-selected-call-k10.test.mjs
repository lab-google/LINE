import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "./helpers/source-fs.mjs";
const sql=readFileSync(new URL("../supabase/migrations/20261104_queue_selected_call_audit.sql",import.meta.url),"utf8");
const ui=readFileSync(new URL("../saas/index.html",import.meta.url),"utf8");

test("K10: selected call requires tenant management permission and verified pending ticket",()=>{
  assert.match(sql,/private\.so_role\(t\.id\)/);
  assert.match(sql,/not in \('OWNER','MANAGER'\)/);
  assert.match(sql,/ticket_id uuid/);
  assert.match(sql,/id=p_ticket_id and deleted_at is null and status='WAITING'/);
  assert.match(sql,/for update;/);
});
test("K10: selected call protects an ongoing call and keeps LINE event correlation",()=>{
  assert.match(sql,/status in \('CALLED','ARRIVED','ADMITTED','SERVING'\)/);
  assert.match(sql,/line_call_event_id=gen_random_uuid\(\)/);
  assert.match(sql,/'line_call_event_id',k\.line_call_event_id/);
  assert.match(ui,/notifyLineCalled\(result\.number,result\.ticket_id,result\.line_call_event_id\)/);
});
test("K10: manager enters a reason stored in append-only audit",()=>{
  assert.match(sql,/char_length\(v_reason\)<2/);
  assert.match(sql,/char_length\(v_reason\)>200/);
  assert.match(sql,/'call_selected'/);
  assert.match(sql,/'reason',v_reason/);
  assert.match(ui,/if\(a==="call-selected"\)/);
  assert.match(ui,/window\.prompt\("指定叫號原因/);
});
test("K10: selected call does not reset serials or create reservations",()=>{
  assert.doesNotMatch(sql,/\btruncate\b|\bdelete\s+from\b|\bupdate\s+public\.so_reservations\b/i);
  assert.doesNotMatch(sql,/\bset\s+ticket_no\s*=/i);
});


test("M08 selected call only acknowledges the chosen ticket and never creates a cross-store undo",async()=>{
 const source=readFileSync(new URL("../saas/app/actions/staff-queue-actions.js",import.meta.url),"utf8");
 const exercise=async (source,kind)=>{
 const routeState={view:"staff",slug:"QA-A",day:"2026-12-15"}, staffState={staffTab:"queue",staff:{role:"OWNER"}},
  authState={session:{user:{id:"QA-owner"}}},sharedUiState={lastStaffChange:null};
 const requests=[],notices=[];let flash="",error="";
 const fn=new Function("routeState","staffState","authState","sharedUiState","window","act","rpc","notifyLineCalled","staffUndoOperatorScope",
  source.split("\n").filter(l=>!l.startsWith("import ")).join("\n").replaceAll("export ","")+
  "\nreturn handleStaffQueueActions;")(
 routeState,staffState,authState,sharedUiState,{prompt:()=>"合成測試"},async work=>{try{flash=await work();}catch(e){error=e.message;}},
 async(_name,args)=>{requests.push(args);if(kind==="switch"){routeState.slug="QA-B";sharedUiState.lastStaffChange={id:"previous-b",slug:"QA-B"};}return kind==="wrong"?
  {success:true,ticket_id:"other",number:"Q-020"}:kind==="empty"?{}:kind==="no-event"?{success:true,ticket_id:"own",number:"Q-019"}:
  {success:true,ticket_id:"own",number:"Q-019",line_call_event_id:"event-fixture"};},async(...args)=>{notices.push(args);
  if(kind==="notify-switch"){routeState.slug="QA-B";sharedUiState.lastStaffChange={id:"previous-b",slug:"QA-B"};}
  return "合成通知已截收";},()=>"fixture-operator");
 await fn(null,null,"call-selected","own");return {requests,notices,flash,error,undo:sharedUiState.lastStaffChange};
};
 for(const type of ["wrong","empty","no-event"]){
  const failed=await exercise(source,type);
  assert.equal(failed.requests.length,1);assert.equal(failed.notices.length,0);assert.equal(failed.undo,null);
  assert.equal(failed.flash,"");assert.match(failed.error,/未能確認指定叫號結果/);
 }
 const moved=await exercise(source,"switch");
 assert.equal(moved.requests.length,1);assert.equal(moved.requests[0].p_slug,"QA-A");
 assert.equal(moved.notices.length,0);assert.deepEqual(moved.undo,{id:"previous-b",slug:"QA-B"});
 assert.equal(moved.flash,"");assert.match(moved.error,/原門市/);
 const noticeMoved=await exercise(source,"notify-switch");
 assert.equal(noticeMoved.requests.length,1);assert.equal(noticeMoved.notices.length,1);
 assert.deepEqual(noticeMoved.undo,{id:"previous-b",slug:"QA-B"});
 assert.equal(noticeMoved.flash,"");assert.match(noticeMoved.error,/原門市/);
 const valid=await exercise(source,"valid");
 assert.equal(valid.requests.length,1);assert.deepEqual(valid.notices,[["Q-019","own","event-fixture"]]);
 assert.equal(valid.undo.slug,"QA-A");assert.equal(valid.undo.id,"own");assert.match(valid.flash,/已指定叫號 Q-019/);
});
