import test from "node:test";
import assert from "node:assert/strict";
import {trialClinicQueueStatusAllowed,trialClinicQueueTransition} from "../saas/assets/queue-preview/clinic-booking-queue.js";

const booking=(status,extra={})=>({id:"P001",status,...extra});
const linked=(status,extra={})=>({id:"C1-16",source:"RESERVATION",reservation_id:"P001",status,...extra});

test("only a visible checked-in booking gets its first ticket; repeats do not duplicate",()=>{
 assert.deepEqual(trialClinicQueueTransition(booking("CHECKED_IN"),[]),{kind:"issue"});
 assert.deepEqual(trialClinicQueueTransition(booking("CHECKED_IN"),[linked("WAITING")]),{kind:"none"});
 assert.deepEqual(trialClinicQueueTransition(booking("CHECKED_IN",{deleted_at:"now"}),[]),{kind:"none"});
 assert.deepEqual(trialClinicQueueTransition(booking("NO_SHOW"),[]),{kind:"none"});
});

test("withdraw no-show, cancellation, reverted or hidden booking from all live stages",()=>{
 for(const status of ["WAITING","HOLD","CALLED","PASSED"]){
  const ticket=linked(status);
  for(const b of [booking("NO_SHOW"),booking("CANCELLED"),booking("CONFIRMED"),booking("CHECKED_IN",{deleted_at:"now"})]){
   assert.deepEqual(trialClinicQueueTransition(b,[ticket]),{kind:"close",ticket,status:"CANCELLED",withdrawn:true});
   assert.equal(ticket.status,status);
  }
 }
});

test("a completed booking also closes its own live ticket without making it re-openable",()=>{
 const ticket=linked("CALLED");
 assert.deepEqual(trialClinicQueueTransition(booking("COMPLETED"),[ticket]),{kind:"close",ticket,status:"COMPLETED",withdrawn:false});
 assert.deepEqual(trialClinicQueueTransition(booking("CHECKED_IN"),[linked("COMPLETED")]),{kind:"none"});
});

test("recheck only recovers cancellation caused by that booking, not independent closure or hidden ticket",()=>{
 const withdrawn=linked("CANCELLED",{withdrawn_by_booking:true});
 assert.deepEqual(trialClinicQueueTransition(booking("CHECKED_IN"),[withdrawn]),{kind:"restore",ticket:withdrawn,status:"WAITING",withdrawn:false});
 for(const ticket of [linked("CANCELLED"),{...withdrawn,deleted_at:"now"}])
  assert.deepEqual(trialClinicQueueTransition(booking("CHECKED_IN"),[ticket]),{kind:"none"});
});

test("terminal booking cannot be bypassed through ticket controls; separate lanes and walk-ins stay independent",()=>{
 const walkIn=linked("WAITING",{source:"WALK_IN"});
 const another=linked("WAITING",{reservation_id:"P002"});
 assert.deepEqual(trialClinicQueueTransition(booking("NO_SHOW"),[walkIn,another]),{kind:"none"});
 for(const active of ["WAITING","HOLD","CALLED","PASSED"]){
  assert.equal(trialClinicQueueStatusAllowed(linked("CANCELLED"),active,[booking("NO_SHOW")]),false);
  assert.equal(trialClinicQueueStatusAllowed(linked("CANCELLED"),active,[booking("CHECKED_IN",{deleted_at:"now"})]),false);
  assert.equal(trialClinicQueueStatusAllowed(linked("CANCELLED"),active,[booking("CHECKED_IN")]),true);
 }
 assert.equal(trialClinicQueueStatusAllowed(walkIn,"CALLED",[booking("NO_SHOW")]),true);
});
