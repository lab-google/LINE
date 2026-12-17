import {authState} from "../state/authState.js";
import {bookingState} from "../state/bookingState.js";
import {crossStoreState} from "../state/crossStoreState.js";
import {customerState} from "../state/customerState.js";
import {lineState} from "../state/lineState.js";
import {queueState} from "../state/queueState.js";
import {routeState} from "../state/routeState.js";
import {serviceUnitsState} from "../state/serviceUnitsState.js";


import {act,clearCustomerBookingRequest,customerBookingRequestId,rpc,val} from "./../data-loading.js";
import {render} from "./../staff-layout.js";
import {customerNoticeSuffix,notifyLineCalled,sendLineNotice,sendBookingReply,sendTicketReply} from "./../line-session.js";
import {selectedUnitSession,unitBookingFingerprint,unitNameForSession,unitQueueReady,unitSessionAvailable} from "./../service-units.js";
import {bookingRequestDetails,validBookingContact} from "./../customer-booking.js";
import {jsStatus,showActionFeedback} from "./../shared-ui.js";
import {handleScheduleAction} from "../schedule-settings.js";
import {resetQueueProgress} from "../queue-progress.js";
import {selectCustomerDetail} from "../customer-detail.js";
import {rememberStaffUnitCall,staffUnitCallScope} from "../staff/undo-status.js";
import {staffSessionCurrent} from "../staff/queue-scope.js";

