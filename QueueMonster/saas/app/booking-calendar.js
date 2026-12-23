import {bookingDestination} from "./booking-destination.js";
import {authState} from "./state/authState.js";
import {calendarState} from "./state/calendarState.js";
import {routeState} from "./state/routeState.js";
import {staffState} from "./state/staffState.js";

import {authReady,box,btn,esc,field,selectedItemsHtml,stat,tag} from "./shared-ui.js";
import {render} from "./staff-layout.js";
import {rpc} from "./data-loading.js";

// Unit scope is supplied only by the offline trial; the authenticated
// calendar still reads the existing tenant/date/status receipt unchanged.
export function calendarBookingKey(period,status,unitId=""){
 return period.start+"/"+period.end+"/"+status+(unitId?"/"+unitId:"");
}
export function calendarPeriod(mode,anchor){
 const d=new Date(String(anchor)+"T12:00:00Z");
 if(!["day","week","month"].includes(mode)||!Number.isFinite(d.getTime())||
    d.toISOString().slice(0,10)!==anchor)throw Error("無效的日曆日期或檢視方式");
 const iso=x=>x.toISOString().slice(0,10);
 const copy=x=>new Date(x.getTime());
 const shift=(x,n)=>{const y=copy(x);y.setUTCDate(y.getUTCDate()+n);return y;};
 let first=copy(d),last=copy(d);
 if(mode==="week"){
  first=shift(d,-((d.getUTCDay()+6)%7));last=shift(first,6);
 }else if(mode==="month"){
  first=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1,12));
  last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0,12));
  first=shift(first,-((first.getUTCDay()+6)%7));
  last=shift(last,(7-last.getUTCDay())%7);
 }
 const days=[];
 for(let current=copy(first);current<=last;current=shift(current,1)){
  days.push(iso(current));
  if(days.length>42)throw Error("日曆查詢不得超過 42 天");
 }
 const title=mode==="month"
  ?String(d.getUTCFullYear())+" 年 "+String(d.getUTCMonth()+1)+" 月"
  :mode==="week"?"本週 "+iso(first)+" ～ "+iso(last)
  :iso(d);
 return {start:iso(first),end:iso(last),days,title};
}

export function calendarShiftAnchor(mode,anchor,step){
 const d=new Date(anchor+"T12:00:00Z");
 if(mode==="month"){
  const target=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+step,1,12));
  return target.toISOString().slice(0,10);
 }
 d.setUTCDate(d.getUTCDate()+step*(mode==="week"?7:1));
 return d.toISOString().slice(0,10);
}

