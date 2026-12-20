import assert from "node:assert/strict";
import test from "node:test";
import {trialPickupHistoryLookup as lookup} from "../saas/assets/queue-preview/pickup-history-lookup.js";

const rows=[
 {number:"B003",status:"PICKED_UP",customer_phone:"0912345678"},
 {number:"B004",status:"READY",customer_phone:"0912345678"},
 {number:"B005",status:"REJECTED",customer_phone:"0912345678"},
 {number:"B006",status:"CANCELLED",customer_phone:"0912345678"},
];
test("trial receipt number is exact, case-insensitive, and composed with the existing status filter",()=>{
 const wanted=lookup(rows,"closed","b004"," b005 ");
 assert.equal(wanted.data.total,1);
 assert.deepEqual(wanted.data.orders.map(row=>row.number),["B005"]);
 assert.deepEqual(wanted.search,{draft:"b004",number:"B005",invalid:false});
 assert.equal(lookup(rows,"closed","B004","B004").data.total,0);
 assert.equal(lookup(rows,"active","B004","B004").data.total,1);
 assert.deepEqual(lookup(rows,"closed","","").data.orders.map(row=>row.number),["B003","B005","B006"]);
});
test("partial number and contact information do not match; an unhanded order cannot be synthesized",()=>{
 for(const query of ["B00","0912345678","B003 x","B".padEnd(13,"0")]){
  const result=lookup(rows,"all",query,query);
  assert.equal(result.search.invalid,true);
  assert.equal(result.data.total,0);
 }
 const absent=lookup(rows,"all","B007","B007");
 assert.equal(absent.search.invalid,false);
 assert.deepEqual(absent.data.orders,[]);
});
