import test from "node:test";
import assert from "node:assert/strict";
import {pickupCancellation as cancel} from "../saas/app/pickup-cancel-window.js";
const now=Date.parse("2024-02-29T00:00:01Z");
test("pickup cancellation requires an exact zoned timestamp and real date",()=>{
 for(const created_at of ["2024-02-29T00:00:00","2024-02-30T00:00:00Z","2024-02-29","2024-02-28T24:00:00Z"])
   assert.equal(cancel({status:"NEW",created_at},now).remaining,0);
 for(const created_at of ["2024-02-29T00:00:00Z","2024-02-29T08:00:00.000001+08:00"]){
   assert.equal(cancel({status:"NEW",created_at},now).remaining,14);
   assert.equal(cancel({status:"NEW",created_at},now+13999).remaining,1);
   assert.equal(cancel({status:"NEW",created_at},now+14000).remaining,0);
 }
});
