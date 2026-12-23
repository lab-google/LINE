import {leaveCalendarDesk} from "./calendar-desk.js";
import {bookingState} from "./state/bookingState.js";
import {crossStoreState} from "./state/crossStoreState.js";
import {customerState} from "./state/customerState.js";
import {feedbackState} from "./state/feedbackState.js";
import {queueState} from "./state/queueState.js";
import {routeState} from "./state/routeState.js";
import {serviceUnitsState} from "./state/serviceUnitsState.js";
import {staffHistoryState} from "./state/staffHistoryState.js";
import {staffState} from "./state/staffState.js";
import {staffViewState} from "./state/staffViewState.js";
import {isStaffListKey} from "./staff-list.js";
import {handleAccountPlatform} from "./actions/account-platform.js";
import {handleMerchantSettings} from "./actions/merchant-settings.js";
import {handleStaffCalendar} from "./actions/staff-calendar.js";
import {handleQueueSettings} from "./actions/queue-settings.js";
import {handleServiceUnitActions} from "./actions/service-unit-actions.js";
import {handleMerchantAdmin} from "./actions/merchant-admin.js";
import {handleBookingSubmit} from "./actions/booking-submit.js";
import {handleBookingRecordActions} from "./actions/booking-record-actions.js";
import {handleCrossStoreActions} from "./actions/cross-store-actions.js";
import {handleQueueLineActions} from "./actions/queue-line-actions.js";
import {handleStaffQueueActions} from "./actions/staff-queue-actions.js";
import {handlePickupAction} from "./pickup-mode.js";
import {currentStaffCustomerBookRows,invalidateStaffCustomerBookRead,refreshStaffCustomerBook,turnCustomerBookPage} from "./staff/customer-book.js";



import {loadCustomerHistory,searchHistoricalBookings} from "./staff-history.js";
import {merchantClearLogo,merchantSetAccent} from "./merchant-brand.js";
import {dismissActionFeedback,showActionFeedback} from "./shared-ui.js";
import {render} from "./staff-layout.js";
import {availableUnits} from "./service-units.js";
import {load,rpc} from "./data-loading.js";
import {refreshQueueProgress,resetQueueProgress,stopQueueRealtime} from "./queue-progress.js";
import {returnToCustomerHistory} from "./customer-detail.js";
import {refreshCrossStoreOverview,stopCrossQueueRealtime} from "./cross-store.js";
import {availableForParty,currentBookingSlots,refreshServiceSlots} from "./customer-booking.js";
import {loadBookingCalendar} from "./booking-calendar.js";