export function bookingCalendarPanel(previewCalendar=null,desk=null){
 const period=calendarPeriod(calendarState.calendarMode,calendarState.calendarAnchor);
 const sameData=calendarState.calendarDataKey===calendarBookingKey(period,calendarState.calendarStatus,previewCalendar?.unitId)&&calendarState.calendarTenant===routeState.slug;
 const data=sameData?calendarState.calendarResult:null;
 const summary=new Map((data?.daily||[]).map(x=>[String(x.day),x]));
 const unitOptions=previewCalendar?.units||[];
 const unitFilter=unitOptions.length?'<div><label for="calendar-unit-filter">依診間篩選</label>'+
  '<select id="calendar-unit-filter" class="field"><option value="">全部診間</option>'+
  unitOptions.map(unit=>'<option value="'+esc(unit.id)+'" '+(previewCalendar.unitId===unit.id?"selected":"")+'>'+esc(unit.name)+'</option>').join("")+
  '</select></div>':"";
 const control='<div class="booking-calendar-controls">'+
  '<div class="staff-actionbar">'+
   [["month","月曆"],["week","週曆"],["day","日曆"]].map(([m,label])=>
    btn(label,"calendar-mode",m===calendarState.calendarMode?"primary":"outline",'data-mode="'+m+'" aria-pressed="'+(m===calendarState.calendarMode)+'"')).join("")+
  '</div><div class="staff-actionbar">'+
   btn("上一個","calendar-prev","outline")+btn("今天","calendar-today","outline")+
   btn("下一個","calendar-next","outline")+
  '</div></div>'+
  '<div class="grid"><div>'+field("跳至日期","calendar-jump-date",calendarState.calendarAnchor,"date")+
    btn("前往日期","calendar-jump","outline")+'</div>'+
  '<div><label for="calendar-status">依預約狀態篩選</label><select id="calendar-status" class="field">'+
    [["ALL","全部狀態"],["CONFIRMED","已預約"],["CHECKED_IN","已報到"],["COMPLETED","已完成"],["CANCELLED","已取消"],["NO_SHOW","未到"]].map(([v,label])=>
      '<option value="'+v+'" '+(calendarState.calendarStatus===v?"selected":"")+'>'+label+'</option>').join("")+
  '</select></div>'+unitFilter+'</div>'+
  '<h3 class="booking-calendar-title" tabindex="-1">'+esc(period.title)+'</h3>';
 const totals=data?(data.daily||[]).reduce((a,x)=>({
   count:a.count+Number(x.total||0),people:a.people+Number(x.booked_people||0),
   confirmed:a.confirmed+Number(x.confirmed||0),checked:a.checked+Number(x.checked_in||0)
 }),{count:0,people:0,confirmed:0,checked:0}):null;
 const overview=totals?'<div class="grid3">'+stat("區間預約筆數",totals.count)+
  stat("已預約／報到人數",totals.people)+stat("已預約／報到筆數",totals.confirmed+totals.checked)+'</div>':"";
 let grid="";
 if(data&&calendarState.calendarMode!=="day"){
  const weekNames=["一","二","三","四","五","六","日"];
  const activeMonth=calendarState.calendarAnchor.slice(0,7);
  grid='<div class="booking-calendar-scroll"><div class="booking-calendar-weekdays">'+
    weekNames.map(x=>'<span>週'+x+'</span>').join("")+'</div>'+
    '<div class="booking-calendar-grid" role="grid" aria-label="'+esc(period.title)+'">'+
    period.days.map(date=>{
     const sum=summary.get(date),n=Number(sum?.total||0);
     const outside=calendarState.calendarMode==="month"&&!date.startsWith(activeMonth);
     const selected=date===calendarState.calendarAnchor;
     const label=date+"，共 "+n+" 筆預約";
     return '<button type="button" class="booking-calendar-cell'+(outside?" other-month":"")+
      (selected?" selected":"")+'" data-act="calendar-day" data-date="'+date+
      '" role="gridcell" aria-label="'+esc(label)+'">'+
      '<strong>'+esc(Number(date.slice(-2)))+'</strong>'+
      '<span class="booking-calendar-count">'+(n?esc(n)+" 筆":"—")+'</span>'+
      (Number(sum?.confirmed||0)+Number(sum?.checked_in||0)>0
       ?'<small>待處理 '+esc(Number(sum.confirmed||0)+Number(sum.checked_in||0))+'</small>':"")+
      '</button>';
    }).join("")+'</div></div>';
 }else if(data){
  const today=summary.get(calendarState.calendarAnchor);
  grid='<p class="small">當日 '+esc(today?.total||0)+' 筆預約，其中待處理 '+
    esc(Number(today?.confirmed||0)+Number(today?.checked_in||0))+' 筆。</p>';
 }
 let details="";
 if(calendarState.calendarLoading)details='<p role="status" class="muted">正在讀取預約日曆…</p>';
 else if(calendarState.calendarError)details='<p role="alert" class="alert">'+esc(calendarState.calendarError)+'</p>'+btn("重新查詢","calendar-refresh","outline");
 else if(!data)details='<p class="muted">尚未取得本店日曆資料，請按重新查詢。</p>'+btn("重新查詢","calendar-refresh","outline");
 else{
  const entries=(data.items||[]).map(x=>{
   const destination=previewCalendar?bookingDestination(x):"";
   const actionState=desk?.stateFor(x);
   const action=actionState==="ready"?'<div class="staff-actionbar">'+btn("處理預約 "+esc(x.number||"—"),"open-calendar-booking","outline",'data-id="'+esc(x.id)+'"')+'</div>':
    actionState==="changed"?'<p class="staff-help">這筆預約的時段、人數或狀態已變動，請回預約管理核對最新紀錄。</p>':
    actionState==="unavailable"?'<p class="staff-help">此筆未列在目前可處理的預約中，僅供日曆查閱。</p>':"";
   return '<article class="staff-record"><div class="staff-record-head"><div>'+
    '<strong>'+esc(x.day)+' '+esc(x.time)+' ・ '+esc(x.number||"—")+'</strong>'+
    (destination?'<div class="small" data-calendar-destination>服務窗口／場次：'+esc(destination)+'</div>':"")+
    '<div class="small">'+esc(x.name||"")+" ・ "+esc(x.party||0)+' 位</div>'+
  '<div class="small">聯絡電話：'+(x.phone?'<a href="tel:'+esc(x.phone)+'">'+esc(x.phone)+'</a>':'尚未提供')+'</div>'+
    '<div class="small">編號批次 '+esc(x.round??"—")+' ・ '+esc(x.reference_code||"—")+'</div>'+
    selectedItemsHtml(x.selected_items)+action+'</div>'+tag(x.status)+'</div></article>';
  }).join("");
  const total=Number(data.total||0);
  const pages=Math.max(1,Math.ceil(total/100));
  details='<h3>預約時段清單</h3><p class="small">依日期及時間排列。共 '+esc(total)+' 筆，第 '+
    esc(calendarState.calendarPage)+' / '+esc(pages)+' 頁；清單每頁最多顯示 100 筆。</p>'+
   (entries||'<p class="muted">這個區間沒有符合條件的預約。</p>')+
   '<div class="staff-actionbar">'+btn("上一頁","calendar-page-prev","outline",calendarState.calendarPage<=1?"disabled":"")+
     btn("下一頁","calendar-page-next","outline",!data.has_more?"disabled":"")+
     btn("重新查詢","calendar-refresh","outline")+'</div>';
 }
 return box("預約日／週／月曆",'<p class="small">僅顯示本店未刪除的預約；按日期可查看當天紀錄。查看日曆不會自動取號，也不會安排員工或服務名額。</p>'+
  control+overview+grid+details);
}

