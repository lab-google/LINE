import {authState} from "./state/authState.js";
import {bookingState} from "./state/bookingState.js";
import {customerState} from "./state/customerState.js";
import {routeState} from "./state/routeState.js";

import {btn,esc,field,menuSelectSection,showActionFeedback,taipei} from "./shared-ui.js";
import {render} from "./staff-layout.js";
import {rpc} from "./data-loading.js";
let editSlotRequest=0,editSlotReceipt=null,editSlotFailure="";
function editScope(){
 return JSON.stringify([routeState.view,routeState.slug,authState.session?.user?.id,
   bookingState.manageMode,bookingState.editingBookingId,bookingState.editDate]);
}
export function bookingEditPartyFits(slot,party){
 return Number.isInteger(party)&&party>=1&&party<=20&&
   Number.isSafeInteger(slot?.available)&&slot.available>=party;
}

export function confirmedEditSlot(targetDate,targetValue){
 if(!editSlotReceipt||editSlotReceipt.scope!==editScope()||routeState.view!=="customer"||
    bookingState.manageMode!=="edit"||targetDate!==bookingState.editDate)return null;
 return bookingState.editSlots?.find(slot=>(editSlotReceipt.sessionMode?slot.id:slot.time)===targetValue)||null;
}

export function finishManageLink(){
 bookingState.manageKind="";bookingState.manageItem="";bookingState.manageMode="view";
 const url=new URL(location.href);
 for(const key of ["manage","mode"])url.searchParams.delete(key);
  // The detail route uses item= as its permanent record reference; do not erase it.
  if(routeState.customerTab!=="detail")url.searchParams.delete("item");
 if(!url.searchParams.has("liff.state"))history.replaceState(null,"",url.pathname+url.search+url.hash);
}

export function dateInThirtyDays(){
 const d=new Date(taipei()+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+30);
 return d.toISOString().slice(0,10);
}

// Session-based shops can create sessions 90 days ahead; keep the customer date picker in sync.
export function dateInNinetyDays(){
 const d=new Date(taipei()+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+90);
 return d.toISOString().slice(0,10);
}

export async function fetchBookingEditSlots(){
 const id=bookingState.editingBookingId,lookup=bookingState.editDate,merchant=routeState.slug;
 const actor=authState.session?.user?.id,request=++editSlotRequest;
 const record=(customerState.customer?.my_reservations||[]).find(x=>x.id===id&&x.status==="CONFIRMED");
 // The same date may become active twice (A → B → A); comparing a date alone cannot identify the newest read.
 const isCurrent=()=>request===editSlotRequest&&routeState.view==="customer"&&merchant===routeState.slug&&
   actor===authState.session?.user?.id&&bookingState.manageMode==="edit"&&
   bookingState.editingBookingId===id&&bookingState.editDate===lookup;
 if(!record||!actor||!isCurrent())return;
 const scope=editScope();
 editSlotReceipt=null;editSlotFailure="";bookingState.editLoading=true;bookingState.editSlots=null;render();
 try{
   const sessionMode=!!record.session_id;
   const viewData=await rpc(sessionMode?"so_unit_config":"so_public_state",
     {p_slug:merchant,p_date:lookup});
   if(!isCurrent())return;
   if(sessionMode){
     if(!Array.isArray(viewData?.units)||!Array.isArray(viewData?.sessions))throw Error("場次清單不完整");
     const units=new Map(viewData.units.filter(u=>u?.active===true).map(u=>[u.id,u]));
     const sessions=viewData.sessions.filter(s=>s?.active===true&&s.date===lookup&&units.has(s.unit_id));
     const ids=new Set();
     const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
     const isOriginal=s=>lookup===record.day&&s.id===record.session_id;
     for(const s of sessions){
       if(typeof s.id!=="string"||!s.id.trim()||ids.has(s.id)||!clock.test(s.start)||!clock.test(s.end)||
         !Number.isSafeInteger(s.capacity)||s.capacity<1||!Number.isSafeInteger(s.booked)||s.booked<0||
         (isOriginal(s)&&(!Number.isSafeInteger(record.party)||record.party<1||s.booked<record.party)))
         throw Error("場次名額資料不完整");
       ids.add(s.id);
     }
     bookingState.editSlots=sessions.filter(s=>Date.parse(s.date+"T"+s.start+":00+08:00")>Date.now()).map(s=>({
         id:s.id,time:s.start,
         label:(units.get(s.unit_id)?.is_default?"一般場次":units.get(s.unit_id)?.name||"場次")+
           " · "+s.name+" "+s.start+"–"+s.end,
         available:Math.max(0,s.capacity-s.booked+(isOriginal(s)?record.party:0))
       }));
   }else{
     if(!Array.isArray(viewData?.slots))throw Error("時段清單不完整");
     const seen=new Set(),clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
     for(const s of viewData.slots){
       if(typeof s?.time!=="string"||!clock.test(s.time)||!Number.isSafeInteger(s.available)||s.available<0||seen.has(s.time))
         throw Error("時段名額資料不完整");
       seen.add(s.time);
     }
     // General availability includes the customer's currently booked seats.
     bookingState.editSlots=viewData.slots.map(s=>({...s,available:
       Number.isSafeInteger(s.available)&&lookup===record.day&&s.time===record.time&&Number.isSafeInteger(record.party)
         ?s.available+record.party:s.available
     }));
   }
   editSlotReceipt={scope,sessionMode};
   if(!bookingState.editSlots.some(s=>(sessionMode?s.id:s.time)===bookingState.editTime))bookingState.editTime="";
 }catch(e){
   if(isCurrent())editSlotFailure=scope;
 }finally{
   if(isCurrent()){bookingState.editLoading=false;render();}
 }
}

