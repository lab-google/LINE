import assert from "node:assert/strict";
import test from "node:test";
import {clinicConsumesSeat,clinicRestoreProblem,clinicEditSlots} from "../saas/assets/queue-preview/clinic-capacity.js";
const row={number:"P003",unit:"第二診間",service_unit_id:"2",service_session_id:"2/20",day:"2026-12-20",party:7};
const slot={id:"2/20",unit_id:"2",date:row.day,capacity:12,booked:6,active:true};
test("completed and checked-in visits continue counting, cancellations and no-shows release seats",()=>{
 for(const s of ["CONFIRMED","CHECKED_IN","COMPLETED"])assert.ok(clinicConsumesSeat(s));
 for(const s of ["CANCELLED","NO_SHOW"])assert.ok(!clinicConsumesSeat(s));
});
test("reject excess; exact fit is allowed without borrowing other dates or rooms",()=>{
 assert.match(clinicRestoreProblem(row,[slot]),/第二診間.*剩 6 位.*7 位.*P003/);
 assert.equal(clinicRestoreProblem(row,[{...slot,booked:5}]),"");
 for(const attrs of [{id:"other"},{unit_id:"1"},{date:"2026-12-21"},{active:false},{capacity:null},{booked:null}]){
  assert.match(clinicRestoreProblem(row,[{...slot,...attrs}]),/無法確認.*未恢復/);
 }
});

const original={...row,status:"CONFIRMED",party:2};
const originalSlot={...slot,booked:12,start:"09:00",end:"17:00"};
const later={...originalSlot,id:"2/21",date:"2026-12-21",booked:11};
const now=Date.parse("2026-12-19T09:00:00+08:00");
test("clinic reschedule uses the original room and credits own seats only for the original session",()=>{
 assert.equal(clinicEditSlots(original,[originalSlot],row.day,now)[0]?.available,2);
 assert.equal(clinicEditSlots(original,[later],later.date,now)[0]?.available,1);
 assert.deepEqual(clinicEditSlots(original,[later,{...later,id:"1/21",unit_id:"1",booked:0}],later.date,now).map(x=>x.id),["2/21"]);
});
test("clinic reschedule excludes expired, inactive, duplicate or unverified sessions",()=>{
 assert.deepEqual(clinicEditSlots(original,[later],later.date,Date.parse("2026-12-21T01:00:00Z")),[]);
 for(const bad of [{...later,active:false},{...later,booked:"11"},{...later,capacity:null}])
  assert.deepEqual(clinicEditSlots(original,[bad],later.date,now),[]);
 assert.deepEqual(clinicEditSlots(original,[later,{...later}],later.date,now),[]);
});