export function registerClickActions(){
document.addEventListener("click",async ev=>{
 const historyLink=ev.target.closest("a[data-customer-history-id]");
 if(historyLink){
   ev.preventDefault();
   if(feedbackState.busy)return;
   const userId=historyLink.dataset.customerHistoryId||"";
   const match=currentStaffCustomerBookRows().find(x=>x.id===userId);
   if(!match)return;
   staffHistoryState.customerHistoryUserId=userId;staffHistoryState.customerHistoryName=match.name||"LINE 顧客";
   staffHistoryState.customerHistoryPage=1;staffHistoryState.customerHistoryData=null;staffHistoryState.customerHistoryError="";
   void loadCustomerHistory(1);return;
 }
 const b=ev.target.closest("button");if(!b||feedbackState.busy)return;
 if(b.dataset.colorPreset&&b.dataset.colorFor){merchantSetAccent(b.dataset.colorFor,b.dataset.colorPreset);return;}
 if(b.dataset.logoClear){merchantClearLogo(b.dataset.logoClear);return;}
 if(b.dataset.act==="dismiss-feedback"){dismissActionFeedback();feedbackState.flash="";feedbackState.err="";render();return;}
 if(b.dataset.act==="staff-show-more"){
  const key=b.dataset.listKey||"";
  if(!isStaffListKey(key))return;
  staffViewState.staffVisibleLimits.set(key,(staffViewState.staffVisibleLimits.get(key)||12)+12);
  render();return;
 }
 if(b.dataset.act==="settings-section"){
   const section=b.dataset.section;
   if(!["profile","operations","catalog","public"].includes(section))return;
   staffState.settingsSection=section;
   if(routeState.view==="staff"){
     staffState.staffTab="settings";
     const url=new URL(location.href);
     url.searchParams.set("tab","settings");
     url.searchParams.set("section",section);
     if(url.href!==location.href)history.replaceState(null,"",url.pathname+url.search+url.hash);
   }
   render();void load();return;
 }
 if(b.dataset.act==="open-bookings"||b.dataset.act==="open-queue"){
 staffState.staffTab=b.dataset.act==="open-bookings"?"bookings":"queue";feedbackState.err="";render();
 if(staffState.staffTab==="bookings")void searchHistoricalBookings(1);
 return;
}
 if(b.dataset.act==="unit-category-pill"){
   serviceUnitsState.unitCategory=b.dataset.category||"";serviceUnitsState.unitChoice=availableUnits(routeState.customerTab)[0]?.id||"";serviceUnitsState.unitSessionChoice="";render();return;
 }
 if(b.dataset.act==="unit-choose"){
   serviceUnitsState.unitChoice=b.dataset.id;serviceUnitsState.unitSessionChoice="";serviceUnitsState.unitConfirmKey="";render();return;
 }
 if(b.dataset.act==="unit-home-select"){
   serviceUnitsState.unitChoice=b.dataset.id;serviceUnitsState.unitSessionChoice="";serviceUnitsState.unitConfirmKey="";routeState.customerTab=customerState.customer?.tenant?.modules?.reservation?"reserve":"queue";
   void load();return;
 }
 if(b.dataset.nav){
   const v=b.dataset.nav,tab=b.dataset.tab;
   if(v==="customer"){
     if(!["home","reserve","queue","order","mine"].includes(tab))return;
     const modules=customerState.customer?.tenant?.modules||{};
     const nextTab=(tab==="reserve"&&!modules.reservation)||(tab==="queue"&&!modules.queue)?"home":tab;
     routeState.customerTab=nextTab;
     queueState.progressTicketId="";
     crossStoreState.crossCurrentStore=false;
     routeState.detailKind="";routeState.detailId="";
     bookingState.manageKind="";bookingState.manageItem="";bookingState.manageMode="view";
     const url=new URL(location.href);
     url.searchParams.set("tab",nextTab);
     for(const key of ["kind","item","ticket","mode","manage"])url.searchParams.delete(key);
     if(url.href!==location.href)history.pushState(null,"",url.pathname+url.search+url.hash);
     stopQueueRealtime();stopCrossQueueRealtime();
     // A booking selection is a draft; opening today’s queue must not change it.
     if(nextTab==="reserve")bookingState.serviceSlotPreview=null;
     render();
     if(nextTab!=="home")void load();
     return;
   }
   if(v==="staff"){
     if(!["dashboard","bookings","queue","orders","calendar","analytics","customers","members","settings","units","menu","branches"].includes(tab))return;
     if(staffState.staffTab==="customers"&&tab!=="customers")invalidateStaffCustomerBookRead();
     leaveCalendarDesk();staffState.staffTab=tab;
     if(tab==="settings")staffState.settingsSection="profile";
     const url=new URL(location.href);
     url.searchParams.set("tab",tab);
     url.searchParams.delete("section");
     if(url.href!==location.href)history.replaceState(null,"",url.pathname+url.search+url.hash);
     feedbackState.err="";feedbackState.flash="";
     render();
     void load();
     if(tab==="bookings")void searchHistoricalBookings(1);
     return;
   }
   if(v==="platform"){
     routeState.platformTab=tab;feedbackState.err="";feedbackState.flash="";render();return;
   }
   return;
 }
 if(b.dataset.slot){
  const option=currentBookingSlots().find(x=>x.time===b.dataset.slot);
  if(!availableForParty(option)){
    showActionFeedback("此時段剩餘名額不足，請更換時間或人數。","warning");return;
  }
  bookingState.chosenSlot=b.dataset.slot;render();return;
 }
 const a=b.dataset.act,id=b.dataset.id;
 if(!a)return;
 if(turnCustomerBookPage(a))return;
 if(a==="reload-staff-customer-book"){void refreshStaffCustomerBook(rpc,render);return;}
 if(a==="detail-history"){
   returnToCustomerHistory();stopQueueRealtime();render();void refreshCrossStoreOverview();return;
 }
 if(a==="detail-refresh"){void load();return;}
 if(a==="open-linked-ticket"){
   const ticket=b.dataset.ticket||"";
   if(!/^[0-9a-f-]{36}$/i.test(ticket))return;
   queueState.progressTicketId=ticket;
   resetQueueProgress();
   crossStoreState.crossCurrentStore=false;routeState.customerTab="progress";
   const u=new URL(location.href);u.searchParams.set("tab","progress");u.searchParams.set("ticket",ticket);
   for(const key of ["kind","item","mode","manage"])u.searchParams.delete(key);
   history.pushState(null,"",u.pathname+u.search+u.hash);
   render();void refreshQueueProgress();return;
 }

 for(const handler of [handlePickupAction,handleAccountPlatform,handleMerchantSettings,handleStaffCalendar,handleQueueSettings,handleServiceUnitActions,handleMerchantAdmin,handleBookingSubmit,handleBookingRecordActions,handleCrossStoreActions,handleQueueLineActions,handleStaffQueueActions]){if(await handler(ev,b,a,id))return;}
});
}

export function initializeClickActions(){
registerClickActions();
}
