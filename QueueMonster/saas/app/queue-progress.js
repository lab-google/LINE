import {authState} from "./state/authState.js";
import {customerState} from "./state/customerState.js";
import {lineState} from "./state/lineState.js";
import {queueState} from "./state/queueState.js";
import {routeState} from "./state/routeState.js";
import {serviceUnitsState} from "./state/serviceUnitsState.js";



import {rpc} from "./data-loading.js";
import {render} from "./staff-layout.js";
import {btn,esc,formatTaipeiCreated,jsStatus} from "./shared-ui.js";

let queueProgressPending=null,queueProgressSnapshot=null,queueProgressErrorScope="",nearAlertRequest=null;

export function resetQueueProgress(){
 queueProgressPending=null;
 queueProgressSnapshot=null;
 queueProgressErrorScope="";
 nearAlertRequest=null;
}

export function stopQueueRealtime(){
 resetQueueProgress();
 if(queueState.queueRealtimeChannel){
   const ch=queueState.queueRealtimeChannel;queueState.queueRealtimeChannel=null;queueState.queueRealtimeTenant="";
   void lineState.supa.removeChannel(ch);
 }
}

export function queueTicketToDisplay(){
 const all=customerState.customer?.my_tickets||[];
 return queueState.progressTicketId||
   all.find(x=>["WAITING","HOLD","CALLED","ARRIVED","ADMITTED","SERVING"].includes(x.status))?.id||
   all.find(x=>x.status==="PASSED")?.id||null;
}

function queueProgressScope(){
 const shop=routeState.slug,actor=authState.session?.user?.id;
 if(routeState.view!=="customer"||routeState.customerTab!=="progress"||lineState.lineLinkStatus!=="linked"||!shop||!actor)return null;
 const explicit=queueState.progressTicketId||null,ticket=queueTicketToDisplay();
 return {shop,explicit,ticket,key:JSON.stringify([shop,actor,explicit,ticket])};
}

export async function refreshQueueProgress(){
 const scope=queueProgressScope();
 if(!scope||navigator.onLine===false||queueProgressPending?.key===scope.key)return;
 queueProgressPending=scope;
 const current=()=>queueProgressPending===scope&&queueProgressScope()?.key===scope.key;
 try{
  // The backend resolves the ticket's session; both queue modes use the same public RPC.
  const data=await rpc("so_queue_live",{p_slug:scope.shop,p_ticket_id:scope.ticket});
  if(!current())return;
  if(navigator.onLine===false){queueProgressUnavailable(scope);render();return;}
  if(!data||typeof data!=="object"||Array.isArray(data))throw Error("Invalid queue progress receipt");
  // A valid shop response may have no personal ticket. Its public progress
  // remains usable when no personal ticket is returned. If the receipt itself
  // names a different ticket, its current number may also belong to another lane.
  if(data.mine&&(!scope.ticket||data.mine.id!==scope.ticket))throw Error("Unexpected ticket in queue progress receipt");
  const mine=data.mine||null;
  queueProgressSnapshot={key:scope.key,data:{...data,mine},at:new Date().toISOString()};
  queueProgressErrorScope="";
  // An optional reminder lookup must not hold back the live queue receipt.
  render();
  if(mine&&mine.status==="WAITING")void refreshNearAlert(mine.id,scope.key);
  else nearAlertRequest=null;
 }catch(e){
  if(current()){
    queueProgressErrorScope=scope.key;
    render();
  }
 }finally{if(queueProgressPending===scope)queueProgressPending=null;}
}

async function refreshNearAlert(id,key){
 if(nearAlertRequest?.key===key)return;
 const before=queueState.queueNearAlertSettings[id];
 const request={key};
 nearAlertRequest=request;
 const isCurrent=()=>nearAlertRequest===request&&queueProgressScope()?.key===key&&
   queueProgressSnapshot?.data?.mine?.status==="WAITING"&&queueState.queueNearAlertSettings[id]===before;
 try{
  const pref=await rpc("so_customer_get_queue_near_alert",{p_ticket_id:id});
  if(!isCurrent())return;
  queueState.queueNearAlertSettings[id]=[0,3,5].includes(pref?.threshold)?pref.threshold:null;
  render();
 }catch{
  if(!isCurrent()||Object.prototype.hasOwnProperty.call(queueState.queueNearAlertSettings,id))return;
  queueState.queueNearAlertSettings[id]=null;
  render();
 }finally{if(nearAlertRequest===request)nearAlertRequest=null;}
}

export function queueHoldScope(id,expectedStatus=null){
 const scope=queueProgressScope();
 if(!scope||scope.ticket!==id)return null;
 if(expectedStatus){
  const mine=queueProgressSnapshot?.key===scope.key?queueProgressSnapshot.data.mine:null;
  if(queueProgressUnavailable(scope)||mine?.id!==id||mine.status!==expectedStatus)return null;
 }
 return scope.key;
}

