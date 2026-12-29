import {authState} from "../state/authState.js";
import {customerState} from "../state/customerState.js";
import {lineState} from "../state/lineState.js";
import {queueState} from "../state/queueState.js";
import {routeState} from "../state/routeState.js";


import {act,rpc} from "./../data-loading.js";
import {showActionFeedback} from "./../shared-ui.js";
import {queueHoldScope,queueNearAlertScope,queueProgressUnavailable,refreshQueueProgress,resetQueueProgress,stopQueueRealtime} from "./../queue-progress.js";
import {render} from "./../staff-layout.js";
import {connectLineSession,customerNoticeSuffix,sendLineNotice,lineReplyHandoff} from "./../line-session.js";
import {finishManageLink} from "./../booking-edit.js";

export async function handleQueueLineActions(ev,b,a,id){
 if(["queue-line-reply","save-queue-near-alert","hold-my-number","resume-my-number","cancel-my-number"].includes(a)&&queueProgressUnavailable()){
  showActionFeedback("最新候位狀態無法確認，請先重新整理進度。","error");
  return true;
 }
 if(a==="queue-line-reply"){
  const scope=id&&queueHoldScope(id);
  const current=()=>Boolean(scope&&queueHoldScope(id)===scope&&!queueProgressUnavailable());
  if(!current())return true;
  await act(async()=>{
   const changed=()=>Error("候位畫面已切換或進度無法確認，請回原號碼取得 LINE 確認。");
   if(!current())throw changed();
   const handoff=await lineReplyHandoff("ticket",id);
   if(!current())throw changed();
   location.assign(handoff.oaMessageUrl);
   return "正在開啟 LINE 聊天室；請按傳送取得取號確認卡";
  });return true;
 }
if(a==="save-queue-near-alert"){
  if(!id||!Object.prototype.hasOwnProperty.call(queueState.queueNearAlertSettings,id))return true;
  const scope=queueNearAlertScope(id);
  if(!scope){showActionFeedback("找不到目前有效的候位號碼，請重新整理進度。","error");return true;}
  const input=routeState.$("queue-near-alert-threshold"),selected=input?.value;
  const current=()=>queueNearAlertScope(id)===scope;
  const sameDraft=()=>current()&&b?.isConnected&&b.dataset.id===id&&input?.isConnected&&
    routeState.$("queue-near-alert-threshold")===input&&input.value===selected;
  const threshold=Number(selected);
  if(!["0","3","5"].includes(selected)){
    showActionFeedback("提醒設定只能選擇關閉、前方 3 組或前方 5 組。","error");return true;
  }
  let sent=false;
  await act(async()=>{
    if(!sameDraft())throw Error("提醒設定或候位畫面已變更，未送出設定。");
    const uncertain=()=>Error("無法確認原號碼的提醒設定是否已儲存，請先重新整理進度核對，不要直接重送。");
    let result;
    sent=true;
    try{result=await rpc("so_customer_set_queue_near_alert",{p_ticket_id:id,p_threshold:threshold});}
    catch{throw uncertain();}
    if(!current()||result?.ticket_id!==id||result?.threshold!==threshold)throw uncertain();
    queueState.queueNearAlertSettings[id]=result.threshold;
    return threshold===0?"已關閉這張號碼的接近到號 LINE 提醒。":
      "已設定前方剩 "+threshold+" 組時提醒；每張票最多提醒一次。";
  });
  if(sent&&current())void refreshQueueProgress();return true;
 }
 if(a==="queue-refresh"){void refreshQueueProgress();return true;}
 if(a==="queue-records"){routeState.customerTab="mine";stopQueueRealtime();render();return true;}
 if(a==="line-retry-config"){await act(async()=>{
  await connectLineSession(true);
  return lineState.lineLinkStatus==="linked"?"已完成 LINE 身分連線":"";
 });return true;}
 if(a==="line-check-friendship"){await act(async()=>{
  await connectLineSession(true);
  if(lineState.lineLinkStatus!=="linked")throw Error("LINE 身分連結失敗："+(lineState.lineConnectError||"請重新授權"));
  return lineState.lineOaRecipient==="REACHABLE"?
    "已確認：店家官方帳號可以辨識這位 LINE 使用者（不代表已收到 PUSH）":
    lineState.lineOaRecipient==="NOT_REACHABLE"?
    "LINE 官方帳號無法辨識此顧客，請先加入畫面上的官方帳號，再重新檢查":
    "LINE 官方帳號查詢失敗，請確認 LINE 官方帳號與 Login 頻道設定";
 });return true;}
 if(a==="line-connect"||a==="line-reauth"){
   const login=window.QueueMonsterAuth?.startLineLogin;
   if(typeof login!=="function"){
    showActionFeedback("LINE 登入元件尚未載入，請重新整理。","error");
    return true;
   }
   // Reuse the official LINE login flow of the top-right consumer button.
   void login();
   return true;
  }
 if(a==="hold-my-number"||a==="resume-my-number"){
   const resume=a==="resume-my-number";
   const previous=resume?"HOLD":"WAITING",next=resume?"WAITING":"HOLD";
   const scope=id&&queueHoldScope(id,previous);
   if(!scope){showActionFeedback("目前號碼狀態無法確認，請重新整理進度。","error");return true;}
   if(!confirm(resume?"確定恢復候位？順位會依門市設定重新計算。":"確定保留候位？保留期間不會被叫號，且恢復可能返回隊尾。"))return true;
   const origin=()=>b?.isConnected&&b.dataset.act===a&&b.dataset.id===id;
   let needsRefresh=false;
   await act(async()=>{
     if(!origin()||queueHoldScope(id,previous)!==scope)throw Error("候位畫面或號碼狀態已變更，未送出。");
     resetQueueProgress();
     needsRefresh=true;
     const uncertain=()=>Error("無法確認原號碼是否已變更，請先重新查閱候位狀態，不要直接重送。");
     let result;
     try{result=await rpc("so_customer_hold_ticket",{p_ticket_id:id,p_resume:resume});}
     catch{throw uncertain();}
     if(result?.id!==id||result?.status!==next)throw uncertain();
     if(!origin()||queueHoldScope(id)!==scope)throw Error("已收到原號碼的處理回執。畫面已切換，請回原號碼查看。");
     needsRefresh=false;
     return resume?"已恢復候位；最新前方組數請以即時進度為準。":"號碼已保留，請在期限內恢復候位。";
   });
   if(needsRefresh&&queueHoldScope(id)===scope)void refreshQueueProgress();
   return true;
  }
  if(a==="cancel-my-number"){
    const actor=authState.session?.user?.id,merchant=routeState.slug,view=routeState.view,tab=routeState.customerTab;
    const allowed=["WAITING","HOLD","PASSED"];
    const find=()=>(customerState.customer?.my_tickets||[]).find(x=>x.id===id);
    const ticket=find(),progress=allowed.map(status=>queueHoldScope(id,status)).find(Boolean);
    const sameView=()=>actor===authState.session?.user?.id&&merchant===routeState.slug&&view===routeState.view&&tab===routeState.customerTab&&lineState.lineLinkStatus==="linked";
    const eligible=()=>sameView()&&!queueProgressUnavailable()&&(allowed.includes(find()?.status)||!!(progress&&allowed.some(status=>queueHoldScope(id,status)===progress)));
    if(!actor||!merchant||!id||view!=="customer"||!eligible()){showActionFeedback("這張號碼目前無法取消，請先重新查閱候位狀態。","error");return true;}
    if(!confirm("確定取消排隊號碼嗎？"))return true;
    await act(async()=>{
      if(!eligible())throw Error("候位畫面或號碼狀態已變更，未送出取消。");
      const unconfirmed=()=>Error("無法確認原號碼是否已取消，請先重新查閱候位狀態，不要直接重送。");
      let result;
      try{result=await rpc("so_cancel_number",{p_id:id});}catch{throw unconfirmed();}
      if(result?.id!==id||result?.status!=="CANCELLED")throw unconfirmed();
      if(!sameView())throw Error("已收到原號碼的取消回執。畫面已切換，請回原門市查看。");
      finishManageLink();
      const notice=await sendLineNotice("notify-ticket-cancel",{ticketId:id});
      if(!sameView())throw Error("已收到原號碼的取消回執。畫面已切換，請回原門市查看。");
      return "已取消排隊"+(ticket?.number?"："+ticket.number:"")+customerNoticeSuffix(notice);
    });return true;
  }
return false;
}
