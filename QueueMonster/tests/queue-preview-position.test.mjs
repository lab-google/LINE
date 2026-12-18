import test from "node:test";
import assert from "node:assert/strict";
import {trialQueueAhead} from "../saas/assets/queue-preview/queue-position.js";
const ticket=(id,status,lane="A",extra={})=>({id,status,lane,...extra});
const inRoomA=row=>row.lane==="A";

test("waiting position adds same-lane service and only people waiting before the guest",()=>{
 const own=ticket("own","WAITING");
 const demo=[
  ticket("ahead","WAITING"),ticket("somebody held","HOLD"),ticket("somebody completed","COMPLETED"),
  ticket("somebody missed","PASSED"),ticket("somebody cancelled","CANCELLED"),
  ticket("hidden active","SERVING","A",{deleted_at:"2026-12-18"}),
  ticket("other lane wait","WAITING","B"),ticket("other lane call","CALLED","B"),
  own,ticket("behind","WAITING"),ticket("called directly","CALLED"),
  ticket("arrived","ARRIVED"),ticket("admitted","ADMITTED"),ticket("serving","SERVING")
 ];
 assert.equal(trialQueueAhead(own,demo,inRoomA),5);
 demo.find(row=>row.id==="called directly").status="COMPLETED";
 assert.equal(trialQueueAhead(own,demo,inRoomA),4);
 assert.equal(trialQueueAhead(ticket("behind","WAITING"),demo,inRoomA),5);
});

test("show zero when called or serving; not an apparent place for an ended, held, or unseen ticket",()=>{
 for(const status of ["CALLED","ARRIVED","ADMITTED","SERVING","WAITING"]){
  const own=ticket("mine",status);
  assert.equal(trialQueueAhead(own,[own],inRoomA),0);
 }
 for(const status of ["PASSED","HOLD","CANCELLED","COMPLETED"]){
  const own=ticket("mine",status);
  assert.equal(trialQueueAhead(own,[own],inRoomA),null);
 }
 const other=ticket("mine","WAITING","B");
 assert.equal(trialQueueAhead(other,[other],inRoomA),null);
});