export function queueNearAlertScope(id){
 const scope=queueProgressScope();
 const receipt=queueProgressSnapshot?.key===scope?.key?queueProgressSnapshot?.data?.mine:null;
 return scope&&receipt?.id===id&&receipt.status==="WAITING"&&!queueProgressUnavailable(scope)?scope.key:null;
}

export function queueNearAlertControls(ticket,status,trial=null){
 if(status!=="WAITING"||!ticket?.id)return "";
 const found=Object.prototype.hasOwnProperty.call(queueState.queueNearAlertSettings,ticket.id);
 if(!found)return '<p class="small">正在讀取 LINE 接近到號提醒設定…</p>';
 const current=queueState.queueNearAlertSettings[ticket.id];
 if(current===null)return '<p class="small">提醒設定暫時無法讀取，請重新整理進度。</p>';
 const options=[[0,"關閉提醒（預設）"],[3,"前方剩 3 組提醒"],[5,"前方剩 5 組提醒"]];
 const explanation=trial?
  "僅在此試用頁模擬，每張號碼最多一次；計算前方等待組數，不含服務中的號碼。不會發送 LINE。":
  "每張號碼最多提醒一次；送達取決於是否加入店家 LINE OA 好友及 LINE 訊息額度。此功能不會持續推播每次叫號變化。";
 const previewNotice=trial?.event?
  '<div class="notice" data-trial-near-alert><strong>'+esc(ticket.number)+'：已在試用頁模擬提醒 1 次</strong>'+
  '<p class="small">設定門檻 '+esc(trial.event.threshold)+' 組；當時前方 '+esc(trial.event.ahead)+' 組等待。沒有發送 LINE。</p></div>':"";
 return '<div class="staff-record" style="text-align:left;margin-top:12px;background:#f8fafc">'+
  '<label for="queue-near-alert-threshold">'+(trial?"接近到號提醒（試用）":"LINE 接近到號提醒")+'</label>'+
  '<div class="flex"><select id="queue-near-alert-threshold" class="field" style="max-width:230px">'+
  options.map(x=>'<option value="'+x[0]+'" '+(current===x[0]?'selected':'')+'>'+esc(x[1])+'</option>').join("")+
  '</select>'+btn("儲存提醒設定","save-queue-near-alert","secondary",'data-id="'+esc(ticket.id)+'"')+'</div>'+
  '<p class="small">'+esc(explanation)+'</p>'+previewNotice+'</div>';
}

// Only customer progress owns this check. History and merchant routes remain independent.
export function queueProgressUnavailable(scope=queueProgressScope()){
 if(scope&&navigator.onLine===false){
  queueProgressErrorScope=scope.key;
  if(queueProgressPending?.key===scope.key)queueProgressPending=null;
 }
 return !!scope&&(navigator.onLine===false||queueProgressErrorScope===scope.key);
}

export function initializeQueueProgressNetwork(){
 window.addEventListener("offline",()=>{
  if(queueProgressUnavailable())render();
 });
 window.addEventListener("online",()=>{
  if(queueProgressUnavailable())void refreshQueueProgress();
 });
}

// The optional repair trial projection is supplied from its isolated ticket.
export function renderTrialGuestHold(hold){
 const at=new Date(hold.expiry).toISOString(),phase=hold.expired?"expired":"holding";
 const text=hold.expired?"保留期限已到":"您的候位已暫時保留，保留至";
 const next=hold.expired?
  "目前仍保留。櫃台下次叫號才會將此號放回隊尾；也可先按「恢復候位」。":
  "保留期間不會被叫號；按「恢復候位」會回到隊尾。";
 return '<p class="queue-board-note" role="status" data-trial-guest-hold="'+esc(hold.id)+'" data-hold-phase="'+phase+'"'+
  (hold.expired?"":' data-queue-hold-refresh="'+esc(hold.expiry)+'"')+'>'+
  '<strong>'+text+'</strong> <time datetime="'+esc(at)+'">'+esc(formatTaipeiCreated(at))+'</time>（台灣時間）。<br>'+next+'</p>';
}

