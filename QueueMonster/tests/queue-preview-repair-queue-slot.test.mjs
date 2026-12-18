import test from "node:test";
import assert from "node:assert/strict";
import {trialRepairQueueConflict} from "../saas/assets/queue-preview/repair-queue-slot.js";

const old={id:"demo-14",number:"R014",name:"示範顧客",own:true,status:"CANCELLED"};
const next={id:"demo-15",number:"R015",name:"示範顧客",own:true,status:"WAITING"};
test("restoring an old number checks for another active ticket of the same trial identity",()=>{
 for(const status of ["WAITING","HOLD","CALLED","ARRIVED","ADMITTED","SERVING"]){
  assert.equal(trialRepairQueueConflict([old,next],old,status),next);
  const other={...next,status};
  assert.equal(trialRepairQueueConflict([old,other],old,"WAITING"),other);
 }
});
test("closing old, or correcting with no other active number, remains allowed",()=>{
 for(const status of ["CANCELLED","COMPLETED","PASSED"])
  assert.equal(trialRepairQueueConflict([old,next],old,status),null);
 assert.equal(trialRepairQueueConflict([old,{...next,status:"COMPLETED"}],old,"WAITING"),null);
 assert.equal(trialRepairQueueConflict([old,next],next,"CALLED"),null,"the same number is not a conflict");
});
test("hidden, outside-identity and history-only tickets do not consume an open slot",()=>{
 const other={...next,id:"other",own:false};
 assert.equal(trialRepairQueueConflict([old,{...next,deleted_at:"now"},other],old,"WAITING"),null);
 assert.equal(trialRepairQueueConflict([old,next],other,"WAITING"),null);
 assert.equal(trialRepairQueueConflict([old,next],{own:true},"WAITING"),next,"new issue uses the same rule");
});
