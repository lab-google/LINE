import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const path="../saas/app/actions/booking-record-actions.js";
const src=readFileSync(new URL(path,import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace("export async function","async function");
function fixture(result,{status="CONFIRMED",switchAt="",sameStore=false,detailStore="",onlyDetail=false,listStore="demo-a"}={}){
 const route={slug:"demo-a"}, auth={session:{user:{id:"acct-a"}}};
 const state={editingBookingId:"a",manageKind:"reservation",manageItem:"a"};
 const records={customer:{tenant:{slug:listStore},my_reservations:onlyDetail?[]:[{id:"a",status}]}};
 const cross={customerActivity:{reservations:detailStore?[{id:"a",status:"CONFIRMED",slug:detailStore}]:[]}};
 const events=[];
 const hop=()=>{if(!sameStore){route.slug="demo-b";auth.session.user.id="acct-b";}state.editingBookingId="b";state.manageItem="b";};
 const action=new Function("routeState","authState","bookingState","customerState","crossStoreState","confirm","act","rpc","finishManageLink","sendLineNotice","customerNoticeSuffix",src+"\nreturn handleBookingRecordActions;")(
  route,auth,state,records,cross,()=>true,async work=>{try{events.push(["feedback",await work()]);}catch(e){events.push(["error",e.message]);}},
  async (...args)=>{events.push(args);if(switchAt==="receipt")hop();if(result instanceof Error)throw result;return result;},
  ()=>events.push(["finish"]),async (...args)=>{events.push(args);if(switchAt==="notice")hop();return "";},()=> "");
 return {state,events,run:()=>action(null,null,"cancel-my-book","a")};
}
for(const [name,receipt] of Object.entries({empty:null,other:{id:"b",status:"CANCELLED"},wrongStatus:{id:"a",status:"CONFIRMED"}})){
 test("unconfirmed receipt: "+name,async()=>{const f=fixture(receipt);await f.run();assert.deepEqual(f.events.map(x=>x[0]),["so_cancel_booking","error"]);assert.match(f.events[1][1],/不要直接重送/);assert.equal(f.state.editingBookingId,"a");});
}
const confirmed={id:"a",status:"CANCELLED"};
test("valid receipt calls original notification once",async()=>{const f=fixture(confirmed);await f.run();assert.deepEqual(f.events,[["so_cancel_booking",{p_id:"a"}],["finish"],["notify-reservation-cancel",{reservationId:"a"}],["feedback","預約已取消"]]);});
test("late A receipt cannot finish B route, notify, or show success",async()=>{const f=fixture(confirmed,{switchAt:"receipt"});await f.run();assert.deepEqual(f.events.map(x=>x[0]),["so_cancel_booking","error"]);assert.equal(f.state.editingBookingId,"b");assert.equal(f.state.manageItem,"b");});
test("same-store switch to B preserves B's edit/link and keeps notification bound to A",async()=>{const f=fixture(confirmed,{switchAt:"receipt",sameStore:true});await f.run();assert.deepEqual(f.events.map(x=>x[0]),["so_cancel_booking","notify-reservation-cancel","feedback"]);assert.equal(f.state.editingBookingId,"b");assert.equal(f.state.manageItem,"b");});
test("switch during notification suppresses success on B",async()=>{const f=fixture(confirmed,{switchAt:"notice"});await f.run();assert.equal(f.events.at(-1)[0],"error");assert.equal(f.state.manageItem,"b");});
test("already ended record makes no cancellation request",async()=>{const f=fixture(confirmed,{status:"CANCELLED"});await f.run();assert.deepEqual(f.events,[]);});

test("verified detail without the personal list remains cancellable only for the current shop",async()=>{
 const own=fixture(confirmed,{detailStore:"demo-a",onlyDetail:true});await own.run();
 assert.equal(own.events[0][0],"so_cancel_booking");
 const foreign=fixture(confirmed,{detailStore:"demo-b",onlyDetail:true});await foreign.run();
 assert.deepEqual(foreign.events,[]);
 const fresher=fixture(confirmed,{detailStore:"demo-a",status:"CANCELLED"});await fresher.run();
 assert.deepEqual(fresher.events,[]);
});

test("lost cancellation response is not a confirmed failure and does not retry",async()=>{
 const f=fixture(new Error("connection dropped"));await f.run();
 assert.deepEqual(f.events.map(x=>x[0]),["so_cancel_booking","error"]);
 assert.match(f.events[1][1],/重新查閱預約狀態，不要直接重送/);
 assert.equal(f.state.editingBookingId,"a");
});
test("stale personal list from another shop cannot start cancellation",async()=>{
 const f=fixture(confirmed,{listStore:"demo-b"});await f.run();
 assert.deepEqual(f.events,[]);
});
