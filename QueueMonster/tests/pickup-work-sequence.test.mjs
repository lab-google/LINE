import {test} from "node:test";
import assert from "node:assert/strict";
import {pickupWorkSequence} from "../saas/app/pickup-work-sequence.js";

test("service list and pickup display use promised Taipei date and time, not creation order",()=>{
 const rows=[{id:"late",pickup_at:"2026-12-19 14:00"},{id:"tomorrow",pickup_at:"2026-12-20 08:00"},{id:"early",pickup_at:"2026-12-19 09:00"}];
 assert.deepEqual(pickupWorkSequence(rows).map(r=>r.id),["early","late","tomorrow"]);
 assert.deepEqual(rows.map(r=>r.id),["late","tomorrow","early"]);
});
test("the kitchen prioritizes prep time, then pickup time and preserves stable equal times",()=>{
 const rows=[{id:"same-first",pickup_at:"2026-12-19 10:00",prepare_at:"2026-12-19 08:00"},
  {id:"same-second",pickup_at:"2026-12-19 10:00",prepare_at:"2026-12-19 08:00"},
  {id:"later-start",pickup_at:"2026-12-19 09:00",prepare_at:"2026-12-19 08:45"},
  {id:"earlier-pickup",pickup_at:"2026-12-19 08:30",prepare_at:"2026-12-19 08:00"}];
 assert.deepEqual(pickupWorkSequence(rows,true).map(r=>r.id),["earlier-pickup","same-first","same-second","later-start"]);
});
test("unknown preparation uses promised pickup; missing dates remain below known times",()=>{
 const rows=[{id:"unknown",pickup_at:"—",prepare_at:"not a time"},{id:"later",pickup_at:"2026-12-19 12:00",prepare_at:"2026-12-19 11:50"},{id:"early",pickup_at:"2026-12-19 09:00"}];
 assert.deepEqual(pickupWorkSequence(rows,true).map(r=>r.id),["early","later","unknown"]);
});

test("impossible calendar dates and wall times cannot be silently normalized into priority",()=>{
 const rows=[{id:"impossible-date",pickup_at:"2026-02-30 01:00"},
  {id:"impossible-time",pickup_at:"2026-02-27 24:00"},
  {id:"valid",pickup_at:"2026-03-08 09:00"},
  {id:"valid-leap-day",pickup_at:"2028-02-29 08:00"}];
 assert.deepEqual(pickupWorkSequence(rows).map(r=>r.id),["valid","valid-leap-day","impossible-date","impossible-time"]);
});
