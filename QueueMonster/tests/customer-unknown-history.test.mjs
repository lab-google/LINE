import test from "node:test";
import assert from "node:assert/strict";
import {matchesCustomerScope as matches} from "../saas/app/customer-service-status.js";
test("customer history only includes known concluded service states",()=>{
 for(const [kind,live,ended] of [["order","READY","PICKED_UP"],["booking","CHECKED_IN","COMPLETED"],["ticket","CALLED","PASSED"]]){
   for(const unknown of [null,"","FUTURE_SERVICE_STATE"]){
     assert.equal(matches("all",kind,unknown),true);
     assert.equal(matches("active",kind,unknown),false);
     assert.equal(matches("history",kind,unknown),false);
   }
   assert.equal(matches("active",kind,live),true);
   assert.equal(matches("history",kind,live),false);
   assert.equal(matches("history",kind,ended),true);
 }
});
