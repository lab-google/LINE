// Local scene data and production-renderer adapters. No API, auth or persistent storage.
import {bookingState} from "../../app/state/bookingState.js";
import {calendarState} from "../../app/state/calendarState.js";
import {routeState} from "../../app/state/routeState.js";
import {serviceUnitsState} from "../../app/state/serviceUnitsState.js";
import {pickupState} from "../../app/pickup-mode.js";
import {serviceSlotsKey,bookingConfirmationFingerprint,validBookingContact,currentBookingSlots} from "../../app/customer-booking.js";
import {selectedUnitSession,unitBookingFingerprint,unitBookingReady} from "../../app/service-units.js";
import {calendarPeriod} from "../../app/booking-calendar.js";
import {pickupEntries,pickupAdd,pickupRemove,pickupRestoreOrder} from "../../app/pickup-upgrades.js";
import {pickupSelectedSlotOpen,pickupContactPhone} from "../../app/pickup-checkout-review.js";
import {isValidTaiwanPhone} from "../../app/tw-phone.js";
export {bookingState,calendarState,pickupState,serviceSlotsKey,bookingConfirmationFingerprint,validBookingContact,currentBookingSlots,selectedUnitSession,unitBookingFingerprint,unitBookingReady,pickupEntries,pickupAdd,pickupRemove,pickupRestoreOrder,pickupSelectedSlotOpen,pickupContactPhone,isValidTaiwanPhone};
export const day=(offset=0)=>new Date(Date.now()+offset*86400000).toLocaleDateString("sv-SE",{timeZone:"Asia/Taipei"});
export const names={repair:"示範維修店",salon:"示範美髮店",clinic:"示範診所",breakfast:"示範早餐店"};
export const food=[{id:"egg",name:"招牌蛋餅",price:40,description:"現點現做"},{id:"tea",name:"奶茶",price:25,description:"中杯"},{id:"toast",name:"火腿蛋吐司",price:50,description:"早餐人氣"}];
export const salonItems=[{id:"cut",name:"洗剪",price:500,kind:"SERVICE",active:true},{id:"color",name:"染髮",price:1200,kind:"SERVICE",active:true}];
export const unitList=[{id:"unit1",name:"第一診間",active:true},{id:"unit2",name:"第二診間",active:true}];
export const unitSessions=(bookings=[],date=day(1))=>[...new Set([day(),date])].flatMap(d=>unitList.map((u,i)=>({id:u.id+"-"+d,unit_id:u.id,name:"門診",date:d,start:d===day()?"00:00":"09:00",end:d===day()?"23:59":"17:00",active:true,capacity:12,booked:bookings.filter(b=>b.service_session_id===u.id+"-"+d&&!b.deleted_at&&!["CANCELLED","NO_SHOW"].includes(b.status)).reduce((n,b)=>n+b.party,0)})));
export const pickupSettings={enabled:true,open_now:true,schedule_mode:"OPTIONAL",prep_minutes:10,capacity_basis:"ORDERS"};
export const pickupSlots=["09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00"].map(time=>({time,left:10}));
export function newBooking({number,name="示範顧客",phone="0912345678",date=day(),time="10:00",party=1,unit=null,own=true,selected_items=[]}){
 return {id:crypto.randomUUID(),number,name,phone,day:date,date,time,party,own,status:"CONFIRMED",created_at:new Date().toISOString(),service_unit_id:unit?.unit_id||null,service_session_id:unit?.id||null,session_id:unit?.id||null,unit:unitList.find(u=>u.id===unit?.unit_id)?.name||"",session:unit?.name||"",selected_items};
}
export function newOrder({number,items,own=true,created_at=new Date().toISOString(),pickup_at=day()+" 11:30",scheduled=false,phone="0912345678",note=""}){
 return {id:crypto.randomUUID(),number,items,own,created_at,pickup_at,pickup_time:pickup_at.slice(-5),scheduled,customer_phone:phone,note,status:"NEW",total:items.reduce((n,x)=>n+x.price*x.qty,0)};
}
export function setupCalendar(bookings,slug){
 const p=calendarPeriod(calendarState.calendarMode,calendarState.calendarAnchor);
 const rows=bookings.filter(b=>!b.deleted_at&&b.day>=p.start&&b.day<=p.end&&(calendarState.calendarStatus==="ALL"||b.status===calendarState.calendarStatus));
 const daily=p.days.map(d=>{const x=rows.filter(b=>b.day===d);return {day:d,total:x.length,booked_people:x.reduce((n,b)=>n+b.party,0),confirmed:x.filter(b=>b.status==="CONFIRMED").length,checked_in:x.filter(b=>b.status==="CHECKED_IN").length}});
 Object.assign(calendarState,{calendarDataKey:p.start+"/"+p.end+"/"+calendarState.calendarStatus,calendarTenant:slug,calendarResult:{daily,items:rows,total:rows.length,has_more:false},pickupCalendarTenant:slug,pickupCalendarPeriod:p.start+"/"+p.end,pickupCalendarResult:{orders:[],total:0,amount:0}});
}
const salonTimes=["09:00","10:00","11:00","14:00","15:00","16:00"];
export function salonSlots(bookings,date,excludeId=null){
 const timestamp=Date.parse(date+"T12:00:00Z");
 if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==date||date<day()||date>day(30))return [];
 return salonTimes.filter(time=>Date.parse(date+"T"+time+":00+08:00")>Date.now()).map(time=>({
   time,available:Math.max(0,3-bookings.filter(b=>b.id!==excludeId&&b.day===date&&b.time===time&&
     !b.deleted_at&&!["CANCELLED","NO_SHOW"].includes(b.status)).reduce((count,b)=>count+b.party,0))
 }));
}
export function setupSlots(bookings){
 bookingState.serviceSlotPreview={key:serviceSlotsKey(),slots:salonSlots(bookings,routeState.day)};
}
