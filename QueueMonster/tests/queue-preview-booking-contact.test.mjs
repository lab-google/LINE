import {test} from "node:test";
import assert from "node:assert/strict";
import {trialContactBooking,trialContactFields,trialContactChanged} from "../saas/assets/queue-preview/booking-contact.js";

const candidate={id:"booking",own:true,status:"CONFIRMED"};
const view={detailId:"booking",detailKind:"reservation",customerTab:"detail"};
test("only the customer's currently visible confirmed appointment can be edited",()=>{
 assert.equal(trialContactBooking([candidate],view,"booking"),candidate);
 for(const b of [{...candidate,own:false},{...candidate,deleted_at:"now"},{...candidate,status:"CANCELLED"},{...candidate,status:"CHECKED_IN"}])
  assert.equal(trialContactBooking([b],view,"booking"),null);
 for(const v of [{...view,detailId:"other"},{...view,detailKind:"order"},{...view,customerTab:"reserve"}])
  assert.equal(trialContactBooking([candidate],v,"booking"),null);
 assert.equal(trialContactBooking([candidate],view,"other"),null);
});
test("the contact payload only provides normalized name and mobile, not appointment fields",()=>{
 const normalize=v=>v==="+886 987-654-321"?"0987654321":v;
 assert.deepEqual(trialContactFields(" 月光聯絡 ","+886 987-654-321",normalize),{name:"月光聯絡",phone:"0987654321"});
 for(const name of ["","A\nB","X".repeat(81),null])assert.equal(trialContactFields(name,"0987654321",normalize),null);
 for(const phone of ["0912","0223456789","0987654321 x3",null])assert.equal(trialContactFields("月光聯絡",phone,normalize),null);
});

test("formatting the same verified phone or name does not represent a contact change",()=>{
 const prior={name:"月光聯絡",phone:"0912345678"};
 const normalize=v=>v==="+886 912-345-678"?"0912345678":v;
 assert.equal(trialContactChanged(prior,trialContactFields(" 月光聯絡 ", "+886 912-345-678",normalize)),false);
 assert.equal(trialContactChanged(prior,trialContactFields("月光聯絡","0987654321",normalize)),true);
 assert.equal(trialContactChanged(prior,trialContactFields("另一個有效姓名","0912345678",normalize)),true);
 assert.equal(trialContactChanged(prior,trialContactFields("月光聯絡","0912",normalize)),false);
});