const unitBookingReceiptId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const unitBookingReceiptStatuses=new Set(["CONFIRMED","CHECKED_IN","COMPLETED","CANCELLED","NO_SHOW"]);
export async function handleServiceUnitActions(ev,b,a,id){
if(await handleScheduleAction(ev,b,a,id))return true;
if(a==="save-unit-mode"){
   const shop=routeState.slug,actor=authState.session?.user?.id;
   const current=()=>shop&&actor&&b?.isConnected&&routeState.view==="staff"&&routeState.slug===shop&&authState.session?.user?.id===actor;
   if(!current())return true;
   const ids=["enable-units","group-units","link-units"],controls=ids.map(id=>routeState.$(id));
   if(!controls.every(input=>input?.isConnected&&typeof input.checked==="boolean"))return true;
   const [multi,grouped,linked]=controls;
   const data={multi:multi.checked,grouped:grouped.checked,linked:linked.checked};
   const sameForm=()=>controls.every((input,i)=>input.isConnected&&input===routeState.$(ids[i]));
   await act(async()=>{
    if(!current()||!sameForm()||multi.checked!==data.multi||grouped.checked!==data.grouped||linked.checked!==data.linked)
      throw Error("門市、登入或設定內容已變更，未送出變更。");
    const uncertain=()=>Error("無法確認服務單位設定已儲存；請回原門市核對，不要直接重送。");
    let receipt;
    try{receipt=await rpc("so_unit_manage",{p_slug:shop,p_action:"settings",p_data:data});}
    catch{throw uncertain();}
    if(!current()||!sameForm()||receipt?.ok!==true||receipt.id!==null)throw uncertain();
    return "服務單位顯示與連動設定已儲存";
   });return true;
 }
 if(a==="unit-edit"){serviceUnitsState.unitEditingId=id;render();return true;}
 if(a==="unit-new"){serviceUnitsState.unitEditingId="";render();return true;}
 if(a==="unit-save"){
   const shop=routeState.slug,actor=authState.session?.user?.id,editId=serviceUnitsState.unitEditingId||null;
   const current=()=>shop&&actor&&b?.isConnected&&routeState.view==="staff"&&routeState.slug===shop&&authState.session?.user?.id===actor&&(serviceUnitsState.unitEditingId||null)===editId;
   if(!current())return true;
   const fields=["unit-name","unit-group","unit-order","unit-active"],controls=fields.map(key=>routeState.$(key));
   const values=()=>[...controls.slice(0,3).map(input=>input.value),controls[3].checked];
   const changed=()=>Error("服務窗口表單或內容已變更，未送出；請確認後再儲存。");
   if(!controls.every(input=>input?.isConnected)||controls.slice(0,3).some(input=>typeof input.value!=="string")||
      typeof controls[3].checked!=="boolean"){showActionFeedback(changed().message,"error");return true;}
   const snapshot=values(),sameDraft=()=>controls.every((input,i)=>input.isConnected&&input===routeState.$(fields[i]))&&
     values().every((value,i)=>value===snapshot[i]);
   const [name,group,order]=snapshot.slice(0,3).map(value=>value.trim()),active=snapshot[3],sortOrder=Number(order||0);
   await act(async()=>{
    if(!current())throw Error("門市、登入或編輯窗口已切換，未送出變更。");
    if(!sameDraft())throw changed();
    if(!name||Array.from(name).length>80||Array.from(group).length>60||(order&&!/^[+-]?[0-9]+$/.test(order))||!Number.isInteger(sortOrder)||sortOrder< -2147483648||sortOrder>2147483647)
      throw Error("請輸入有效的服務窗口名稱、群組與整數排序。");
    const uncertain=()=>Error("無法確認服務窗口已儲存；請回原門市核對，不要直接重送。");
    let receipt;
    try{receipt=await rpc("so_unit_manage",{p_slug:shop,p_action:"unit",p_data:{id:editId,name,group,sort_order:sortOrder,active}});}catch{throw uncertain();}
    if(!current()||receipt?.ok!==true||typeof receipt.id!=="string"||!unitBookingReceiptId.test(receipt.id)||(editId!==null&&receipt.id!==editId))throw uncertain();
    serviceUnitsState.unitEditingId="";return "服務單位已儲存";
   });return true;
 }
 if(a==="unit-session-edit"){serviceUnitsState.unitEditingSession=id;serviceUnitsState.showSessionForm=true;const s=(serviceUnitsState.unitConfig?.sessions||[]).find(x=>x.id===id);serviceUnitsState.unitAdminUnit=s?.unit_id||"";render();return true;}
 if(a==="unit-session-new"){serviceUnitsState.unitEditingSession="";serviceUnitsState.unitAdminUnit="";serviceUnitsState.showSessionForm=true;render();return true;}
 if(a==="unit-session-cancel"){serviceUnitsState.unitEditingSession="";serviceUnitsState.unitAdminUnit="";serviceUnitsState.showSessionForm=false;render();return true;}
 if(a==="unit-session-delete"){
   const selected=(serviceUnitsState.unitConfig?.sessions||[]).find(x=>x.id===id);
   const shop=routeState.slug,actor=authState.session?.user?.id;
   const current=()=>shop&&actor&&routeState.view==="staff"&&routeState.slug===shop&&authState.session?.user?.id===actor;
   const signature=s=>s&&JSON.stringify([s.id,s.unit_id,s.date,s.name,s.start,s.end,s.capacity,s.active]);
   const confirmed=signature(selected),originalDraft=serviceUnitsState.unitEditingSession,originalForm=serviceUnitsState.showSessionForm;
   if(!selected||!current()||!b.isConnected)return true;
   if(!confirm("確定刪除「"+selected.name+"」（"+selected.start+"－"+selected.end+"）嗎？\n\n如有有效預約或候位號碼，系統會禁止刪除；過往紀錄會保留。"))return true;
   await act(async()=>{
     if(!current()||!b.isConnected)throw Error("門市或登入已切換；請回原門市確認場次。");
     const latest=(serviceUnitsState.unitConfig?.sessions||[]).find(x=>x.id===id);
     if(signature(latest)!==confirmed)throw Error("場次資料已變更，未送出刪除；請重新確認。");
     const uncertain=()=>Error("無法確認場次是否已刪除，請先回原門市重新查詢，不要直接重送。");
     let receipt;
     try{receipt=await rpc("so_unit_manage",{p_slug:shop,p_action:"session_delete",p_data:{id}});}
     catch{throw uncertain();}
     if(!current())throw Error("門市或登入已切換；請回原門市確認場次。");
     if(receipt?.ok!==true||receipt?.id!==id)throw uncertain();
     if(b.isConnected&&originalDraft===id&&serviceUnitsState.unitEditingSession===originalDraft&&serviceUnitsState.showSessionForm===originalForm){
       serviceUnitsState.unitEditingSession="";serviceUnitsState.unitAdminUnit="";serviceUnitsState.showSessionForm=false;
     }
     return "場次已刪除，歷史紀錄仍保留";
   });return true;
 }
 if(a==="unit-session-save"){
   const shop=routeState.slug,actor=authState.session?.user?.id,editId=serviceUnitsState.unitEditingSession||null;
   const current=()=>shop&&actor&&routeState.view==="staff"&&routeState.slug===shop&&authState.session?.user?.id===actor&&
     b.isConnected&&serviceUnitsState.showSessionForm&&(serviceUnitsState.unitEditingSession||null)===editId;
   const scopeChanged="門市、登入或編輯的場次已切換；請回原門市確認場次。";
   if(!current())return true;
   const editing=(serviceUnitsState.unitConfig?.sessions||[]).find(s=>s.id===editId);
   const date=val("unit-session-date");
   const parsedDate=/^\d{4}-\d{2}-\d{2}$/.test(date)?new Date(date+"T00:00:00Z"):null;
   const validDate=parsedDate&&!Number.isNaN(parsedDate.valueOf())&&parsedDate.toISOString().slice(0,10)===date;
   const unitId=val("unit-admin-unit")||null;
   const newCapacity=Number(val("unit-session-capacity"));
   const newActive=!!routeState.$("unit-session-active")?.checked;
   const name=val("unit-session-name"),start=val("unit-session-start"),end=val("unit-session-end");
   const second=time=>{
     const match=time.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
     return match?Number(match[1])*3600+Number(match[2])*60+Number(match[3]||0):-1;
   };
   const from=second(start),to=second(end);
   const issue=!validDate?"請選擇有效的場次日期":[...name].length<1||[...name].length>60?"請輸入 1～60 字的場次名稱":
     from<0||to<=from?"結束時間必須晚於開始時間":
     !Number.isInteger(newCapacity)||newCapacity<1||newCapacity>300?"開放名額必須是 1～300 的整數":"";
   if(issue){showActionFeedback(issue,"error");return true;}
   if(editing){
     const unit=(serviceUnitsState.unitConfig?.units||[]).find(u=>u.id===editing.unit_id);
     const oldUnit=unit?.is_default?null:editing.unit_id;
     const changed=editing.date!==date||oldUnit!==unitId||
       second(editing.start||"")!==from||second(editing.end||"")!==to||
       editing.capacity!==newCapacity||editing.active!==newActive;
     const records=[...(serviceUnitsState.unitRecords?.reservations||[]),...(serviceUnitsState.unitRecords?.tickets||[])]
       .filter(x=>x.session_id===editing.id);
     if(changed&&(records.length>0||Number(editing.booked||0)>0)&&
       !confirm("此場次已有預約或取號紀錄。修改後會保留原場次、預約和號碼牌，並同步相關資料。\n\n若更動日期、時間或服務窗口，請主動通知受影響顧客。確定儲存修改？"))return true;
   }
   await act(async()=>{
    if(!current())throw Error(scopeChanged);
    const receipt=await rpc("so_unit_manage",{p_slug:shop,p_action:"session",p_data:{
      id:editId,unit_id:unitId,date,
      name,start,end,capacity:newCapacity,active:newActive
    }});
    if(!current())throw Error(scopeChanged);
    if(receipt?.ok!==true||typeof receipt.id!=="string"||!unitBookingReceiptId.test(receipt.id)||(editId&&receipt.id!==editId))
      throw Error("無法確認場次是否已儲存，請先重新查詢，不要直接重送。");
    serviceUnitsState.unitAdminDate=date;
    serviceUnitsState.unitEditingSession="";serviceUnitsState.unitAdminUnit="";serviceUnitsState.showSessionForm=false;
    return "場次設定已儲存";
   });return true;
 }
 if(a==="unit-call"||a==="unit-recall"){
   const sessionId=b.dataset.session,shop=routeState.slug,scope=staffUnitCallScope(sessionId),recall=a==="unit-recall";
   const current=()=>shop&&scope&&b.isConnected&&routeState.slug===shop&&b.dataset.session===sessionId&&
     staffUnitCallScope(sessionId)===scope&&staffSessionCurrent((serviceUnitsState.unitConfig?.sessions||[]).find(s=>s.id===sessionId));
   if(!current()||(recall&&!unitBookingReceiptId.test(id||"")))return true;
   await act(async()=>{
    if(!current())throw Error("門市、登入或叫號場次已切換，未送出叫號。");
    const uncertain=()=>Error("無法確認叫號結果；請回原門市核對，不要直接重送。");
    let res;
    try{res=await rpc("so_unit_call",{p_slug:shop,p_session_id:sessionId,
      p_action:recall?"recall":"call",p_ticket_id:recall?id:null});}catch{throw uncertain();}
    if(!current()||res?.status!=="CALLED"||typeof res.ticket_id!=="string"||!unitBookingReceiptId.test(res.ticket_id)||
      res.id!==res.ticket_id||(recall&&res.ticket_id!==id)||typeof res.number!=="string"||!res.number.trim()||
      typeof res.line_call_event_id!=="string"||!unitBookingReceiptId.test(res.line_call_event_id))throw uncertain();
    if(!recall)rememberStaffUnitCall(scope,sessionId,res);
    const notice=await notifyLineCalled(res.number,res.ticket_id,res.line_call_event_id);
    return "已叫號 "+res.number+"；"+notice;
   });return true;
 }
 if(a==="unit-book-review"){
    const s=selectedUnitSession("reserve");
    if(!s||!unitSessionAvailable(s,"reserve")||!validBookingContact())return true;
    serviceUnitsState.unitConfirmKey=unitBookingFingerprint(s,Number(bookingState.bookingParty));render();return true;
 }
 if(a==="unit-book-back"){serviceUnitsState.unitConfirmKey="";render();return true;}
 if(a==="unit-book-final"){
   if(customerState.customer?.booking_confirmation_required!==false&&serviceUnitsState.unitConfirmKey!==unitBookingFingerprint(selectedUnitSession(),Number(bookingState.bookingParty))){
      showActionFeedback("預約資料已變動，請重新確認。","warning");serviceUnitsState.unitConfirmKey="";render();return true;
   }
   await act(async()=>{
    if(lineState.lineLinkStatus!=="linked")throw Error("請先完成 LINE 身分驗證");
    const s=selectedUnitSession();
    if(!s||!unitSessionAvailable(s,"reserve"))throw Error("此場次已無法預約，請重新選擇");
    if(!validBookingContact())throw Error("請填寫姓名及有效手機號碼");
    const party=Number(val("customer-party")),items=bookingState.bookingChosenItems.slice();
    if(!Number.isInteger(party)||party<1||party>20)throw Error("請填寫正確人數");
    const details=bookingRequestDetails(s.id,party,items);
    const actor=authState.session?.user?.id,draft=unitBookingFingerprint(s,party);
    const isCurrent=()=>!!actor&&routeState.view==="customer"&&routeState.customerTab==="reserve"&&
      routeState.slug===details.merchant&&authState.session?.user?.id===actor&&lineState.lineLinkStatus==="linked"&&
      draft===unitBookingFingerprint(selectedUnitSession(),Number(val("customer-party")));
    const requestId=await customerBookingRequestId(details);
    if(!isCurrent()||!unitSessionAvailable(selectedUnitSession(),"reserve"))throw Error("診間預約內容或登入已變更，請重新確認後再送出。");
    const result=await rpc("so_unit_book_once",{p_slug:details.merchant,p_session_id:details.time,
      p_name:details.name,p_phone:details.phone,p_party:details.party,p_items:details.items,p_request_id:requestId});
    if(typeof result?.id!=="string"||!unitBookingReceiptId.test(result.id)||!unitBookingReceiptStatuses.has(result.status)||typeof result.replayed!=="boolean")throw Error("沒有收到可核對的預約回執，請以相同資料重試。");
    clearCustomerBookingRequest(requestId);
    if(!isCurrent())return "已收到預約回執，請以原 LINE 帳號到原店家的預約紀錄核對。";
    if(!selectCustomerDetail("reservation",result.id))routeState.customerTab="mine";serviceUnitsState.unitSessionChoice="";bookingState.bookingChosenItems=[];serviceUnitsState.unitConfirmKey="";
    if(result.status!=="CONFIRMED")return "先前送出的診間預約已找到，最新狀態："+jsStatus(result.status)+"。請查看預約詳情。";
    const notice=result.replayed?"":await sendBookingReply(result.id);
    return (result.replayed?"已找到先前的預約":"預約已成立")+"；"+unitNameForSession(s.id)+" "+s.name+
      (notice?customerNoticeSuffix(notice):"");
   });return true;
 }
 if(a==="unit-take"){
   const merchant=routeState.slug,actor=authState.session?.user?.id,sessionId=b?.dataset.session;
   const sameCustomer=()=>!!merchant&&!!actor&&routeState.view==="customer"&&
     routeState.slug===merchant&&authState.session?.user?.id===actor&&lineState.lineLinkStatus==="linked";
   const sameView=()=>sameCustomer()&&routeState.customerTab==="queue";
   await act(async()=>{
    if(!sameView()||!b?.isConnected)throw Error("門市或登入已變更，請重新確認場次後取號。");
    const party=Number(val("customer-queue-party"));
    if(!Number.isInteger(party)||party<1||party>20)throw Error("請輸入 1～20 人的有效候位人數。");
    if(!unitQueueReady(sessionId,party)){
      if(sessionId&&!serviceUnitsState.unitSessionChoice)serviceUnitsState.unitSessionChoice=sessionId;
      throw Error("原場次已無法取號或資料不完整，請確認畫面後重新選擇。");
    }
    const items=queueState.queueChosenItems.slice();
    const itemKey=list=>JSON.stringify([...list].sort());
    const unchanged=()=>selectedUnitSession("queue")?.id===sessionId&&
      Number(val("customer-queue-party"))===party&&itemKey(queueState.queueChosenItems)===itemKey(items);
    const uncertain=()=>Error("無法確認本次場次取號，請先查閱原門市的我的紀錄，不要直接重送。");
    let result;
    try{result=await rpc("so_unit_take_number",{p_slug:merchant,p_session_id:sessionId,p_party:party,p_items:items});}
    catch{throw uncertain();}
    if(typeof result?.id!=="string"||!unitBookingReceiptId.test(result.id)||
       typeof result.number!=="string"||!result.number.trim())throw uncertain();
    const lookup="已收到原場次的取號回執，請回原門市的我的紀錄查看。";
    if(!sameView())return lookup;
    if(!unchanged())return "原先場次已取得號碼 "+result.number+"。後續調整仍保留在畫面上，尚未送出。";
    queueState.progressTicketId=result.id;routeState.customerTab="progress";queueState.queueChosenItems=[];
    crossStoreState.crossCurrentStore=false;resetQueueProgress();
    const u=new URL(location.href);u.searchParams.set("view","customer");u.searchParams.set("merchant",merchant);
    u.searchParams.set("tab","progress");u.searchParams.set("ticket",result.id);u.searchParams.delete("kind");u.searchParams.delete("item");
    history.pushState(null,"",u.pathname+u.search+u.hash);
    const notice=await sendTicketReply(result.id);
    if(!sameCustomer()||routeState.customerTab!=="progress"||queueState.progressTicketId!==result.id)return lookup;
    return "已取得號碼 "+result.number+customerNoticeSuffix(notice);
   });return true;
 }
return false;
}
