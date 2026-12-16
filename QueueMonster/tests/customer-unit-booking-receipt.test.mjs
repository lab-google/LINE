import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const path=new URL("../saas/app/actions/service-unit-actions.js",import.meta.url);
const source=readFileSync(path,"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const id="849d2003-3d6a-44c8-821a-c9bf6068adcd";
function fixture({before,after,receipt={id,status:"CONFIRMED",replayed:false}}={}){
 const routeState={slug:"shop-a",view:"customer",customerTab:"reserve"};
 const authState={session:{user:{id:"account-a"}}},lineState={lineLinkStatus:"linked"};
 const session={id:"window-a",name:"原場次"};
 const bookingState={bookingChosenItems:["course-a"]};
 const serviceUnitsState={unitConfirmKey:"confirmed-a",unitSessionChoice:session.id};
 const calls=[],messages=[];
 const env={routeState,authState,lineState,bookingState,serviceUnitsState,customerState:{customer:{booking_confirmation_required:false}},
  handleScheduleAction:async()=>false,selectedUnitSession:()=>session,unitSessionAvailable:()=>true,validBookingContact:()=>true,
  val:()=>"2",unitBookingFingerprint:(s,n)=>JSON.stringify([routeState.slug,s.id,n,bookingState.bookingChosenItems]),
  bookingRequestDetails:(time,party,items)=>({merchant:routeState.slug,time,party,items,name:"測試",phone:"0900000000"}),
  customerBookingRequestId:async()=>{before?.({routeState,authState,session});return "request-a"},
  rpc:async(name,p)=>{calls.push(["rpc",name,p.p_slug,p.p_session_id,p.p_request_id]);after?.({routeState,authState,session,bookingState,serviceUnitsState});return receipt},
  clearCustomerBookingRequest:i=>calls.push(["clear",i]),
  selectCustomerDetail:(_,i)=>{calls.push(["open",i]);return true},
  sendBookingReply:async i=>{calls.push(["notify",i]);return ""},unitNameForSession:()=>"診一",jsStatus:s=>s,
  act:async fn=>{try{messages.push(await fn())}catch(e){messages.push(e.message)}}};
 const submit=new Function(...Object.keys(env),source+"\nreturn handleServiceUnitActions;")(...Object.values(env));
 return {click:()=>submit(null,null,"unit-book-final",""),calls,messages,bookingState,serviceUnitsState};
}
test("shop, linked identity and selected window stay pinned during async request-key generation",async()=>{
 for(const before of [({routeState})=>routeState.slug="shop-b",({authState})=>authState.session.user.id="account-b",({session})=>session.id="window-b"]){
  const f=fixture({before});await f.click();assert.deepEqual(f.calls,[]);assert.match(f.messages[0],/重新確認/);
 }
});
test("late A receipt does not clear or open B's draft, or send a reply under B",async()=>{
 const f=fixture({after:({routeState,bookingState,serviceUnitsState})=>{routeState.slug="shop-b";bookingState.bookingChosenItems=["course-b"];serviceUnitsState.unitSessionChoice="window-b"}});
 await f.click();assert.deepEqual(f.calls,[["rpc","so_unit_book_once","shop-a","window-a","request-a"],["clear","request-a"]]);
 assert.deepEqual(f.bookingState.bookingChosenItems,["course-b"]);assert.equal(f.serviceUnitsState.unitSessionChoice,"window-b");
});
test("malformed or unknown-status receipt preserves the original retry id and draft",async()=>{
 for(const receipt of [{id:"invalid", status:"CONFIRMED"},{id},{id,status:"UNEXPECTED"}]){
  const f=fixture({receipt});await f.click();assert.deepEqual(f.calls,[["rpc","so_unit_book_once","shop-a","window-a","request-a"]]);
  assert.deepEqual(f.bookingState.bookingChosenItems,["course-a"]);assert.match(f.messages[0],/相同資料重試/);
 }
});
test("current confirmed result opens receipt and new-only notification; cancelled replay never claims confirmed",async()=>{
 const current=fixture();await current.click();assert.deepEqual(current.calls.slice(1),[["clear","request-a"],["open",id],["notify",id]]);
 for(const status of ["CONFIRMED","CANCELLED","COMPLETED"]){
  const replay=fixture({receipt:{id,status,replayed:true}});await replay.click();assert.deepEqual(replay.calls.slice(1),[["clear","request-a"],["open",id]]);
  if(status!=="CONFIRMED")assert.match(replay.messages[0],/最新狀態/);
 }
});
