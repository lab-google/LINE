import assert from "node:assert/strict";
import test from "node:test";
import {trialQueueCancellation} from "../saas/assets/queue-preview/queue-guest-cancel.js";

const ticket={id:"one",number:"R014",own:true,day:"2026-12-20",status:"WAITING",preview_queue_round:1};

test("the guest confirms only their own cancellable ticket, not a completed or called one",()=>{
 for(const status of ["WAITING","HOLD","PASSED"])assert.ok(trialQueueCancellation({...ticket,status},4));
 for(const status of ["CALLED","COMPLETED","CANCELLED","ARRIVED","ADMITTED","SERVING"])assert.equal(trialQueueCancellation({...ticket,status},4),null);
 assert.equal(trialQueueCancellation({...ticket,own:false},4),null);
 assert.equal(trialQueueCancellation({...ticket,deleted_at:"hidden"},4),null);
});

test("equal printed numbers or stale views are not the same decision",()=>{
 const original=trialQueueCancellation(ticket,4);
 assert.match(original.message,/R014（批次 1）/);
 for(const [previous,epoch] of [[{...ticket,id:"other"},4],[ticket,5],
  [{...ticket,status:"HOLD"},4],[{...ticket,preview_queue_round:2},4],
  [{...ticket,service_session_id:"unit1"},4],[{...ticket,hold_count:2},4]])
  assert.notEqual(trialQueueCancellation(previous,epoch).scope,original.scope);
 assert.match(trialQueueCancellation({...ticket,unit:"第二診間",number:"C2-16",preview_queue_round:0},4).message,/C2-16，第二診間/);
});
