import assert from "node:assert/strict";
import test from "node:test";
import {trialPickupRestoreBlocked,trialPickupSlotUsage,trialScheduledPickupSlots} from "../saas/assets/queue-preview/pickup-availability.js";

const available=[{time:"09:00",left:10},{time:"10:00",left:10},{time:"11:00",left:0}];
test("a Taiwan closing day has no scheduled slot; the next day's business hours still appear",()=>{
 const now=Date.parse("2026-12-18T12:12:00Z");
 assert.deepEqual(trialScheduledPickupSlots(available,"2026-12-18",now),[]);
 assert.deepEqual(trialScheduledPickupSlots(available,"2026-12-19",now),available.slice(0,2));
});
test("the exact cutoff excludes only the elapsed slot, independent of browser timezone",()=>{
 const now=Date.parse("2026-12-18T01:00:00Z");
 assert.deepEqual(trialScheduledPickupSlots(available,"2026-12-18",now-1),available.slice(0,2));
 assert.deepEqual(trialScheduledPickupSlots(available,"2026-12-18",now),[available[1]]);
});
test("invalid or empty civil dates cannot silently roll into another day",()=>{
 for(const date of ["",undefined,"2027-02-29","2027-4-01","2027-04-31"])
  assert.deepEqual(trialScheduledPickupSlots(available,date,Date.parse("2026-12-18T01:00:00Z")),[]);
 assert.deepEqual(trialScheduledPickupSlots(available,"2028-02-29",Date.parse("2026-12-18T01:00:00Z")),available.slice(0,2));
});

test("slot capacity counts bookings, including new and picked up, and excludes cancellations, rejections and immediate orders",()=>{
 const day="2026-12-19",at=day+" 09:00",now=Date.parse(day+"T00:00:00Z");
 const order=(status,pickup_at=at,scheduled=true)=>({status,pickup_at,scheduled,items:[{qty:8}]});
 const usage=trialPickupSlotUsage([order("NEW"),order("PICKED_UP"),order("CANCELLED"),order("REJECTED"),order("NEW",at,false),order("ACCEPTED","2026-12-20 09:00")]);
 assert.deepEqual(usage,{[at]:2,"2026-12-20 09:00":1});
 assert.equal(trialScheduledPickupSlots(available,day,now,usage)[0].left,8);
 const full={[at]:10};
 assert.deepEqual(trialScheduledPickupSlots(available,day,now,full),[available[1]]);
 assert.equal(trialPickupRestoreBlocked(available,full,order("CANCELLED"),"NEW",now),true);
 assert.equal(trialPickupRestoreBlocked(available,full,order("CANCELLED"),"NEW",now+3600000),false);
 assert.equal(trialPickupRestoreBlocked(available,{[at]:9},order("REJECTED"),"ACCEPTED",now),false);
 assert.equal(trialPickupRestoreBlocked(available,full,order("CANCELLED"),"REJECTED",now),false);
 assert.equal(trialPickupRestoreBlocked(available,full,order("NEW"),"ACCEPTED",now),false);
});
