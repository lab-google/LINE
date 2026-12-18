import test from "node:test";
import assert from "node:assert/strict";
import {trialPickupHandoff} from "../saas/assets/queue-preview/pickup-handoff.js";

const created_at="2026-12-18T01:05:00.000Z";
const at=Date.parse(created_at);
const order=(status="NEW",extra={})=>({created_at,status,...extra});

test("before 15 seconds only the customer may cancel; at the exact cutoff only the merchant sees it",()=>{
 assert.deepEqual(trialPickupHandoff(order(),at+14_999),{released:false,canWithdraw:true,next:at+15_000});
 assert.deepEqual(trialPickupHandoff(order(),at+15_000),{released:true,canWithdraw:false,next:Infinity});
});
test("customer withdrawal never releases, even after the deadline or if a status is changed",()=>{
 for(const status of ["CANCELLED","NEW","READY"]){
  assert.deepEqual(trialPickupHandoff(order(status,{withdrawn_before_handoff:true}),at+60_000),
   {released:false,canWithdraw:false,next:Infinity});
 }
});
test("merchant's delivered cancellation and other terminal states stay visible and eligible for correction",()=>{
 for(const status of ["CANCELLED","READY","ACCEPTED","PICKED_UP","REJECTED"]){
  assert.deepEqual(trialPickupHandoff(order(status),at+15_001),{released:true,canWithdraw:false,next:Infinity});
  assert.deepEqual(trialPickupHandoff(order(status),at+14_999),{released:false,canWithdraw:false,next:Infinity});
 }
});
test("invalid creation or clock never leaks a ticket or advertises cancellation",()=>{
 for(const record of [null,order("CANCELLED",{created_at:"2026-02-30T01:05:00Z"}),order("NEW",{created_at:""})])
  assert.deepEqual(trialPickupHandoff(record,at+15_001),{released:false,canWithdraw:false,next:Infinity});
 assert.equal(trialPickupHandoff(order(),NaN).released,false);
});
