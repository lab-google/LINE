import {test} from "node:test";
import assert from "node:assert/strict";
import {staffBookingDraftPending,staffBookingFilterDraft,trackStaffBookingDraft} from "../saas/app/staff-booking-draft.js";
import {staffHistoryState} from "../saas/app/state/staffHistoryState.js";
import {authState} from "../saas/app/state/authState.js";
import {routeState} from "../saas/app/state/routeState.js";
import {staffState} from "../saas/app/state/staffState.js";

const initial={search:"已套用",date:"all",status:"all"};
const hint={hidden:true},doc={getElementById(){return hint}};
const track=(id,value)=>trackStaffBookingDraft({id:"staff-booking-"+id,value},doc);
const init=()=>{
 Object.assign(staffHistoryState,{bookingFilterDraft:null,bookingFilterPreviewScope:null,staffBookingSearch:initial.search,staffBookingDateFilter:initial.date,staffBookingStatusFilter:initial.status});
 Object.assign(routeState,{view:"staff",slug:"salon"});
 Object.assign(staffState,{staffTab:"bookings",staff:{role:"OWNER",tenant:{slug:"salon"}}});
 authState.session={user:{id:"staff-a"}};
};
test("unsaved inputs survive redraw without changing the applied search",()=>{
 init();
 track("search"," 新預約 ");track("date","today");track("status","CONFIRMED");
 assert.deepEqual(staffBookingFilterDraft(),{search:" 新預約 ",date:"today",status:"CONFIRMED"});
 assert.equal(staffHistoryState.staffBookingSearch,"已套用");
 assert.equal(hint.hidden,false);
 assert.equal(staffBookingDraftPending(),true);
 staffHistoryState.bookingFilterDraft=null;
 assert.deepEqual(staffBookingFilterDraft(),initial);
 assert.equal(staffBookingDraftPending(),false);
});
test("a draft is not shared across staff, roles, or a mismatched loaded shop",()=>{
 init();track("search","某位訪客");
 authState.session.user.id="staff-b";assert.deepEqual(staffBookingFilterDraft(),initial);
 authState.session.user.id="staff-a";staffState.staff.role="STAFF";assert.deepEqual(staffBookingFilterDraft(),initial);
 staffState.staff.role="OWNER";routeState.slug="clinic";assert.deepEqual(staffBookingFilterDraft(),initial);
 routeState.slug="salon";assert.equal(staffBookingFilterDraft().search,"某位訪客");
});
test("other form fields cannot update this draft; trimming no-op does not mark a pending filter",()=>{
 init();track("search","  已套用 ");track("not-a-filter","something else");
 assert.equal(staffBookingFilterDraft().search,"  已套用 ");
 assert.equal(hint.hidden,true);
 const values=staffHistoryState.bookingFilterDraft;
 authState.session=null;track("search","不應保存");assert.equal(staffHistoryState.bookingFilterDraft,values);
});
