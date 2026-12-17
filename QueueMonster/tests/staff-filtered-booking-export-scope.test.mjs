import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import test from "node:test";

const source=readFileSync(new URL("../saas/app/actions/staff-calendar.js",import.meta.url),"utf8");
const handler=source.slice(source.indexOf("export async function handleStaffCalendar")).replace("export async","async");
async function exercise({route="current",loaded=route,role="OWNER",unapplied=false}={}){
 const messages=[],files=[];
 let blob;
 const context={routeState:{view:"staff",slug:route},staffState:{staffTab:"bookings",
  staff:{role,tenant:loaded?{slug:loaded}:null,pending_reservations:[{number:"B023"}]}},
  showActionFeedback:(...args)=>messages.push(args),staffBookingFiltersUnapplied:()=>unapplied,
  readStaffBookingFilters:()=>({}),val:()=>"",staffBookingPanelMatches:()=>true,
  safeHistoryCsvCell:x=>x??"",jsStatus:()=>"",formatTaipeiCreated:()=>"",taipei:()=>"2026-12-18",
  Blob,URL:{createObjectURL(x){blob=x;return "blob:fixture";},revokeObjectURL(){}},
  document:{body:{append(){}},createElement:()=>({click(){files.push(this.download);},remove(){}})},setTimeout:()=>{}};
 await vm.runInNewContext(handler+'\nhandleStaffCalendar(null,null,"export-bookings");',context);
 return {messages,files,content:await blob?.text()};
}
test("recent export waits for data from the active shop",async()=>{
 for(const state of [{loaded:"previous"},{loaded:""},{route:"",loaded:"previous"}]){
  const r=await exercise(state);
  assert.equal(r.files.length,0);assert.match(r.messages[0][0],/目前門市/);
 }
});
test("same-store CSV and prior role/filter gates stay intact",async()=>{
 const r=await exercise();
 assert.deepEqual(r.files,["LINE_booking_current_2026-12-18.csv"]);assert.match(r.content,/B023/);
 for(const state of [{role:"STAFF"},{unapplied:true}])assert.equal((await exercise(state)).files.length,0);
});
