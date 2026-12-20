import {test} from "node:test";
import assert from "node:assert/strict";
import {repairTrialHoldBudget,repairTrialHoldUntil,repairTrialQueueForCall} from "../saas/assets/queue-preview/repair-queue-hold.js";

const start=Date.parse("2026-12-19T01:45:01.000Z"),edge=start+20*60*1000;
test("a 20 minute hold reenters at the exact deadline only at the end of the active queue",()=>{
 const held={id:"held",status:"HOLD",hold_until:repairTrialHoldUntil(start)};
 const waiting={id:"waiting",status:"WAITING"},tickets=[held,waiting];
 assert.equal(held.hold_until,new Date(edge).toISOString());
 assert.equal(repairTrialQueueForCall(tickets,edge-1),tickets);
 const returned=repairTrialQueueForCall(tickets,edge);
 assert.deepEqual(returned,[waiting,{...held,status:"WAITING",hold_until:null}]);
 assert.equal(held.status,"HOLD");
});
test("hidden, cancelled and missing-deadline tickets stay out; several expired holds retain their own order",()=>{
 const hold=id=>({id,status:"HOLD",hold_until:repairTrialHoldUntil(start)}),hidden={...hold("hidden"),deleted_at:"now"};
 const cancelled={...hold("cancelled"),status:"CANCELLED"},noDue={...hold("missing"),hold_until:"not a time"};
 const tickets=[hold("first"),hidden,hold("second"),cancelled,noDue,{id:"later",status:"HOLD",hold_until:repairTrialHoldUntil(start+1)}];
 const next=repairTrialQueueForCall(tickets,edge);
 assert.deepEqual(next.map(x=>x.id),["hidden","cancelled","missing","later","first","second"]);
 assert.deepEqual(next.filter(x=>x.status==="WAITING").map(x=>x.id),["first","second"]);
});

test("repair's per-ticket allowance follows the known trial policy and refuses invalid counts",()=>{
 assert.deepEqual(repairTrialHoldBudget({hold_count:0}),{used:0,max:2,remaining:2});
 assert.deepEqual(repairTrialHoldBudget({hold_count:1}),{used:1,max:2,remaining:1});
 for(const hold_count of [2,9,-1,"1",Infinity])
  assert.deepEqual(repairTrialHoldBudget({hold_count}),{used:2,max:2,remaining:0});
});

test("expired holds return to the end without resetting their quota or spending a new ticket's",()=>{
 const before=Date.parse("2026-12-20T01:00:00Z"), cutoff=before+1200000;
 const held={id:"two",status:"HOLD",hold_count:2,hold_until:repairTrialHoldUntil(before)};
 const waiting={id:"next",status:"WAITING",hold_count:0};
 const [next,old]=repairTrialQueueForCall([held,waiting],cutoff);
 assert.equal(old.id,"two");assert.equal(old.status,"WAITING");
 assert.equal(repairTrialHoldBudget(old).remaining,0);
 assert.equal(repairTrialHoldBudget(next).remaining,2);
});
