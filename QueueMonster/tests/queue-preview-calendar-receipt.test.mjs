import assert from "node:assert/strict";
import test from "node:test";
import {trialBookingCalendar} from "../saas/assets/queue-preview/calendar-receipt.js";

const day="2026-12-19",prev="2026-12-18",period={days:[prev,day]};
const make=(id,status,party,fields={})=>({id,status,party,day,time:"09:00",created_at:"2026-12-18T13:12:00Z",...fields});

test("calendar detail keeps terminal rows but counts attendees only in two live states",()=>{
 const rows=[make("a","CONFIRMED",2),make("b","CHECKED_IN",1),make("c","COMPLETED",4),make("d","CANCELLED",3),
  make("e","NO_SHOW",6),make("hidden","CONFIRMED",7,{deleted_at:"2026-12-18"}),make("later","CONFIRMED",6,{day:"2026-12-20"})];
 const result=trialBookingCalendar(rows,period,"ALL");
 assert.equal(result.total,5);
 assert.deepEqual(result.items.map(x=>x.id),["a","b","c","d","e"]);
 assert.deepEqual(result.daily,[{day,total:5,booked_people:3,confirmed:1,checked_in:1,completed:1,cancelled:1,no_show:1}]);
});

test("cancellation-only and empty responses do not borrow a headcount from another filter",()=>{
 const rows=[make("p","CANCELLED",3),make("q","CONFIRMED",2,{day:"2026-12-18"})];
 assert.deepEqual(trialBookingCalendar(rows,period,"CANCELLED").daily,
  [{day,total:1,booked_people:0,confirmed:0,checked_in:0,completed:0,cancelled:1,no_show:0}]);
 assert.deepEqual(trialBookingCalendar(rows,period,"NO_SHOW"),{daily:[],items:[],total:0,has_more:false});
});

test("summary days and detail rows are both chronological and built from the same filtered rows",()=>{
 const rows=[make("later","CONFIRMED",1,{time:"16:00"}),make("morning","CONFIRMED",2),make("prev","CONFIRMED",1,{day:prev})];
 const result=trialBookingCalendar(rows,period,"CONFIRMED");
 assert.deepEqual(result.daily.map(r=>[r.day,r.total,r.booked_people]),[[prev,1,1],[day,2,3]]);
 assert.deepEqual(result.items.map(r=>r.id),["prev","morning","later"]);
});


test("one room scopes the same-date list and people before aggregation",()=>{
 const rows=[make("P003","CONFIRMED",2,{service_unit_id:"unit2"}),
  make("P004","CONFIRMED",3,{service_unit_id:"unit1"}),
  make("P005","COMPLETED",6,{service_unit_id:"unit2"}),
  make("P006","CONFIRMED",7,{unit:"第二診間"})];
 const result=trialBookingCalendar(rows,period,"ALL","unit2");
 assert.deepEqual(result.items.map(row=>row.id),["P003","P005"]);
 assert.equal(result.total,2);
 assert.equal(result.daily[0].booked_people,2);
 assert.deepEqual(trialBookingCalendar(rows,period,"COMPLETED","unit1").items,[]);
 assert.equal(trialBookingCalendar(rows,period,"CONFIRMED","unit1").daily[0].booked_people,3);
 assert.equal(trialBookingCalendar(rows,period,"ALL").total,4);
});