// SQL returns daily groups and the page from the same filtered reservations.
// Validate the whole-period groups; never infer their totals from a single page.
function bookingDailyTotalsMatch(data,period,status){
 const fields=["confirmed","checked_in","completed","cancelled","no_show"];
 const allowedDays=new Set(period.days),byDay=new Map();
 const natural=n=>Number.isSafeInteger(n)&&n>=0;
 let total=0;
 for(const row of data.daily){
  if(!allowedDays.has(row.day)||byDay.has(row.day)||!natural(row.total)||row.total===0||
     !natural(row.booked_people)||fields.some(k=>!natural(row[k])))return false;
  if(fields.reduce((n,k)=>n+row[k],0)!==row.total||
     (status!=="ALL"&&row[status.toLowerCase()]!==row.total))return false;
  const waiting=row.confirmed+row.checked_in;
  if(row.booked_people<waiting||(waiting===0&&row.booked_people!==0))return false;
  byDay.set(row.day,row.total);
  total+=row.total;
 }
 if(total!==data.total)return false;
 for(const entry of data.items){
  const remaining=byDay.get(entry.day);
  if(!remaining)return false;
  byDay.set(entry.day,remaining-1);
 }
 return true;
}

export async function loadBookingCalendar(page=calendarState.calendarPage,lane="both"){
 const merchant=routeState.slug,user=authState.session?.user?.id,wantBooking=lane!=="pickup",wantPickup=lane!=="booking";
 const bookingRequest=wantBooking?++calendarState.calendarRequestToken:null;
 const pickupRequest=wantPickup?(calendarState.pickupCalendarRequestToken=(calendarState.pickupCalendarRequestToken||0)+1):null;
 if(routeState.view!=="staff"||!staffState.staff?.tenant||!authReady()){
  calendarState.calendarResult=null;calendarState.pickupCalendarResult=null;
  calendarState.calendarLoading=false;calendarState.pickupCalendarLoading=false;
  calendarState.calendarError="請先完成店員驗證後再查看日曆";calendarState.pickupCalendarError=calendarState.calendarError;render();return;
 }
 const period=calendarPeriod(calendarState.calendarMode,calendarState.calendarAnchor);
 const periodKey=period.start+"/"+period.end,status=calendarState.calendarStatus,key=periodKey+"/"+status;
 if(wantBooking){
  calendarState.calendarLoading=true;calendarState.calendarError="";calendarState.calendarResult=null;
 }
 if(wantPickup){
  if(calendarState.pickupCalendarTenant!==merchant||calendarState.pickupCalendarPeriod!==periodKey)calendarState.pickupCalendarPage=1;
  calendarState.pickupCalendarLoading=true;calendarState.pickupCalendarTenant=merchant;calendarState.pickupCalendarPeriod=periodKey;
  calendarState.pickupCalendarResult=null;calendarState.pickupCalendarError="";
 }
 render();
 const canCommit=()=>{
  if(routeState.slug!==merchant||routeState.view!=="staff"||staffState.staffTab!=="calendar"||!authReady()||authState.session?.user?.id!==user)return false;
  const current=calendarPeriod(calendarState.calendarMode,calendarState.calendarAnchor);
  return current.start+"/"+current.end===periodKey;
 };
 // Counts may shrink between requests. Retry only once while the same lane and
 // store are current; never publish an empty result at a page that no longer exists.
 async function readPage(read,start,current,arrayKeys){
  let at=start;
  for(let attempt=0;attempt<2;attempt++){
   const data=await read(at);
   if(!current())return null;
   const total=data?.total;
   if(!Number.isSafeInteger(total)||total<0)throw Error("無法核對日曆筆數，請重新查詢。");
   const last=Math.max(1,Math.ceil(total/100));
   if(at<=last){
    const rows=data[arrayKeys.at(-1)];
    if(arrayKeys.some(key=>!Array.isArray(data[key])||
       data[key].some(row=>!row||typeof row!=="object"||Array.isArray(row)))||
       rows.length!==Math.min(100,total-(at-1)*100))
     throw Error("無法核對日曆資料，請重新查詢。");
    return {data,at};
   }
   at=last;
  }
  throw Error("日曆筆數仍在變動，請重新查詢。");
 }
 async function loadBookings(){
  const current=()=>bookingRequest===calendarState.calendarRequestToken&&calendarState.calendarStatus===status&&canCommit();
  try{
   const found=await readPage(at=>rpc("so_staff_reservation_calendar",{
    p_slug:merchant,p_start:period.start,p_end:period.end,p_status:status,p_page:at,p_page_size:100
   }),page,current,["daily","items"]);
   if(!found||!current())return;
   if(!bookingDailyTotalsMatch(found.data,period,status))throw Error("無法核對預約日曆的每日統計，請重新查詢。");
   calendarState.calendarResult=found.data;calendarState.calendarPage=found.at;calendarState.calendarTenant=merchant;calendarState.calendarDataKey=key;
  }catch(error){if(current())calendarState.calendarError=error?.message||"無法讀取預約日曆";}
  finally{if(current()){calendarState.calendarLoading=false;render();}}
 }
 async function loadPickup(){
  const current=()=>pickupRequest===calendarState.pickupCalendarRequestToken&&canCommit();
  try{
   const found=await readPage(at=>rpc("so_pickup_calendar",{p_slug:merchant,p_start:period.start,p_end:period.end,p_page:at}),calendarState.pickupCalendarPage||1,current,["orders"]);
   if(found&&current()){
    calendarState.pickupCalendarResult=found.data;calendarState.pickupCalendarPage=found.at;
   }
  }catch(error){if(current())calendarState.pickupCalendarError=error?.message||"無法讀取取餐日曆";}
  finally{if(current()){calendarState.pickupCalendarLoading=false;render();}}
 }
 await Promise.all([wantBooking?loadBookings():null,wantPickup?loadPickup():null]);
}
