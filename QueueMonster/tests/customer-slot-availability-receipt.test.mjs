import {readFileSync} from "node:fs";import {test} from "node:test";import assert from "node:assert/strict";
const code=readFileSync(new URL("../saas/app/customer-booking.js",import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
function fixture(reply){
 let renders=0;
 const routeState={view:"customer",customerTab:"reserve",slug:"qa",day:"2026-12-21"};
 const bookingState={bookingChosenItems:["x"],chosenSlot:"09:00",bookingConfirmationKey:"pending",bookingParty:2,serviceSlotRequest:0};
 const f=new Function("routeState","bookingState","lineState","rpc","render",code+";return refreshServiceSlots")(
 routeState,bookingState,{lineLinkStatus:"linked"},reply,()=>renders++);
 return {routeState,bookingState,run:f,renders:()=>renders};
}
test("malformed availability preserves draft; only a legitimate empty reply clears it",async()=>{
 for(const reply of [null,{}, {slots:[null]},{slots:[{time:"24:30",available:2}]},{slots:[{time:"09:00",available:"0"}]},
                     {slots:[{time:"09:00",available:0},{time:"09:00",available:3}]}]){
  const f=fixture(async()=>reply);await f.run();
  assert.equal(f.bookingState.chosenSlot,"09:00");assert.equal(f.bookingState.bookingConfirmationKey,"pending");
  assert.equal(f.bookingState.serviceSlotPreview,null);assert.match(f.bookingState.serviceSlotError,/重新整理/);
 }
 const empty=fixture(async()=>({slots:[]}));await empty.run();
 assert.equal(empty.bookingState.chosenSlot,"");assert.equal(empty.bookingState.bookingConfirmationKey,"");
 const ok=fixture(async()=>({slots:[{time:"09:00",available:2}]}));await ok.run();
 assert.equal(ok.bookingState.chosenSlot,"09:00");assert.equal(ok.bookingState.bookingConfirmationKey,"pending");
});
test("late failure in another tab cannot set error or repaint",async()=>{
 let reject;const f=fixture(()=>new Promise((_,no)=>{reject=no;}));const p=f.run();
 f.routeState.customerTab="pickup";reject(Error("timeout"));await p;
 assert.equal(f.bookingState.serviceSlotError,"");assert.equal(f.renders(),1);
});
