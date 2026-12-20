import assert from "node:assert/strict";
import test from "node:test";
import {repairTrialGuestHold} from "../saas/assets/queue-preview/repair-queue-hold.js";
import {queueCallAvailability} from "../saas/app/staff/queue-eligibility.js";

const expiry=Date.parse("2026-12-20T01:20:01.000Z");
const held=Object.freeze({id:"test",own:true,status:"HOLD",hold_until:new Date(expiry).toISOString()});
test("the guest projection reads the identical staff deadline and never mutates the ticket",()=>{
 for(const delta of [-1,0,1]){
  const now=expiry+delta;
  assert.deepEqual(repairTrialGuestHold(held,now),{id:"test",expiry,expired:delta>=0});
  assert.equal(repairTrialGuestHold(held,now).expired,queueCallAvailability([held],now).due.has("test"));
 }
 assert.equal(held.status,"HOLD");
});
test("guest deadline does not appear for another owner, inactive ticket or unparseable deadline",()=>{
 for(const update of [{own:false},{deleted_at:"now"},{status:"WAITING"},{status:"COMPLETED"},{status:"CANCELLED"},{hold_until:"not-a-date"}])
  assert.equal(repairTrialGuestHold({...held,...update},expiry),null);
});