export function queueProgressBoard(previewSnapshot=null){
 const scope=queueProgressScope();
 const snapshot=previewSnapshot||(scope&&queueProgressSnapshot?.key===scope.key?queueProgressSnapshot:null);
 const fresh=snapshot?.data||null;
 const lastSync=snapshot?.at||"";
 const notLive=!previewSnapshot&&queueProgressUnavailable(scope);
 const own=fresh?.mine||null;
 const ownNumber=own?.number||"—";
 const ownStatus=own?.status||"";
 const held=previewSnapshot?.trialGuestHold;
 const showTrialHold=ownStatus==="HOLD"&&!!own?.id&&held?.id===own.id;
 const ownParty=own?.party||1;
 const lane=own?.id?[fresh.unit_name,fresh.session_name]
   .filter(name=>typeof name==="string"&&name.trim()).map(name=>name.trim()).join(" ・ "):"";
 const shop=customerState.customer?.tenant;
 const canRequeue=!notLive&&ownStatus==="CANCELLED"&&!!own?.id&&shop?.slug===routeState.slug&&
   shop?.modules?.queue===true&&(fresh?.queue_session?.code??customerState.customer?.queue_session?.code)!=="REST";
 const syncMode=document.documentElement.dataset.storeLiveMode;
 let note=syncMode==="realtime"?"叫號變動會即時更新；也可手動重新整理核對。":syncMode==="api"?"叫號進度約每 5 秒更新一次；也可手動重新整理核對。":"正在建立進度同步，必要時請手動重新整理。";
 if(notLive)note="目前無法確認最新叫號，請重新整理或向現場人員確認；請勿依最後一次的狀態行動。";
 else if(scope?.explicit&&!own&&fresh)note="目前無法確認這張號碼，請返回歷史紀錄確認。";
 else if(ownStatus==="CALLED")note="已叫到您的號碼，請依現場人員指示報到。";
 else if(ownStatus==="ARRIVED")note="門市已確認您到場，請依現場指示等待進場。";
  else if(ownStatus==="ADMITTED")note="門市已確認您進場，請依現場人員指示。";
  else if(ownStatus==="SERVING")note="您的號碼目前服務中。";
 else if(ownStatus==="COMPLETED")note="您的服務已完成。";
 else if(ownStatus==="CANCELLED")note="這張號碼已取消，不再參與候位。";
 else if(ownStatus==="PASSED")note="您的號碼已過號。若要重新排同一場候位，請先取消這張號碼；若想保留原號碼，請詢問門市。";
  else if(ownStatus==="HOLD")note="您的候位已暫時保留，不會在保留期間被叫號；恢復後會依門市規則重新排序。";
 return '<div class="queue-board" aria-live="polite">'+
   '<div class="queue-board-lead">現在叫到</div>'+
   (lane?'<p class="small"><strong>服務窗口：'+esc(lane)+'</strong></p>':"")+
    (own?'<p class="small">我的候位人數：'+esc(ownParty)+' 人／組</p>':"")+
   '<div class="queue-board-current">'+esc(fresh?.current||"—")+'</div>'+
   '<div class="queue-board-sub">'+esc(fresh?.current?"請依現場叫號進度為準":fresh?"目前尚未開始叫號":"尚未取得目前叫號")+'</div>'+
   '<div class="queue-board-grid">'+
     '<div class="queue-board-stat"><span>我的號碼</span><strong>'+esc(ownNumber)+'</strong>'+
       (own?.preview_queue_round?'<small>試用編號批次：'+esc(own.preview_queue_round)+'</small>':"")+
       (ownStatus?'<small>'+esc(jsStatus(ownStatus))+'</small>':"")+'</div>'+
     '<div class="queue-board-stat"><span>前面還有</span><strong>'+
       (own?.ahead===null||own?.ahead===undefined?"—":esc(own.ahead)+" 組")+
       '</strong><small>依實際候位與服務中計算</small></div>'+
   '</div>'+
   (showTrialHold?renderTrialGuestHold(held):'<p class="queue-board-note">'+esc(note)+'</p>')+
   '<p class="small" role="status">'+
      (notLive?"<strong>最新進度無法確認：</strong>"+(navigator.onLine===false?"目前離線。":"進度暫時無法同步，請點重新整理。")+(snapshot?"上方為最後取得的資料，請重新連線再確認。":"本次尚未取得資料。"):
        (syncMode==="realtime"?"即時同步中；如需立即核對，可按重新整理。":syncMode==="api"?"每 5 秒備援更新中；如需立即核對，可按重新整理。":"目前顯示最近一次查詢結果；可按重新整理。"))+
      " 最後成功更新："+(lastSync?esc(formatTaipeiCreated(lastSync)):"尚未成功同步")+
      "（台灣時間）。"+'</p>'+
   (notLive?"":previewSnapshot?.nearAlertTrial?queueNearAlertControls(own,ownStatus,previewSnapshot.nearAlertTrial):queueNearAlertControls(own,ownStatus))+
   '<div class="staff-actionbar">'+
      (!notLive&&own?.id&&lineState.lineConfig?.messagingReady===true&&lineState.lineConfig?.merchantOaConnected!==true?
       btn("透過 LINE 取得取號確認","queue-line-reply","primary",'data-id="'+esc(own.id)+'"'):"")+
      btn("重新整理進度","queue-refresh","outline")+
      btn("返回歷史紀錄","cross-back","secondary")+
      (canRequeue?'<button type="button" class="btn primary" data-nav="customer" data-tab="queue">前往重新取號</button>':"")+
      (!notLive&&ownStatus==="WAITING"&&own?.id?btn("保留候位","hold-my-number","secondary",'data-id="'+esc(own.id)+'"'):"")+
      (!notLive&&ownStatus==="HOLD"&&own?.id?btn("恢復候位","resume-my-number","primary",'data-id="'+esc(own.id)+'"'):"")+
      (!notLive&&["WAITING","HOLD","PASSED"].includes(ownStatus)&&own?.id?btn("取消排隊","cancel-my-number","outline",'data-id="'+esc(own.id)+'"'):"")+
   '</div></div>';
}
