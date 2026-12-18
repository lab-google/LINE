import assert from "node:assert/strict";
import test from "node:test";
import {trialPickupMinute,trialPreparation,trialPickupStatusAllowed} from "../saas/assets/queue-preview/pickup-preparation.js";

test("09:00 Taiwan pickup with ten minutes prep opens precisely at 08:50, even under a different machine timezone",()=>{
 const order={pickup_at:"2026-12-18 09:00",scheduled:true};
 const at=Date.parse("2026-12-18T00:50Z");
 assert.deepEqual(trialPreparation(order,10,at-1),{at,prepare_at:"2026-12-18 08:50",can_prepare:false});
 assert.equal(trialPreparation(order,10,at).can_prepare,true);
});
test("Taiwan date rolls over correctly for a 00:05 pickup",()=>{
 const at=Date.parse("2026-12-17T16:05Z");
 assert.equal(trialPickupMinute(at),"2026-12-18 00:05");
 assert.equal(trialPreparation({pickup_at:"2026-12-18 00:05",scheduled:true},10,at).prepare_at,"2026-12-17 23:55");
});
test("scheduled invalid time fails closed; immediate service never waits for the scheduled window",()=>{
 assert.equal(trialPreparation({pickup_at:"invalid",scheduled:true},10,0).can_prepare,false);
 assert.equal(trialPreparation({pickup_at:"2026-12-18 09:00",scheduled:false},10,0).can_prepare,true);
});
test("early acceptance and cancellation remain legal; preparation and pickup do not advance",()=>{
 for(const status of ["NEW","ACCEPTED","REJECTED","CANCELLED"]) assert.equal(trialPickupStatusAllowed(status,false),true);
 for(const status of ["PREPARING","READY","PICKED_UP"]){
  assert.equal(trialPickupStatusAllowed(status,false),false);
  assert.equal(trialPickupStatusAllowed(status,true),true);
 }
});
