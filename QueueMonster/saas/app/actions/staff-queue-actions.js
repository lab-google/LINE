import {authState} from "../state/authState.js";
import {feedbackState} from "../state/feedbackState.js";
import {routeState} from "../state/routeState.js";
import {sharedUiState} from "../state/sharedUiState.js";
import {staffState} from "../state/staffState.js";
import {serviceUnitsState} from "../state/serviceUnitsState.js";


import {jsStatus,showActionFeedback} from "./../shared-ui.js";
import {render} from "./../staff-layout.js";
import {act,rpc} from "./../data-loading.js";
import {customerNoticeSuffix,notifyLineCalled,sendLineNotice} from "./../line-session.js";
import {canUndoStaffChange,staffUndoOperatorScope} from "../staff/undo-status.js";

// One RPC selector for every staff ticket correction, including undo.
// Session-specific tickets use their session's collision rules; ordinary tickets keep legacy semantics.
export function ticketStatusRpc(id){
 const ticket=(staffState.staff?.tickets||[]).find(x=>x.id===id);
 const isUnitTicket=serviceUnitsState.unitEnabled()&&
   (!!ticket?.service_session_id||(serviceUnitsState.unitRecords?.tickets||[]).some(x=>x.id===id));
 return isUnitTicket?"so_unit_set_ticket_status":"so_staff_set_ticket_status";
}