export async function beginBookingEdit(id){
 const record=(customerState.customer?.my_reservations||[]).find(x=>x.id===id);
 if(!record||record.status!=="CONFIRMED"){showActionFeedback("這筆預約目前無法編輯","error");return;}
 bookingState.editingBookingId=id;bookingState.editDate=String(record.day);bookingState.editTime=String(record.session_id||record.time);bookingState.editParty=Number(record.party);
 bookingState.editChosenItems=Array.isArray(record.selected_items)?[...new Set(record.selected_items.flatMap(item=>typeof item?.id==="string"&&item.id.trim()?[item.id]:[]))]:[];
 if(routeState.customerTab!=="detail")routeState.customerTab="mine";bookingState.manageMode="edit";bookingState.manageKind="reservation";bookingState.manageItem=id;
 await fetchBookingEditSlots();
}

export function editBookingForm(record,preview=null){
 if(bookingState.editingBookingId!==record.id)return "";
 const sessionMode=!!record.session_id;
 const slots=preview?.slots??bookingState.editSlots??[];
 const slotValue=slot=>sessionMode?slot.id:slot.time;
 const current=preview?slots.find(slot=>slotValue(slot)===bookingState.editTime):confirmedEditSlot(bookingState.editDate,bookingState.editTime);
 const fits=bookingEditPartyFits(current,bookingState.editParty);
 const choices=slots.map(x=>{
  const value=slotValue(x);
  return '<option value="'+esc(value)+'" '+(bookingState.editTime===value?'selected ':'')+
   (!bookingEditPartyFits(x,bookingState.editParty)?'disabled ':'')+'>'+esc(x.label||x.time)+'（最多 '+esc(x.available)+' 位）</option>';
 }).join("");
 return '<div class="staff-record" style="margin-top:12px;background:#f8fafc">'+
  '<h3 style="margin-top:0">編輯預約資訊</h3><div class="grid">'+
  '<div>'+field("預約日期","edit-book-date",bookingState.editDate,"date",'min="'+taipei()+'" max="'+(sessionMode?dateInNinetyDays():dateInThirtyDays())+'"')+'</div>'+
  '<div>'+field("預約人數","edit-book-party",bookingState.editParty,"number",'min="1" max="20"')+'</div></div>'+
  '<label for="edit-book-time">'+(sessionMode?'預約場次':'預約時間')+'</label>'+
  (!preview&&bookingState.editLoading?'<p class="muted" role="status">正在讀取可預約時段…</p>':
   !preview&&editSlotFailure===editScope()?'<p class="alert" role="alert">暫時無法查詢可預約時段。尚未更改您的預約。</p>'+btn("重新查詢時段","retry-book-edit-slots","outline"):
   '<select id="edit-book-time" class="field"><option value="">請選擇時段</option>'+choices+'</select>')+
  (current&&!fits?'<p class="alert" role="status">目前人數超過此時段可容納的人數，請減少人數或選擇其他時段。</p>':"")+
  (preview?(preview.error?'<p class="alert" role="alert">'+esc(preview.error)+'</p>':"")+
    (preview.originalRoom&&bookingState.editDate&&!slots.some(slot=>bookingEditPartyFits(slot,bookingState.editParty))?
      '<p class="alert" role="status" data-trial-clinic-edit-availability>原診間此日沒有符合人數的可改期場次。原預約仍有效，請另選日期或調整人數。</p>':"")+
    '<p class="staff-help">'+(preview.originalRoom?'原診間：'+esc(preview.originalRoom)+'。':'')+
    '只更改這筆試用預約的日期、時段及人數。編號與服務維持不變，不會發送通知。</p>':
   menuSelectSection(customerState.customer?.tenant?.menu_booking_mode||"DISABLED",customerState.customer?.menu_items||[],bookingState.editChosenItems,"edit")+
   '<p class="staff-help">修改後會再次確認名額，預約編號維持不變，並發送更新通知。</p>')+
  '<div class="staff-actionbar">'+btn("儲存預約修改","save-book-edit","primary",!fits||preview?.pending?'disabled':'')+
  btn("返回","close-book-edit","outline")+'</div></div>';
}
