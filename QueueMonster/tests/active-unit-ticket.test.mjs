import assert from "node:assert/strict";
import test from "node:test";
import {existingUnitTicket} from "../saas/app/active-unit-ticket.js";
const base={id:"one",number:"C1-16",status:"WAITING",session_id:"u1"};
test("return only the chosen session's active ticket in either client shape",()=>{
 for(const status of ["WAITING","HOLD","CALLED","ARRIVED","ADMITTED","SERVING"]){
  assert.equal(existingUnitTicket([{...base,session_id:"u2",id:"other"},{...base,status}],"u1")?.id,"one");
  assert.equal(existingUnitTicket([{...base,status,session_id:undefined,service_session_id:"u1"}],"u1")?.id,"one");
 }
});
test("closed, missing, deleted and other-room records cannot block a fresh ticket",()=>{
 for(const over of [{status:"PASSED"},{status:"CANCELLED"},{status:"COMPLETED"},{id:""},{number:""},{deleted_at:"now"},{session_id:"u2"}])
  assert.equal(existingUnitTicket([{...base,...over}],"u1"),null);
 assert.equal(existingUnitTicket([base],""),null);assert.equal(existingUnitTicket(null,"u1"),null);
});
