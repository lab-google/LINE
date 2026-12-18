import assert from "node:assert/strict";
import test from "node:test";
import {salonCountsTowardCapacity,salonSlotRemaining} from "../saas/assets/queue-preview/salon-capacity.js";
const day="2026-12-19",time="09:00";
const row=(id,party,status="CONFIRMED",extras={})=>({id,party,status,day,time,...extras});

test("only active visible bookings in the same date and time consume demo capacity",()=>{
 const bookings=[row("a",2),row("b",3,"CANCELLED"),row("c",3,"NO_SHOW"),row("d",3,"COMPLETED"),
  row("e",3,"CONFIRMED",{deleted_at:"2026-12-18"}),row("f",3,"CONFIRMED",{day:"2026-12-20"}),row("g",3,"CONFIRMED",{time:"10:00"})];
 assert.equal(salonSlotRemaining(bookings,day,time),1);
 assert.equal(salonCountsTowardCapacity("CHECKED_IN"),true);
 assert.equal(salonCountsTowardCapacity("NO_SHOW"),false);
});

test("an occupied slot cannot be over-restored, and releasing the holder immediately reopens it",()=>{
 const original=row("old",3,"CANCELLED"), replacement=row("new",3);
 assert.equal(salonSlotRemaining([original,replacement],day,time,original.id),0);
 assert.equal(salonSlotRemaining([original,{...replacement,status:"CANCELLED"}],day,time,original.id),3);
});

test("an edit receives its own capacity back but not the other customer's",()=>{
 const a=row("a",1), b=row("b",2,"CHECKED_IN");
 assert.equal(salonSlotRemaining([a,b],day,time,a.id),1);
 assert.equal(salonSlotRemaining([a,b],day,time,b.id),2);
});
