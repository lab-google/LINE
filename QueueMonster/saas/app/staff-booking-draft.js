import {historyBookingScope} from "./history-booking-filters.js";
import {routeState} from "./state/routeState.js";
import {staffState} from "./state/staffState.js";
import {staffHistoryState} from "./state/staffHistoryState.js";

const fields=new Map([["staff-booking-search","search"],["staff-booking-date","date"],["staff-booking-status","status"]]);
const applied=()=>({search:staffHistoryState.staffBookingSearch||"",date:staffHistoryState.staffBookingDateFilter||"all",status:staffHistoryState.staffBookingStatusFilter||"all"});
function scope(){
 if(routeState.view!=="staff"||staffState.staffTab!=="bookings"||!routeState.slug||staffState.staff?.tenant?.slug!==routeState.slug)return "";
 // The isolated demo has no signed-in operator and opts in from its own adapter only.
 return staffHistoryState.bookingFilterPreviewScope===routeState.slug?routeState.slug:historyBookingScope();
}
export function staffBookingFilterDraft(){
 const key=scope(),draft=staffHistoryState.bookingFilterDraft;
 return key&&draft?.key===key?draft.values:applied();
}
export function staffBookingDraftPending(values=staffBookingFilterDraft()){
 const previous=applied();
 return values.search.trim()!==previous.search||values.date!==previous.date||values.status!==previous.status;
}
export function trackStaffBookingDraft(el,doc=document){
 const field=fields.get(el?.id),key=field&&scope();
 if(!key)return;
 const values={...staffBookingFilterDraft(),[field]:el.value.slice(0,100)};
 staffHistoryState.bookingFilterDraft={key,values};
 const hint=doc.getElementById("staff-booking-filter-draft");
 if(hint)hint.hidden=!staffBookingDraftPending(values);
}