export async function handleStaffQueueActions(ev,b,a,id){
if(a==="undo-staff"){
  const previous=sharedUiState.lastStaffChange;
  if(!canUndoStaffChange()){feedbackState.err="沒有可還原的操作";showActionFeedback(feedbackState.err,"error");render();return true;}
  const merchant=routeState.slug,day=routeState.day,tab=staffState.staffTab,actor=authState.session?.user?.id,role=staffState.staff?.role;
  const sameView=()=>routeState.view==="staff"&&routeState.slug===merchant&&routeState.day===day&&staffState.staffTab===tab&&
    staffState.staff?.tenant?.slug===merchant&&staffState.staff?.role===role&&authState.session?.user?.id===actor;
  const sameUndo=()=>sameView()&&sharedUiState.lastStaffChange===previous&&canUndoStaffChange();
  if(!merchant||!actor||!role||!sameUndo())return true;
  await act(async()=>{
    const unsure=()=>Error("無法確認還原結果，請回原門市重新整理並核對狀態，不要直接重送。");
    if(!sameUndo()||!b.isConnected)throw Error("畫面已切換，未送出還原。");
    const proc=previous.kind==="reservation"?"so_staff_set_reservation_status":
      previous.unitCallScope?"so_unit_set_ticket_status":ticketStatusRpc(previous.id);
    const args=previous.kind==="reservation"?
      {p_slug:merchant,p_reservation_id:previous.id,p_status:previous.before,p_expected_status:previous.after}:
      {p_slug:merchant,p_ticket_id:previous.id,p_status:previous.before,p_expected_status:previous.after};
    let result;
    try{result=await rpc(proc,args);}catch{
      if(sameUndo())sharedUiState.lastStaffChange=null;
      throw unsure();
    }
    if(!sameUndo())throw unsure();
    const identifier=previous.kind==="reservation"?result?.reservation_id:result?.ticket_id;
    const needsRestoreEvent=previous.kind==="ticket"&&previous.after==="CANCELLED"&&["WAITING","HOLD"].includes(previous.before);
    sharedUiState.lastStaffChange=null;
    // Legacy unit receipts omit previous_status/status. They do return the changed ticket ID.
    if(result?.changed!==true||identifier!==previous.id||
       (proc!=="so_unit_set_ticket_status"&&(result.status!==previous.before||result.previous_status!==previous.after))||
       (needsRestoreEvent&&(typeof result.line_restore_event_id!=="string"||!result.line_restore_event_id.trim())))throw unsure();
    let notice="不會重新發送 LINE 通知";
    if(previous.kind==="reservation"&&previous.after==="CANCELLED"&&previous.before==="CONFIRMED")
      notice=await sendLineNotice("notify-reservation-restored",{reservationId:previous.id});
    if(needsRestoreEvent)
      notice=await sendLineNotice("notify-ticket-restored",{ticketId:previous.id,eventId:result.line_restore_event_id});
    if(!sameView())throw unsure();
    return "已還原 "+previous.label+" 為「"+jsStatus(previous.before)+"」；"+notice;
  });return true;
 }

 if(a==="call-selected"){
  const operatorScope=staffUndoOperatorScope();
  if(!id||!staffState.staff||!["OWNER","MANAGER","PLATFORM"].includes(staffState.staff.role))return true;
  const merchant=routeState.slug,day=routeState.day,actor=authState.session?.user?.id,role=staffState.staff.role,tab=staffState.staffTab;
  const sameQueue=()=>routeState.view==="staff"&&routeState.slug===merchant&&routeState.day===day&&
   actor===authState.session?.user?.id&&role===staffState.staff?.role&&tab===staffState.staffTab;
  if(!merchant||!actor||!sameQueue())return true;
  const reason=window.prompt("指定叫號原因（必填，2～200 字，將保留操作紀錄）：","");
  if(reason===null)return true;
  const why=reason.trim();
  if(why.length<2||why.length>200||/[\u0000-\u001f\u007f]/.test(why)){
    showActionFeedback("請輸入 2～200 字的指定叫號原因，不可包含控制字元。","error");return true;
  }
  await act(async()=>{
    if(!sameQueue())throw Error("叫號畫面已切換，請在目前門市重新選擇號碼。");
    const result=await rpc("so_staff_call_selected",{p_slug:merchant,p_ticket_id:id,p_reason:why});
    if(result?.success!==true||result.ticket_id!==id||typeof result.number!=="string"||!result.number.trim()||
       typeof result.line_call_event_id!=="string"||!result.line_call_event_id.trim()){
     const previous=sharedUiState.lastStaffChange;
     if(sameQueue()&&previous?.slug===merchant&&previous.id===id)sharedUiState.lastStaffChange=null;
     throw Error("未能確認指定叫號結果。請回原門市重新整理並核對號碼，不要再次叫號。");
    }
    if(!sameQueue())throw Error("畫面已切換。原門市已收到這次叫號回執，請回原門市核對，不要重送。");
    sharedUiState.lastStaffChange={kind:"ticket",id:result.ticket_id,label:result.number,before:"WAITING",after:"CALLED",slug:merchant,day,operatorScope};
    const notice=await notifyLineCalled(result.number,result.ticket_id,result.line_call_event_id);
    if(!sameQueue())throw Error("畫面已切換。原門市已收到這次叫號回執，請回原門市核對，不要重送。");
    return "已指定叫號 "+result.number+"；"+notice;
  });return true;
 }
 if(["call","recall","start","complete","pass","return","cancel","checkin","no-show","cancel-book-staff"].includes(a)){
 if(["cancel","no-show","cancel-book-staff"].includes(a)&&!confirm("確定執行此操作？"))return true;
 const x=a==="no-show"?"no_show":a==="cancel-book-staff"?"cancel_booking":a;
 const calling=x==="call"||x==="recall",operatorScope=staffUndoOperatorScope();
 const merchant=routeState.slug,day=routeState.day,actor=authState.session?.user?.id,tab=staffState.staffTab;
 const sameQueue=()=>routeState.view==="staff"&&routeState.slug===merchant&&routeState.day===day&&
   authState.session?.user?.id===actor&&staffState.staffTab===tab;
 const booking=["checkin","no_show","cancel_booking"].includes(x);
 if(!merchant||!actor||!sameQueue()||(x!=="call"&&!id))return true;
 await act(async()=>{
  if(!sameQueue())throw Error("畫面已切換，未送出操作。");
  const unconfirmed=()=>Error("無法確認原操作結果，請回原門市重新整理核對，不要直接重送。");
  let result;
  try{
   result=await rpc("so_staff_action",{p_slug:merchant,p_action:x,p_ticket_id:x==="call"||booking?null:id,p_reservation_id:booking?id:null});
  }catch{throw unconfirmed();}
  if(calling){
    if(!sameQueue())throw Error("畫面已切換，請回原門市核對叫號結果，不要重送。");
    if(result?.success!==true||typeof result.ticket_id!=="string"||!result.ticket_id.trim()||
       (x==="recall"&&result.ticket_id!==id)||typeof result.number!=="string"||!result.number.trim()||
       typeof result.line_call_event_id!=="string"||!result.line_call_event_id.trim())
      throw Error("未能確認叫號結果，請重新整理並核對號碼，不要重送。");
    if(x==="call")sharedUiState.lastStaffChange={kind:"ticket",id:result.ticket_id,label:result.number,before:"WAITING",after:"CALLED",slug:merchant,day,operatorScope};
    const notice=await notifyLineCalled(result.number,result.ticket_id,result.line_call_event_id);
    if(!sameQueue())throw Error("畫面已切換，請回原門市核對叫號結果，不要重送。");
    return (x==="call"?"已叫號 ":"已重新呼叫 ")+result.number+"；"+notice;
  }
  if(!sameQueue())throw unconfirmed();
  if(result?.success!==true||(!booking&&result.ticket_id!==id))throw unconfirmed();
  let notice="";
  if(x==="cancel")notice=await sendLineNotice("notify-ticket-cancel",{ticketId:id});
  if(x==="cancel_booking")notice=await sendLineNotice("notify-reservation-cancel",{reservationId:id});
  if(!sameQueue())throw unconfirmed();
  return "已完成「"+({checkin:"到店報到",start:"開始服務",complete:"完成服務",pass:"標記過號",return:"回到候位",cancel:"取消號碼",no_show:"預約未到",cancel_booking:"取消預約"}[x]||jsStatus(x))+"」"+(result.number?"："+result.number:"")+customerNoticeSuffix(notice);
 });return true;
 }
return false;
}
