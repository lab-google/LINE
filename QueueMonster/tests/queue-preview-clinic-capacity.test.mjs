import assert from "node:assert/strict";
import test from "node:test";
import {clinicConsumesSeat,clinicRestoreProblem} from "../saas/assets/queue-preview/clinic-capacity.js";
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
