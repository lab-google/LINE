import {test} from "node:test";
import assert from "node:assert/strict";
import {trialPickupStaffDecision} from "../saas/assets/queue-preview/pickup-staff-decision.js";

const order={number:"B003",status:"READY"};
test("the order number is present in confirmations for pickup and either cancellation",()=>{
 assert.equal(trialPickupStaffDecision(order,"READY","PICKED_UP").confirm,"確認顧客已領取 B003？");
 for(const next of ["REJECTED","CANCELLED"])assert.equal(trialPickupStaffDecision(order,"READY",next).confirm,"確定要取消 B003？");
});
test("accept, prepare, ready and restore remain direct, but stale/no-op input cannot change an order",()=>{
 for(const next of ["NEW","ACCEPTED","PREPARING"])assert.equal(trialPickupStaffDecision(order,"READY",next).confirm,"");
 assert.equal(trialPickupStaffDecision({...order,status:"PREPARING"},"PREPARING","READY").confirm,"");
 for(const next of ["READY",null,"TYPO"])assert.equal(trialPickupStaffDecision(order,"READY",next),null);
 assert.equal(trialPickupStaffDecision(order,"NEW","PICKED_UP"),null);
 assert.equal(trialPickupStaffDecision(null,"READY","CANCELLED"),null);
 assert.equal(trialPickupStaffDecision({...order,status:"TYPO"},"TYPO","CANCELLED"),null);
});
