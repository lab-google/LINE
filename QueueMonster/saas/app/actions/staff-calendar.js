import {historyDefaultFilters,readHistoryFilterDraft,readyHistoryBookingReceipt} from "../history-booking-filters.js";
import {calendarDesk,leaveCalendarDesk,focusCalendarDesk} from "../calendar-desk.js";
import {authState} from "../state/authState.js";
import {calendarState} from "../state/calendarState.js";
import {routeState} from "../state/routeState.js";
import {staffHistoryState} from "../state/staffHistoryState.js";
import {staffState} from "../state/staffState.js";

import {calendarPeriod,calendarShiftAnchor,loadBookingCalendar} from "./../booking-calendar.js";
import {formatTaipeiCreated,jsStatus,showActionFeedback,taipei} from "./../shared-ui.js";
import {val} from "./../data-loading.js";
import {exportHistoricalBookings,readStaffBookingFilters,safeHistoryCsvCell,searchHistoricalBookings,staffBookingFiltersUnapplied,staffBookingPanelMatches} from "./../staff-history.js";
import {render} from "./../staff-layout.js";
import {loadStaffAnalytics,readyStaffAnalytics} from "../staff/analytics.js";

export async function handleStaffCalendar(ev,b,a,id){
if(a==="open-calendar-booking"||a==="back-calendar-booking"){
   if(routeState.view!=="staff")return true;
   const desk=calendarDesk(staffState.staff,routeState.slug,authState.session?.user?.id);
   if(a==="open-calendar-booking"){
    if(staffState.staffTab!=="calendar"||calendarState.calendarTenant!==routeState.slug||calendarState.calendarLoading||
       !desk?.open(id,calendarState.calendarResult?.items))return true;
    staffState.staffTab="bookings";
   }else{
    if(staffState.staffTab!=="bookings"||!desk?.current)return true;
    leaveCalendarDesk();staffState.staffTab="calendar";
   }
   const url=new URL(location.href);url.searchParams.set("tab",staffState.staffTab);url.searchParams.delete("section");
   history.replaceState(null,"",url.pathname+url.search+url.hash);render();
   if(a==="back-calendar-booking"){
    const merchant=routeState.slug,viewer=authState.session?.user?.id;
    void loadBookingCalendar(calendarState.calendarPage).then(()=>{
     if(staffState.staffTab==="calendar"&&routeState.slug===merchant&&authState.session?.user?.id===viewer&&document.activeElement===document.body)
      focusCalendarDesk(document,desk.current);
    });
   }else focusCalendarDesk(document,null);
   return true;
 }
 if(a==="pickup-calendar-prev"||a==="pickup-calendar-next"){
   if(calendarState.pickupCalendarLoading||!calendarState.pickupCalendarResult)return true;
   const p=(calendarState.pickupCalendarPage||1)+(a==="pickup-calendar-next"?1:-1);
   const max=Math.max(1,Math.ceil(Number(calendarState.pickupCalendarResult.total||0)/100));
   if(p<1||p>max)return true;
   calendarState.pickupCalendarPage=p;void loadBookingCalendar(calendarState.calendarPage,"pickup");return true;
 }
 if(a==="calendar-mode"){
   const mode=b.dataset.mode;
   if(!["day","week","month"].includes(mode))return true;
   calendarState.calendarMode=mode;calendarState.calendarPage=1;void loadBookingCalendar(1);return true;
  }
  if(a==="calendar-prev"||a==="calendar-next"){
   calendarState.calendarAnchor=calendarShiftAnchor(calendarState.calendarMode,calendarState.calendarAnchor,a==="calendar-prev"?-1:1);
   calendarState.calendarPage=1;void loadBookingCalendar(1);return true;
  }
  if(a==="calendar-today"){
   calendarState.calendarAnchor=taipei();calendarState.calendarPage=1;void loadBookingCalendar(1);return true;
  }
  if(a==="calendar-day"){
   const date=b.dataset.date;
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date||""))return true;
   calendarState.calendarAnchor=date;calendarState.calendarMode="day";calendarState.calendarPage=1;void loadBookingCalendar(1);return true;
  }
  if(a==="calendar-jump"){
   const date=val("calendar-jump-date");
   try{calendarPeriod(calendarState.calendarMode,date);}catch(e){showActionFeedback("請選擇正確日期。","error");return true;}
   calendarState.calendarAnchor=date;calendarState.calendarPage=1;void loadBookingCalendar(1);return true;
  }
  if(a==="calendar-refresh"||a==="pickup-calendar-refresh"){
   void loadBookingCalendar(calendarState.calendarPage,a==="calendar-refresh"?"booking":"pickup");return true;
  }
  if(a==="calendar-page-prev"||a==="calendar-page-next"){
   if(!calendarState.calendarResult||calendarState.calendarLoading)return true;
   const target=calendarState.calendarPage+(a==="calendar-page-prev"?-1:1);
   const last=Math.max(1,Math.ceil(Number(calendarState.calendarResult.total||0)/100));
   if(target<1||target>last)return true;
   void loadBookingCalendar(target,"booking");return true;
  }
  if(a==="historical-search"){
    const filters=readHistoryFilterDraft(),{p_search:search,p_date_from:from,p_date_to:to}=filters;
    if(search.length>100){showActionFeedback("搜尋最多 100 字","error");return true;}
    if(from&&to&&from>to){showActionFeedback("結束日期不能早於開始日期","error");return true;}
    staffHistoryState.historicalBookingFilters=filters;staffHistoryState.historicalBookingDraft=filters;
    staffHistoryState.historicalBookingPage=1;void searchHistoricalBookings(1);return true;
  }
  if(a==="historical-export"){void exportHistoricalBookings();return true;}
  if(a==="historical-reset"){
    staffHistoryState.historicalBookingFilters=historyDefaultFilters;staffHistoryState.historicalBookingDraft=historyDefaultFilters;
    staffHistoryState.historicalBookingPage=1;
    void searchHistoricalBookings(1);return true;
  }
  if(a==="historical-prev"||a==="historical-next"){
    const receipt=readyHistoryBookingReceipt();if(!receipt)return true;
    const candidate=staffHistoryState.historicalBookingPage+(a==="historical-prev"?-1:1);
    const max=Math.max(1,Math.ceil(Number(receipt.result.total||0)/25));
    if(candidate<1||candidate>max)return true;
    void searchHistoricalBookings(candidate);return true;
  }
  if(a==="apply-booking-filter"){
   const filters=readStaffBookingFilters(val);
   staffHistoryState.staffBookingSearch=filters.search;
   staffHistoryState.staffBookingDateFilter=filters.date;
   staffHistoryState.staffBookingStatusFilter=filters.status;staffHistoryState.bookingFilterDraft=null;
   render();return true;
 }
 if(a==="clear-booking-filter"){
   staffHistoryState.staffBookingSearch="";staffHistoryState.staffBookingDateFilter="all";staffHistoryState.staffBookingStatusFilter="all";staffHistoryState.bookingFilterDraft=null;
   render();return true;
 }
 if(a==="export-bookings"){
   if(routeState.view!=="staff"||staffState.staffTab!=="bookings"||!["OWNER","MANAGER","PLATFORM"].includes(staffState.staff?.role)){
     showActionFeedback("僅企業管理者可匯出預約資料。","error");return true;
   }
   if(!routeState.slug||staffState.staff.tenant?.slug!==routeState.slug){
     showActionFeedback("目前門市的預約尚未載入，請重新整理後再匯出。","error");return true;
   }
   if(staffBookingFiltersUnapplied(readStaffBookingFilters(val))){
     showActionFeedback("篩選條件已變更，請先按「套用篩選」再匯出。","error");return true;
   }
   const records=(staffState.staff?.pending_reservations||[]).concat(staffState.staff?.processed_reservations||[],staffState.staff?.deleted_reservations||[])
     .filter(staffBookingPanelMatches);
   const columns=["預約日期","時間","預約編號","預約姓名","聯絡手機","人數","目前狀態","送出預約時間","顧客端已隱藏"];
   const rows=records.map(x=>[x.day,x.time,x.number,x.name,x.phone||"",x.party,jsStatus(x.status),
     formatTaipeiCreated(x.created_at),x.deleted_at?"是":"否"]);
   const csv="\uFEFF"+[columns,...rows].map(row=>row.map(safeHistoryCsvCell).join(",")).join("\r\n");
   const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
   const link=document.createElement("a");link.href=url;
   link.download="LINE_booking_"+routeState.slug+"_"+taipei()+".csv";
   document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
   showActionFeedback("已匯出目前篩選中的 "+records.length+" 筆預約資料，請妥善保護顧客資訊。","success");
   return true;
 }
 if(a==="reload-analytics"){void loadStaffAnalytics();return true;}
 if(a==="export-analytics"){
   const report=readyStaffAnalytics();
   if(!report){showActionFeedback("目前區間的營運分析尚未完整載入。","error");return true;}
   const a=report.data;
   const csv="\uFEFF日期,預約筆數,取號筆數,有效訂餐筆數,有效訂餐金額（NTD）\r\n"+a.daily.map(d=>[String(d.date).slice(0,10),Number(d.reservations||0),Number(d.tickets||0),Number(d.orders||0),Number(d.order_amount||0)].join(",")).join("\r\n");
   const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
   const link=document.createElement("a");link.href=url;link.download="LINE_"+report.slug+"_"+report.days+"days.csv";
   document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
   return true;
 }
return false;
}
