import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {runInNewContext} from "node:vm";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const app=readFileSync(path.join(root,"saas/app/staff-history.js"),"utf8");
const actions=readFileSync(path.join(root,"saas/app/actions/staff-calendar.js"),"utf8");
const screen=readFileSync(path.join(root,"saas/app/staff/bookings.js"),"utf8");

test("staff booking filters respect merchant-scoped returned records and exact status/date",()=>{
 const m=app.match(/function staffBookingMatches\(record,[\s\S]*?\n\}/);
 assert.ok(m,"missing pure staff booking filter");
 const filter=runInNewContext(m[0]+"\n staffBookingMatches;",{Date});
 const today="2026-11-04";
 const reservation={day:"2026-11-05",time:"14:30",name:"小王",number:"美2",status:"CONFIRMED",
   selected_items:[{name:"剪髮"}]};
 assert.equal(filter(reservation,"小王","all","all",today),true);
 assert.equal(filter(reservation,"剪髮","all","all",today),true);
 assert.equal(filter(reservation,"美2","all","all",today),true);
 assert.equal(filter(reservation,"未知","all","all",today),false);
 assert.equal(filter(reservation,"","today","all",today),false);
 assert.equal(filter(reservation,"","tomorrow","all",today),true);
 assert.equal(filter(reservation,"","next7","CONFIRMED",today),true);
 assert.equal(filter(reservation,"","next7","CANCELLED",today),false);
 assert.equal(filter({...reservation,day:"2026-11-12"},"","next7","all",today),false);
});

test("staff active-panel exports share the same service unit and applied receipt filters",()=>{
 const start=app.indexOf("export function staffBookingMatches("),end=app.indexOf("export function historyCsvContent(");
 const code=app.slice(start,end).replaceAll("export ","");
 const staffHistoryState={staffBookingSearch:"",staffBookingDateFilter:"today",staffBookingStatusFilter:"all"};
 const bookingState={bookingUnitFilter:"room-a"};
 const serviceUnitsState={unitEnabled:()=>true};
 const {staffBookingPanelMatches,staffBookingFiltersUnapplied,readStaffBookingFilters,safeHistoryCsvCell}=
   runInNewContext(code+"\n({staffBookingPanelMatches,staffBookingFiltersUnapplied,readStaffBookingFilters,safeHistoryCsvCell});",{
     staffHistoryState,bookingState,serviceUnitsState,taipei:()=>"2026-12-15",Date});
 const record={day:"2026-12-15",service_unit_id:"room-a",status:"CONFIRMED"};
 assert(staffBookingPanelMatches(record));
 assert(!staffBookingPanelMatches({...record,service_unit_id:"room-b"}));
 assert(!staffBookingPanelMatches({...record,day:"2026-12-14"}));
 assert(!staffBookingFiltersUnapplied({search:"",date:"today",status:"all"}));
 assert(staffBookingFiltersUnapplied(readStaffBookingFilters(id=>id==="staff-booking-search"?"甲":"")));
 assert.equal(safeHistoryCsvCell("=1+2"),"\"'=1+2\"");
 assert.match(actions,/if\(a==="export-bookings"\)/);
 assert.match(actions,/!\["OWNER","MANAGER","PLATFORM"\]\.includes\(staffState.staff\?\.role\)/);
 assert.match(actions,/\.filter\(staffBookingPanelMatches\)/);
 assert.match(screen,/\.filter\(staffBookingPanelMatches\)/);
 assert.match(actions,/type:"text\/csv;charset=utf-8"/);
 assert.match(screen,/目前已載入的資料/);
 assert.match(screen,/其餘請使用「完整預約歷史」/);
});
