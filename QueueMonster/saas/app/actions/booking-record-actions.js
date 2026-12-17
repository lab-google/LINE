import {authState} from "../state/authState.js";
import {bookingState} from "../state/bookingState.js";
import {customerState} from "../state/customerState.js";
import {crossStoreState} from "../state/crossStoreState.js";
import {routeState} from "../state/routeState.js";

import {btn,esc,field,showActionFeedback} from "./../shared-ui.js";
import {act,rpc,val} from "./../data-loading.js";
import {normalizeBookingPhone} from "./../customer-booking.js";
import {customerNoticeSuffix,sendLineNotice,lineReplyHandoff} from "./../line-session.js";
import {downloadReservationIcs} from "./../calendar-export.js";
import {closeBookingReceipt,openBookingReceipt,printBookingReceipt} from "./../customer-records.js";
import {beginBookingEdit,bookingEditPartyFits,confirmedEditSlot,fetchBookingEditSlots,finishManageLink} from "./../booking-edit.js";
import {render} from "./../staff-layout.js";

function closeBookingContact(overlay){
 if(!overlay)return;
 const opener=overlay.contactOpener;
 const replacement=!opener?.isConnected&&overlay.contactBookingId!=null
   ? [...document.querySelectorAll('[data-act="edit-book-contact"][data-id]')].find(control=>control.dataset.id===overlay.contactBookingId)
   : null;
 overlay.remove();
 if(opener?.isConnected)opener.focus();
 else replacement?.focus();
}
function bindBookingContactKeyboard(overlay,opener,bookingId){
 overlay.contactOpener=opener;
 overlay.contactBookingId=bookingId;
 overlay.addEventListener("keydown",event=>{
  if(event.key==="Escape"){
   event.preventDefault();event.stopPropagation();
   if(!overlay.contactSaving)closeBookingContact(overlay);
   return;
  }
  if(event.key!=="Tab")return;
  const controls=[...overlay.querySelectorAll("input:enabled, button:enabled")];
  if(!controls.length)return;
  const first=controls[0],last=controls.at(-1);
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
 });
}

const bookingLineRequests=new Set();

