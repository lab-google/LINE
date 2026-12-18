import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../saas/"+p,import.meta.url),"utf8");
const coordinator=read("assets/queue-preview/main.js");
const shared=read("app/customer-booking.js");
const f=shared.split("\n").find(l=>l.startsWith("export function normalizeBookingPhone"));
const normalize=new Function(f.replace(/^export /,"")+";return normalizeBookingPhone")();
const a=coordinator.indexOf(' if(action==="create-booking")'),b=coordinator.indexOf(' if(action==="edit-salon-booking")',a);
assert.ok(a>=0&&b>a);
const run=new Function("normalizeBookingPhone","scene","el","F","today","save","render","bookingEditPartyFits","Date",
 'let bookingSeq=3,bookings=[],detailKind,detailId,customerTab;const action="create-booking";function submit(){'+
 coordinator.slice(a,b)+'};submit();return bookings');
const day="2028-02-14",session="unit1-"+day,unit={id:session,date:day,start:"09:00",booked:0,capacity:12};
function submit(scene,phone,overrides={},occupied=0){
 const fields={phone,day,session,name:"示範顧客",time:"14:00",party:1,items:[],...overrides};
 let saves=0;
 const bookings=run(normalize,scene,fields,{unitSessions:()=>[{...unit,booked:occupied}],newBooking:p=>p,
 salonSlots:()=>[{time:"14:00",available:12-occupied}],salonItems:[]},()=>day,()=>saves++,()=>{},(slot,count)=>slot?.available>=count,
 {parse:Date.parse,now:()=>Date.parse(day+"T00:30:00+08:00")});
 return {bookings,saves};
}
test("reviewed international and dashed Taiwan phones produce one normalized clinic and salon reservation",()=>{
 for(const scene of ["clinic","salon"])for(const value of ["+886 912-345-678","0912-345-678","0912345678"]){
  const {bookings,saves}=submit(scene,value);
  assert.equal(saves,1,scene+":"+value);assert.equal(bookings.length,1);assert.equal(bookings[0].phone,"0912345678");
 }
});
test("phone normalization never overrides invalid contact, insufficient capacity, or wrong session",()=>{
 for(const scene of ["clinic","salon"]){
  for(const value of ["","912345678","+886 212-345-678","0912-345-678 ext 2"])
   assert.deepEqual(submit(scene,value),{bookings:[],saves:0});
  assert.deepEqual(submit(scene,"+886 912-345-678",{party:2},11),{bookings:[],saves:0});
 }
 assert.deepEqual(submit("clinic","0912-345-678",{session:"unit2-"+day}),{bookings:[],saves:0});
});
