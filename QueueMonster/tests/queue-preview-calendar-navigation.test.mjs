import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const preview=readFileSync(new URL("../saas/assets/queue-preview/main.js",import.meta.url),"utf8");
const calendar=readFileSync(new URL("../saas/app/booking-calendar.js",import.meta.url),"utf8");
const first=calendar.indexOf("function calendarShiftAnchor("),last=calendar.indexOf("export function bookingCalendarPanel",first);
const calendarShiftAnchor=runInNewContext(calendar.slice(first,last)+"calendarShiftAnchor");
const begin=preview.indexOf('if(act.startsWith("calendar-")'),end=preview.indexOf('  if(act==="staff-show-more"',begin);
assert.ok(begin>=0&&end>begin,"exercise the actual preview click branch");
const click=new Function("act","F","el","localStaff","$","today","render","calendarShiftAnchor",preview.slice(begin,end));
function navigate(calendarMode,calendarAnchor,act){
 const calendarState={calendarMode,calendarAnchor};
 let renders=0;
 click(act,{calendarState},{},new Set([act]),null,null,()=>{renders++},calendarShiftAnchor);
 assert.equal(renders,1);
 return calendarState.calendarAnchor;
}
test("trial calendar moves exactly one month even from the 31st",()=>{
 assert.equal(navigate("month","2028-01-31","calendar-next"),"2028-02-01");
 assert.equal(navigate("month","2028-03-31","calendar-prev"),"2028-02-01");
 assert.equal(navigate("month","2026-12-31","calendar-next"),"2027-01-01");
 assert.equal(navigate("month","2028-01-31","calendar-prev"),"2027-12-01");
});
test("trial preserves day and week shifts including leap day",()=>{
 assert.equal(navigate("day","2028-02-28","calendar-next"),"2028-02-29");
 assert.equal(navigate("week","2028-03-01","calendar-prev"),"2028-02-23");
});