export async function handleBookingRecordActions(ev,b,a,id){
if(a==="booking-line-reply"){
 const actor=authState.session?.user?.id,merchant=routeState.slug,view=routeState.view;
 const {customerTab,detailId}=routeState;
 const sameView=()=>authState.session?.user?.id===actor&&routeState.slug===merchant&&routeState.view===view&&
  routeState.customerTab===customerTab&&routeState.detailId===detailId&&
  (customerState.customer?.my_reservations||[]).some(x=>x.id===id&&x.status==="CONFIRMED");
 if(!actor||!merchant||!sameView())return true;
 const key=JSON.stringify([actor,merchant,view,customerTab,detailId,id]);
 if(bookingLineRequests.has(key))return true;
 bookingLineRequests.add(key);
 try{
  const handoff=await lineReplyHandoff("reservation",id);
  if(sameView())location.assign(handoff.oaMessageUrl);
 }catch{
  if(sameView())showActionFeedback("LINE 確認訊息暫時無法產生，請稍後重試。","error");
 }finally{
  bookingLineRequests.delete(key);
 }
 return true;
}
if(a==="edit-book-contact"){
   const opener=b??document.activeElement;
   const actor=authState.session?.user?.id,merchant=routeState.slug;
   const bkg=(customerState.customer?.my_reservations||[]).find(x=>x.id===id);
   if(!actor||!merchant||!bkg||bkg.status!=="CONFIRMED")return true;
   if(routeState.view!=="customer"||customerState.customer?.tenant?.slug!==merchant){
     showActionFeedback("門市已切換或預約尚未載入，請重新整理後再修改。","error");
     return true;
   }
   document.getElementById("booking-contact-overlay")?.remove();
   document.body.insertAdjacentHTML("beforeend",'<div id="booking-contact-overlay" class="receipt-backdrop" role="dialog" aria-modal="true" aria-label="修改預約聯絡資料"><article class="receipt-card"><h2>修改預約聯絡資料</h2><p>預約 '+esc(bkg.number||"")+'</p>'+
     field("預約姓名","contact-edit-name",bkg.name||"","text",'maxlength="80" required')+
     field("聯絡手機","contact-edit-phone",bkg.phone||"","tel",'inputmode="tel" required')+
     '<p class="small">修改後會更新店家後台；LINE 通知將另行確認。</p><p class="small" data-contact-error role="alert" hidden></p><div class="receipt-actions">'+
     btn("儲存修改","save-book-contact","primary",'data-id="'+esc(bkg.id)+'"')+
     btn("取消","close-book-contact","outline")+'</div></article></div>');
   const overlay=document.getElementById("booking-contact-overlay");
   if(overlay){
     overlay.contactScope={actor,merchant};
     bindBookingContactKeyboard(overlay,opener,id);
   }
   routeState.$("contact-edit-name")?.focus();return true;
 }
 if(a==="close-book-contact"){
   const overlay=document.getElementById("booking-contact-overlay");
   if(!overlay?.contactSaving)closeBookingContact(overlay);
   return true;
 }
 if(a==="save-book-contact"){
   const overlay=document.getElementById("booking-contact-overlay");
   if(!overlay||overlay.contactSaving||overlay.contactUnconfirmed)return true;
   const sameView=()=>overlay.contactBookingId===id&&
     overlay.contactScope?.actor===authState.session?.user?.id&&
     overlay.contactScope?.merchant===routeState.slug&&routeState.view==="customer"&&
     customerState.customer?.tenant?.slug===overlay.contactScope?.merchant&&
     document.getElementById("booking-contact-overlay")===overlay;
   const eligible=()=>sameView()&&(customerState.customer?.my_reservations||[]).some(x=>x.id===id&&x.status==="CONFIRMED");
   const scopeChanged=()=>Error("畫面或帳號已切換，請返回原門市核對預約。");
   if(!eligible()){closeBookingContact(overlay);showActionFeedback("請重新開啟目前門市的有效預約。","error");return true;}
   const name=val("contact-edit-name"),phone=normalizeBookingPhone(val("contact-edit-phone"));
   if(!name||name.length>80||/[\r\n\u0000-\u001f]/.test(name)||!/^09\d{8}$/.test(phone)){
     showActionFeedback("請填寫有效的預約姓名與台灣手機號碼","error");return true;
   }
   // act() disables buttons globally, but this body-mounted dialog is outside #root.
   const controls=[...overlay.querySelectorAll("button[data-act]:enabled")];
   overlay.contactSaving=true;
   const fields=[...overlay.querySelectorAll("input")].map(input=>[input,input.readOnly]);
   fields.forEach(([input])=>{input.readOnly=true;});
   try{
     await act(async()=>{
       if(!eligible())throw scopeChanged();
       const unconfirmed=()=>{
         if(!sameView()){overlay.remove();return scopeChanged();}
         const message="無法確認聯絡資料是否已更新。請關閉後重新查閱這筆預約，不要直接重送。";
         const alert=overlay.querySelector("[data-contact-error]");
         alert.textContent=message;alert.hidden=false;
         overlay.contactUnconfirmed=true;
         return Error(message);
       };
       let result;
       try{
         result=await rpc("so_update_booking_contact",{p_slug:overlay.contactScope.merchant,p_booking_id:id,p_name:name,p_phone:phone});
       }catch{
         // rpc() exposes a formatted Error, not an HTTP delivery/commit status.
         throw unconfirmed();
       }
       if(!sameView()){overlay.remove();throw scopeChanged();}
       if(result?.id!==id||typeof result.changed!=="boolean"||
          (result.changed&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(result.event_id||"")))
         throw unconfirmed();
       if(!result.changed){closeBookingContact(overlay);return "預約聯絡資料沒有變更";}
       const notice=await sendLineNotice("notify-reservation-updated",{reservationId:id});
       if(!sameView()){overlay.remove();throw scopeChanged();}
       bookingState.bookingContactName=name;bookingState.bookingContactPhone=phone;bookingState.bookingContactDirty=false;
       closeBookingContact(overlay);
       return "預約姓名和電話已更新；"+notice;
     });
   }finally{
     overlay.contactSaving=false;
     fields.forEach(([input,wasReadOnly])=>{input.readOnly=wasReadOnly;});
     if(overlay.isConnected)controls.forEach(control=>{
       control.disabled=Boolean(overlay.contactUnconfirmed&&control.dataset.act==="save-book-contact");
     });
   }
   return true;
 }
 if(a==="booking-ics"){downloadReservationIcs(id);return true;}
 if(a==="booking-receipt"){openBookingReceipt(id);return true;}
 if(a==="receipt-close"){closeBookingReceipt();return true;}
 if(a==="receipt-print"){printBookingReceipt(b);return true;}
 if(a==="retry-book-edit-slots"){await fetchBookingEditSlots();return true;}
 if(a==="edit-book"){await beginBookingEdit(id);return true;}
 if(a==="close-book-edit"){bookingState.editingBookingId="";finishManageLink();render();return true;}
 if(a==="save-book-edit"){
  const bookingId=bookingState.editingBookingId, targetDate=val("edit-book-date");
  const targetTime=val("edit-book-time"), party=Number(val("edit-book-party"));
  if(!bookingId||!targetDate||!targetTime||!Number.isInteger(party)||party<1||party>20){
    showActionFeedback("請確認預約日期、時間及人數","error");return true;
  }
  const record=(customerState.customer?.my_reservations||[]).find(x=>x.id===bookingId);
  const sessionMode=!!record?.session_id;
  const slot=confirmedEditSlot(targetDate,targetTime);
  if(!record||record.status!=="CONFIRMED"||!slot){showActionFeedback("請先查詢並選擇有效的預約時段","error");return true;}
  if(!bookingEditPartyFits(slot,party)){showActionFeedback("此時段無法容納目前人數，請減少人數或改選時段。","error");return true;}
  const actor=authState.session?.user?.id,merchant=routeState.slug,view=routeState.view;
  const targetSession=sessionMode?slot:null, items=bookingState.editChosenItems.slice();
  const sameView=()=>actor===authState.session?.user?.id&&merchant===routeState.slug&&
    view===routeState.view&&bookingState.editingBookingId===bookingId;
  const itemKey=entries=>JSON.stringify(entries.slice().sort());
  const sameDraft=()=>bookingState.editDate===targetDate&&bookingState.editTime===targetTime&&
    Number(val("edit-book-party"))===party&&itemKey(bookingState.editChosenItems)===itemKey(items);
  if(!actor||!merchant)return true;
  await act(async()=>{
    const unconfirmed=()=>Error("無法確認預約是否已改期，請先重新查閱原預約，不要直接重送。");
    if(!sameView()||!sameDraft())throw unconfirmed();
    let result;
    try{
      result=await rpc(sessionMode?"so_customer_edit_session_booking":"so_customer_edit_booking_with_items",
        sessionMode?{p_slug:merchant,p_booking_id:bookingId,p_session_id:targetTime,p_party:party,p_items:items}:
         {p_slug:merchant,p_booking_id:bookingId,p_date:targetDate,p_time:targetTime,p_party:party,p_items:items});
    }catch{throw unconfirmed();}
    if(!sameView()||result?.id!==bookingId||result.status!=="CONFIRMED"||
      result.date!==targetDate||result.time!==(sessionMode?targetSession.time:targetTime)||
      result.party!==party||typeof result.changed!=="boolean"||
      (result.changed&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(result.event_id||"")))
      throw unconfirmed();
    const notice=result.changed?await sendLineNotice("notify-reservation-updated",{reservationId:bookingId}):null;
    if(!sameView())throw unconfirmed();
    if(!sameDraft())return (result.changed?"原先送出的預約變更已儲存。":"原先送出的預約資料沒有變更。")+
      "後續編輯仍在畫面上，尚未送出。"+customerNoticeSuffix(notice);
    bookingState.editingBookingId="";bookingState.editSlots=null;bookingState.editChosenItems=[];finishManageLink();
    if(!result.changed)return "預約資料沒有變更";
    return "預約已更新："+targetDate+" "+(sessionMode?targetSession.label:targetTime)+"，"+party+" 位"+customerNoticeSuffix(notice);
  });return true;
 }
 if(a==="cancel-my-book"){
  const actor=authState.session?.user?.id, merchant=routeState.slug;
  const sameCustomer=()=>actor===authState.session?.user?.id&&merchant===routeState.slug;
  const canCancel=()=>{
   if(!sameCustomer())return false;
   const customer=customerState.customer;
   const record=(customer?.tenant?.slug===merchant?customer.my_reservations||[]:[]).find(item=>item.id===id)||
    (crossStoreState.customerActivity?.reservations||[]).find(item=>item.id===id&&item.slug===merchant);
   return record?.status==="CONFIRMED";
  };
  if(!actor||!merchant||!canCancel()||!confirm("確定取消這筆預約嗎？取消後將無法直接復原。"))return true;
  await act(async()=>{
    const verifyMessage="無法確認原預約是否已取消，請回原門市重新查閱預約狀態，不要直接重送。";
    const changedView=()=>Error("已收到原預約的取消回執。畫面已切換，請回原門市查看。");
    if(!canCancel())throw Error("這筆預約已不在目前的可取消清單，請重新查閱。");
    let result;
    try{result=await rpc("so_cancel_booking",{p_id:id});}
    catch{throw Error(verifyMessage);}
    if(result?.id!==id||result?.status!=="CANCELLED")throw Error(verifyMessage);
    if(!sameCustomer())throw changedView();
    if(bookingState.editingBookingId===id)bookingState.editingBookingId="";
    if(bookingState.manageKind==="reservation"&&bookingState.manageItem===id)finishManageLink();
    const notice=await sendLineNotice("notify-reservation-cancel",{reservationId:id});
    if(!sameCustomer())throw changedView();
    return "預約已取消"+customerNoticeSuffix(notice);
  });return true;
}
return false;
}
