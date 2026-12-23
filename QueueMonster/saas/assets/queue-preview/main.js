// Isolated fixture adapter. No application startup, authentication, RPC, or real writes.
import {renderStaffWorkspace} from "../../app/staff-view.js";
import {customerRender} from "../../app/customer-booking.js";
import {toggleKitchenFullscreen} from "../../app/pickup-mode.js";
import {openPickupAudioContext,pickupChime} from "../../app/pickup-alerts.js";
import {initializeSharedUi,queueSessionChangePrompt} from "../../app/shared-ui.js";
import {initializeRouteState} from "../../app/route-state.js";
import {initializeStaffLayout,enhanceStaffUI} from "../../app/staff-layout.js";
import {initializeStaffView} from "../../app/staff-list.js";
import {staffState} from "../../app/state/staffState.js";
import {staffHistoryState} from "../../app/state/staffHistoryState.js";
import {serviceUnitsState} from "../../app/state/serviceUnitsState.js";
import {routeState} from "../../app/state/routeState.js";
import {queueState} from "../../app/state/queueState.js";
import {customerState} from "../../app/state/customerState.js";
import {crossStoreState} from "../../app/state/crossStoreState.js";
import {lineState} from "../../app/state/lineState.js";
import {staffViewState} from "../../app/state/staffViewState.js";
import {staffLayoutState} from "../../app/state/staffLayoutState.js";

import * as F from "./scene-data.js";
import {trackStaffBookingDraft} from "../../app/staff-booking-draft.js";
import {readStaffBookingFilters} from "../../app/staff-history.js";
import {existingUnitTicket} from "../../app/active-unit-ticket.js";
import {trialQueueAhead} from "./queue-position.js";
import {trialQueueCancellation} from "./queue-guest-cancel.js";
import {customerServiceLabel} from "../../app/customer-service-status.js";
import {captureTrialRepairNearAlerts} from "./repair-near-alert.js";
import {trialCallDisplacementProblem,trialSelectedCallProblem} from "./repair-selected-call.js";
import {scheduleQueueHoldRefresh} from "../../app/staff/queue-eligibility.js";
import {staffSessionCurrent} from "../../app/staff/queue-scope.js";
import {repairTrialHoldBudget,repairTrialHoldUntil,repairTrialQueueForCall,repairTrialHeldCallProblem,repairTrialGuestHold} from "./repair-queue-hold.js";
import {renderTrialGuestHold} from "../../app/queue-progress.js";
import {trialRepairQueueConflict} from "./repair-queue-slot.js";
import {shouldFollowTrialClinicCheckin,trialClinicQueueStatusAllowed,trialClinicQueueTransition} from "./clinic-booking-queue.js";
import {unitSessionAvailable} from "../../app/service-units.js";
import {trialPickupMinute,trialPreparation,trialPickupStatusAllowed} from "./pickup-preparation.js";
import {createTrialContactEditor,trialContactBooking,trialContactFields,trialContactChanged} from "./booking-contact.js";
import {pickupWorkSequence} from "../../app/pickup-work-sequence.js";
import {trialPickupStaffDecision} from "./pickup-staff-decision.js";
import {createTrialBookingHistory,trialHistoryActions} from "./booking-history.js";
import {trialPickupHandoff} from "./pickup-handoff.js";
import {updatePickupDraftAroundInput} from "./pickup-draft-dom.js";
import {trialPickupHistoryLookup} from "./pickup-history-lookup.js";
import {trialPickupRestoreBlocked,trialPickupSlotUsage,trialScheduledPickupSlots} from "./pickup-availability.js";
import {clinicConsumesSeat,clinicRestoreProblem,clinicEditSlots} from "./clinic-capacity.js";
import {salonCountsTowardCapacity,salonSlotRemaining} from "./salon-capacity.js";
import {normalizeBookingPhone,syncBookingSubmitButtons,syncBookingPartyInput} from "../../app/customer-booking.js";
import {bookingEditPartyFits} from "../../app/booking-edit.js";
import {reservationToIcs,saveCalendarFile} from "../../app/calendar-export.js";
import {closeBookingReceipt,renderBookingReceiptDialog} from "../../app/customer-records.js";
import {calendarDesk,leaveCalendarDesk,focusCalendarDesk} from "../../app/calendar-desk.js";
import {calendarShiftAnchor} from "../../app/booking-calendar.js";
import {updatePickupCheckoutField} from "../../app/pickup-checkout-review.js";
import {syncPickupCancellationClock} from "../../app/pickup-cancel-window.js";
const $=id=>document.getElementById(id);
const root=$("root"),board=$("board-preview"),feedback=$("preview-feedback"),shell=$("preview-shell");
const params=new URLSearchParams(location.search),scene=Object.hasOwn(F.names,params.get("scene"))?params.get("scene"):"repair";
const requestedPane=params.get("pane");
if(parent===window&&!params.has("embed")){const u=new URL("./home.html",location.href);u.searchParams.set("scene",scene);u.hash="features";location.replace(u.href)}
const pane=parent!==window&&["staff","customer"].includes(requestedPane)?requestedPane:"";
const staffFrame=$("staff-root"),customerFrame=$("customer-root");
const send=(target,data)=>target?.postMessage(data,location.origin);
const slug="local-preview-"+scene,tenant={slug,name:F.names[scene],modules:{calling:["repair","clinic"].includes(scene),queue:["repair","clinic"].includes(scene),reservation:["salon","clinic"].includes(scene)},menu_queue_mode:"DISABLED",menu_booking_mode:scene==="salon"?"OPTIONAL":"DISABLED",queue_prefix:"R",queue_last_number:14,...(scene==="repair"?{preview_queue_round:1}:{})};
const staffTabs=scene==="repair"?["queue"]:scene==="breakfast"?["orders"]:scene==="salon"?["bookings","calendar"]:["bookings","queue","calendar"];
const supportsSelectedCall=()=>tenant.modules.calling&&staffTab==="queue"&&!serviceUnitsState.unitEnabled();
const customerTabs=scene==="repair"?["home","queue","mine","progress"]:scene==="breakfast"?["home","order","mine","detail"]:scene==="salon"?["home","reserve","mine","detail"]:["home","reserve","queue","mine","detail","progress"];
let editResult=null,pendingEdit="",editError="",pickupRepeatNotice="";
let calendarNavigationFocus=null;
let bookingActionError=null,contactEditor=null,contactSubmitResult=null;
let bookingSubmitResult=null,bookingSubmission=null,bookingTimingNotice="",clinicReview=null;
let clinicSeedDay=F.day(),clinicRechooseWindow="",trialCalendarUnit="",clinicWalkinRefusal=null;
const currentTrialContact=id=>trialContactBooking(bookings,{customerTab,detailId,detailKind},id);
let pickupTimingNotice="",pickupSubmitRequest=null,pickupSubmitResult=null,pickupNoteRevision=0;
let bookings=[],orders=[],staffOrders=[],detailId="",detailKind="",staffSession="",bookingSeq=3,orderSeq=3,pickupTimer=null,pickupFilter="all";
const trialBookingHistory=scene==="salon"&&pane==="staff"?createTrialBookingHistory(root,()=>bookings):null;
const pickupVisible=(now=Date.now())=>orders.filter(o=>trialPickupHandoff(o,now).released);
const pickupPreparation=(o,now)=>trialPreparation(o,F.pickupSettings.prep_minutes,now);
let receivedPickupUsage={},repairRecall=null,personalRepairRecall=0;
let pickupHistoryDraft="",pickupHistoryQuery="";
const trialRepairNearAlerts=new Map();
let personalRepairNearAlert=null;
let pickupAudioContext=null,pickupAudioError="",seenTrialDeliveries=null;
function closeTrialPickupSound(){
 const context=pickupAudioContext;pickupAudioContext=null;F.pickupState.soundOn=false;
 if(context)void context.close().catch(()=>{});
}
function pickupAudioFailed(context){
 if(pickupAudioContext!==context)return;
 closeTrialPickupSound();pickupAudioError="接單提示音暫時無法播放，可重新開啟。訂單狀態不受影響。";render();
}
function updateTrialDeliveryAlert(){
 const known=seenTrialDeliveries||new Set();
 let fresh=0;
 for(const order of staffOrders){
  if(seenTrialDeliveries&&order.status==="NEW"&&!known.has(order.id))fresh++;
  known.add(order.id);
 }
 // The pane gets only orders that have already passed handoff, never private drafts.
 // Keep all seen IDs until reset, so reopening or refreshing an old order is silent.
 seenTrialDeliveries=known;F.pickupState.newOrderCount=fresh;
 if(fresh&&F.pickupState.soundOn&&pickupAudioContext){
  const context=pickupAudioContext;
  void pickupChime(context).catch(()=>pickupAudioFailed(context));
 }
}
const pickupUsage=()=>pane?receivedPickupUsage:trialPickupSlotUsage(orders);
const followsPreparation=(o,status)=>trialPickupStatusAllowed(status,o.can_prepare)&&
 !trialPickupRestoreBlocked(F.pickupSlots,pickupUsage(),o,status);
const staffPickupOrders=(now=Date.now())=>pickupVisible(now).map(o=>({...o,...pickupPreparation(o,now)}));
const pickupSlotsFor=(day)=>trialScheduledPickupSlots(F.pickupSlots,day,Date.now(),pickupUsage());
const pickupSlotUsable=state=>state.method==="immediate"||state.method==="scheduled"&&pickupSlotsFor(state.day).some(slot=>slot.time===state.slot);
const pickupSlotExpired="所選時段已停止接單，請另選時間。購物車與備註已保留。";
let tickets=[],mineId="demo-14",session="MORNING",history=[],alerts={},customerTab="progress",staffTab="queue",nextId=15;
const today=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Taipei"});
// The all-day opening is a fixture for the seed visit day. A later day does not
// change its advertised 09:00 session merely because midnight passes in the trial.
const trialClinicSessions=(rows=[],day=F.day(1))=>F.unitSessions(rows,day,clinicSeedDay);
function clinicReviewError(session){
 const start=Date.parse(session?.date+"T"+session?.start+":00+08:00");
 const room=F.unitList.find(unit=>unit.id===session?.unit_id)?.name;
 const reason=Number.isFinite(start)&&Date.now()>=start?"所選診間的預約時段已截止":"所選診間的場次或名額已變更";
 return reason+(room?"（"+room+"）":"")+"。沒有建立預約，原填資料已保留，請改選日期或場次。";
}
function clearClinicReview(){clinicReview=null;serviceUnitsState.unitConfirmKey="";}
function updateTrialClinicWindowChoice(){
 const setup=serviceUnitsState.unitConfig;
 // Keep a customer-selected/reviewed unit scoped even when only a different
 // unit has room. A returning opening is an option, never an old confirmation.
 const reviewed=clinicReview?.fingerprint===serviceUnitsState.unitConfirmKey?clinicReview?.session:null;
 const chosen=reviewed?.unit_id||serviceUnitsState.unitChoice;
 const selected=reviewed?.id||serviceUnitsState.unitSessionChoice;
 const hasOriginal=chosen&&setup.sessions.some(s=>s.unit_id===chosen&&(!selected||s.id===selected)&&unitSessionAvailable(s,"reserve"));
 const party=F.bookingState.bookingParty;
 if(chosen&&!hasOriginal&&Number.isInteger(party)&&party>=1&&party<=20&&!bookingSubmission&&!bookingTimingNotice){
  clinicRechooseWindow=clinicRechooseWindow||chosen;
  clearClinicReview();
 }
 serviceUnitsState.trialReserveExplicitChoice=!!clinicRechooseWindow;
}
const editableTrialBooking=id=>{
 if(!["salon","clinic"].includes(scene)||customerTab!=="detail"||detailKind!=="reservation"||detailId!==id)return null;
 const row=bookings.find(b=>b.id===id&&b.own&&!b.deleted_at&&b.status==="CONFIRMED");
 // A previously issued ticket belongs to its original day/room; do not silently move it.
 return scene==="clinic"&&tickets.some(t=>t.reservation_id===id)?null:row;
};
function trialEditSlots(booking,date){
 if(scene==="salon")return F.salonSlots(bookings,date,booking.id);
 if(typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<today()||date>F.day(90))return [];
 const timestamp=Date.parse(date+"T12:00:00Z");
 if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==date)return [];
 return clinicEditSlots(booking,trialClinicSessions(bookings,date),date,Date.now());
}
const inScope=(t,sid)=>scene!=="clinic"||t.service_session_id===sid;
const current=(sid=staffSession)=>tickets.find(t=>!t.deleted_at&&t.status==="CALLED"&&inScope(t,sid));
const waiting=(sid=staffSession)=>tickets.filter(t=>!t.deleted_at&&t.status==="WAITING"&&inScope(t,sid));
const find=id=>tickets.find(t=>t.id===id);
const ownTickets=()=>tickets.filter(t=>t.own&&!t.deleted_at);
const repairConflict=(ticket,status)=>scene==="repair"?trialRepairQueueConflict(tickets,ticket,status):null;
const repairManualCallProblem=ticket=>repairTrialHeldCallProblem(ticket)||trialCallDisplacementProblem(ticket,current(ticket?.service_session_id));
const repairConflictMessage=(ticket,other)=>"這位顧客已有有效號碼 "+other.number+"；請先處理該號碼，才能恢復 "+ticket.number+"。";
const mine=t=>t?{...t,date:t.day,slug,shop_name:tenant.name,current:current(t.service_session_id)?.number||"",ahead:trialQueueAhead(t,tickets,x=>inScope(x,t.service_session_id))}:null;
const makeTicket=(n,id,own=false,party=1)=>({id,number:tenant.queue_prefix+String(n).padStart(3,"0"),status:"WAITING",name:own?"示範顧客":"顧客 "+n,day:today(),date:today(),party,source:"WALK_IN",created_at:new Date().toISOString(),own,...(scene==="repair"?{preview_queue_round:tenant.preview_queue_round,hold_count:0}:{})});
initializeRouteState();
initializeSharedUi();
initializeStaffLayout();
initializeStaffView();
routeState.slug=slug;
serviceUnitsState.unitEnabled=()=>scene==="clinic";
lineState.lineLinkStatus="linked";lineState.lineDisplayName="示範顧客";lineState.lineConfig={messagingReady:false};
document.documentElement.dataset.storeLiveMode="realtime";
let undoBlockedByCustomer=false,undoRevision=0;
function recordTrialChange(actor){
 undoRevision++;
 // Preview undo rewinds a whole local snapshot. A newer customer write cannot
 // safely be replayed over the former staff state (slot capacity may differ).
 if(actor==="customer"){
  if(history.length)undoBlockedByCustomer=true;
  history=[];
  return;
 }
 if(actor!=="staff")throw Error("Trial mutation requires a staff or customer actor");
 undoBlockedByCustomer=false;
 history.push(structuredClone({tickets,bookings,orders,session,tenant,mineId,nextId,bookingSeq,orderSeq,detailId,detailKind}));
 if(history.length>50)history.shift();
}
function reset(){
 resetEpoch++;undoRevision++;clinicSeedDay=today();clinicWalkinRefusal=null;
 tenant.queue_prefix="R";tenant.queue_last_number=14;if(scene==="repair")tenant.preview_queue_round=1;
 repairRecall=null;trialRepairNearAlerts.clear();
 tickets=Array.from({length:3},(_,i)=>makeTicket(i+12,"demo-"+(i+12),i===2,i%3+1));tickets[0].status="CALLED";
 mineId="demo-14";nextId=15;session="MORNING";history=[];undoBlockedByCustomer=false;alerts={};queueState.queuePartySize=2;
 staffHistoryState.staffHistoryDays=14;staffLayoutState.staffUiExpanded.clear();initializeStaffView();
 editResult=null;bookingActionError=null;contactSubmitResult=null;bookingSubmitResult=null;pickupSubmitResult=null;bookings=[];orders=[];bookingSeq=3;orderSeq=3;detailId="";detailKind="";staffSession="unit1-"+today();
 if(scene==="salon"||scene==="clinic"){
  tickets=[];mineId="";const unit=trialClinicSessions().find(x=>x.id===staffSession);
  const b=F.newBooking({number:"P001",unit:scene==="clinic"?unit:null});
  bookings=[b,F.newBooking({number:"P002",name:"示範顧客二",own:false,time:"14:00",unit:scene==="clinic"?trialClinicSessions().find(x=>x.id==="unit2-"+today()):null})];
  detailId=b.id;detailKind="reservation";
  if(scene==="clinic"){
   for(const [idx,u] of F.unitList.entries()){
    const sid=u.id+"-"+today();
    for(let i=0;i<2;i++){const t=makeTicket(1+i,"clinic-"+idx+"-"+i,false,1);Object.assign(t,{number:"C"+(idx+1)+"-"+(i+1),status:i===0?"CALLED":"WAITING",service_session_id:sid,unit:u.name,session:"門診"});tickets.push(t)}
   }
  }
 }else if(scene==="breakfast"){
  tickets=[];mineId="";orders=[F.newOrder({number:"B001",items:[{...F.food[0],qty:1}],created_at:new Date(Date.now()-30000).toISOString()}),F.newOrder({number:"B002",items:[{...F.food[1],qty:1}],own:false,created_at:new Date(Date.now()-30000).toISOString()})];orders[1].status="READY";
 }
 customerTab=scene==="repair"?"progress":scene==="breakfast"?"order":scene==="clinic"?"detail":"reserve";staffTab=staffTabs[0];render("已重設試用資料。");
}
function sendBoard(visible=scene==="breakfast"?staffPickupOrders():[]){
 if(scene==="salon")return;
 if(scene==="breakfast"){
  const ordered=pickupWorkSequence(visible);
  send(board.contentWindow,{type:"qm-pickup-preview",shop:tenant.name,
    ready:ordered.filter(o=>o.status==="READY"),preparing:ordered.filter(o=>o.can_prepare&&["ACCEPTED","PREPARING"].includes(o.status)),
    pending:visible.filter(o=>o.status==="NEW").length});return
 }
 const msg={type:"qm-queue-preview",shop:tenant.name,current:current()?.number||"",upcoming:waiting().slice(0,5).map(t=>t.number)};
 if(scene==="repair")msg.recallCount=repairRecall?.count||0;
 if(scene==="clinic")msg.sessions=F.unitList.map(u=>{const sid=u.id+"-"+today();return {id:sid,unit:u.name,name:"門診",current:current(sid)?.number||"",next:waiting(sid).slice(0,5).map(t=>t.number),waiting:waiting(sid).length}});
 send(board.contentWindow,msg);
}
function setCustomerTab(tab){customerTab=tab;render()}
function snapshot(pane,visible=pane==="staff"&&scene==="breakfast"?staffPickupOrders():[]){
 return {tickets,bookings,orders:pane==="customer"?orders.filter(o=>o.own):[],staffOrders:visible,
  repairRecallCount:pane==="customer"&&scene==="repair"&&repairRecall?.id===mineId&&find(mineId)?.own?repairRecall.count:0,
  repairNearAlert:pane==="customer"&&scene==="repair"&&find(mineId)?.own?trialRepairNearAlerts.get(mineId)||null:null,
  detailId,detailKind,staffSession,session,tenant,mineId,nextId,alerts:pane==="customer"?alerts:{},customerTab,staffTab,editResult,bookingActionError:pane==="staff"?bookingActionError:null,clinicSeedDay,contactSubmitResult:pane==="customer"?contactSubmitResult:null,bookingSubmitResult:pane==="customer"?bookingSubmitResult:null,pickupSubmitResult,clinicWalkinRefusal:pane==="customer"?clinicWalkinRefusal:null,pickupSlotUsage:scene==="breakfast"?pickupUsage():null,canUndo:pane==="staff"&&history.length>0,undoBlockedByCustomer:pane==="staff"&&undoBlockedByCustomer,undoRevision:pane==="staff"?undoRevision:null,resetEpoch}
}
let remoteCanUndo=false,resetEpoch=0,salonNoShowTimer=0;
function scheduleTrialSalonNoShow(){
 // Refresh the disabled choices in place, without re-rendering the staff's
 // search form, changing a booking, or contacting any service.
 clearTimeout(salonNoShowTimer);
 if(scene!=="salon"||staffTab!=="bookings")return;
 const now=Date.now();
 let next=Infinity;
 for(const note of root.querySelectorAll("[data-trial-salon-no-show-until]")){
  const option=note.closest(".staff-record")?.querySelector('input[data-status-kind="reservation"][value="NO_SHOW"]');
  const booking=bookings.find(b=>b.id===option?.dataset.id&&!b.deleted_at);
  if(!booking)continue;
  const until=F.trialSalonNoShowUntil(booking,now);
  if(until)next=Math.min(next,until);
  else{option.disabled=false;note.remove();}
 }
 if(Number.isFinite(next))salonNoShowTimer=setTimeout(scheduleTrialSalonNoShow,Math.max(1,next-now));
}
const trialClinicOpenCheckins=tickets=>tickets.filter(t=>t.own&&t.source==="RESERVATION"&&t.reservation_id);
function addTrialClinicCheckinLinks(anchor,tickets,message){
 if(!anchor||!tickets.length)return;
 const notice=document.createElement("div"),intro=document.createElement("p"),actions=document.createElement("div");
 notice.className="notice";notice.dataset.trialClinicCheckins="";
 intro.setAttribute("role","status");intro.textContent=message;actions.className="staff-actionbar";
 for(const ticket of tickets){
  const button=document.createElement("button");button.type="button";button.className="btn outline";
  button.textContent="查看候診 "+ticket.number+(ticket.unit?"（"+ticket.unit+"）":"");
  button.dataset.act="open-linked-ticket";button.dataset.ticket=ticket.id;actions.append(button);
 }
 notice.append(intro,actions);anchor.after(notice);
}

const trialGuestHold=()=>scene==="repair"&&pane==="customer"&&customerTab==="progress"?repairTrialGuestHold(find(mineId)):null;
function refreshTrialGuestHold(){
 const notice=root.querySelector("[data-trial-guest-hold]"),hold=trialGuestHold();
 // Update only the private text. Do not move focus, request data or change a
 // ticket when the deadline arrives.
 if(hold&&notice?.dataset.trialGuestHold===hold.id){
  notice.outerHTML=renderTrialGuestHold(hold);
  scheduleQueueHoldRefresh(refreshTrialGuestHold);
 }
}
function describeTrialHoldBudget(anchor,ticket,staffOnly=false,control=null){
 if(!anchor||!ticket||ticket.deleted_at)return;
 if(!staffOnly&&(!ticket.own||!["WAITING","HOLD"].includes(ticket.status)))return;
 const {used,max,remaining}=repairTrialHoldBudget(ticket);
 if(staffOnly&&remaining)return;
 const blocked=remaining===0;
 const note=document.createElement("p");
 note.className=staffOnly?"staff-help":"notice";
 note.dataset.trialHoldAllowance="";
 note.textContent=staffOnly?"已使用 "+used+"／"+max+" 次保留，不能再保留此號碼。":
  "本號碼已使用 "+used+"／"+max+" 次保留。"+(blocked&&ticket.status==="WAITING"?"已達試用上限，您仍在候位。":"");
 anchor.after(note);
 if(control&&blocked){
  note.id="trial-repair-hold-budget-"+ticket.id;
  control.disabled=true;
  control.setAttribute("aria-describedby",note.id);
 }
}
function render(message="",preservePickupDraftInput=false){
 if(!pane){
   // Repeat cues belong to the current call episode, not the serial printed on the ticket.
   if(repairRecall&&repairRecall.id!==current()?.id)repairRecall=null;
   if(scene==="repair")captureTrialRepairNearAlerts(tickets,alerts,trialRepairNearAlerts);
   const now=Date.now();
   const available=scene==="breakfast"?staffPickupOrders(now):[];
   send(staffFrame.contentWindow,{type:"qm-preview-state",state:snapshot("staff",available)});
   send(customerFrame.contentWindow,{type:"qm-preview-state",state:snapshot("customer")});
   sendBoard(available);
   feedback.textContent=(message?message+"｜":"")+(scene==="breakfast"?"待接單 "+available.filter(o=>o.status==="NEW").length+" 筆":scene==="salon"?"待報到 "+bookings.filter(b=>b.status==="CONFIRMED"&&!b.deleted_at).length+" 筆":"目前叫號："+(current()?.number||"尚未叫號")+"｜候位 "+waiting().length+" 組");
   if(pickupTimer)clearTimeout(pickupTimer);
   const nextGrace=Math.min(...orders.map(o=>trialPickupHandoff(o,now).next));
   const nextPrep=Math.min(...orders.filter(o=>o.scheduled&&["NEW","ACCEPTED"].includes(o.status)).map(o=>pickupPreparation(o,now).at).filter(x=>x>now));
   const next=Math.min(nextGrace,nextPrep);
   if(Number.isFinite(next))pickupTimer=setTimeout(()=>render(Date.now()>=nextGrace?"新訂單已交給店家":""),Math.min(2147483647,Math.max(1,next-now+10)));
   return;
 }
 const open=tickets.filter(t=>!t.deleted_at&&!["COMPLETED","CANCELLED"].includes(t.status));
 const done=tickets.filter(t=>!t.deleted_at&&["COMPLETED","CANCELLED"].includes(t.status));
 staffState.staff={tenant,role:"OWNER",active_tickets:open,processed_tickets:done,deleted_tickets:tickets.filter(t=>t.deleted_at),pending_reservations:bookings.filter(b=>!b.deleted_at&&["CONFIRMED","CHECKED_IN"].includes(b.status)),processed_reservations:bookings.filter(b=>!b.deleted_at&&!["CONFIRMED","CHECKED_IN"].includes(b.status)),deleted_reservations:bookings.filter(b=>b.deleted_at),queue_session:{code:session}};
 const selected=find(mineId),visible=mine(selected?.own&&!selected.deleted_at?selected:null),own=ownTickets().map(mine);
 const myBookings=bookings.filter(b=>b.own&&!b.deleted_at).map(b=>({...b,slug,shop_name:tenant.name})),myOrders=orders.filter(o=>o.own).map(o=>({...o,slug,shop_name:tenant.name}));
 customerState.customer={tenant,my_tickets:own,my_reservations:myBookings,menu_items:scene==="salon"?F.salonItems:[],current:current()?.number||"",waiting:waiting().length,queue_session:{code:session}};
 crossStoreState.customerActivity={tickets:own,reservations:myBookings,orders:myOrders};
 if(scene==="clinic"){
  serviceUnitsState.unitConfig={multi:true,picker:true,linked:true,units:F.unitList,sessions:trialClinicSessions(bookings,routeState.day)};
  serviceUnitsState.unitStaffSession=staffSession;
  if(pane==="customer"&&customerTab==="reserve")updateTrialClinicWindowChoice();
  else serviceUnitsState.trialReserveExplicitChoice=false;
 }
 if(scene==="salon")F.setupSlots(bookings);
 const catalog={settings:F.pickupSettings,items:F.food,slots:pickupSlotsFor(F.pickupState.day),orders:myOrders};
 if(scene==="breakfast"){F.pickupState.customer=catalog;F.pickupState.customerHistory={orders:myOrders,total:myOrders.length};F.pickupState.staff={settings:F.pickupSettings,orders:staffOrders,can_update:true}}
 routeState.detailId=detailId;routeState.detailKind=detailKind;
 if(staffTab==="calendar")F.setupCalendar(bookings,slug,trialCalendarUnit);
 crossStoreState.crossLastSuccessAt=new Date().toISOString();crossStoreState.crossLastSuccessShop=slug;
 queueState.progressTicketId=mineId;queueState.queueNearAlertSettings=alerts;
 if(visible&&!Object.hasOwn(alerts,visible.id))alerts[visible.id]=0;
 routeState.view=pane;routeState.customerTab=customerTab;staffState.staffTab=staffTab;
 document.body.dataset.portal=pane;document.body.dataset.customerTab=pane==="customer"?customerTab:"";
 const scroll=window.scrollY;
 if(pane==="staff"){
   const pickupHistory=scene==="breakfast"?trialPickupHistoryLookup(staffOrders,pickupFilter,pickupHistoryDraft,pickupHistoryQuery):null;
   root.innerHTML=renderStaffWorkspace(pickupHistory?{...pickupHistory,filter:pickupFilter,page:1,status:"ready",allowsStatus:followsPreparation}:null,
    scene==="salon"?F.trialSalonNoShowUntil:null,
    scene==="clinic"?{units:F.unitList,unitId:trialCalendarUnit}:null,"anonymous-trial-staff");
   scheduleTrialSalonNoShow();
   if(scene==="breakfast"&&pickupAudioError){
    const notice=document.createElement("p");notice.className="alert";notice.setAttribute("role","alert");
    notice.textContent=pickupAudioError;
    root.querySelector('[data-act="pickup-sound-toggle"]')?.closest(".staff-actionbar")?.after(notice);
   }
   enhanceStaffUI();
   if(staffTab==="bookings")trialBookingHistory?.render();
   if(["bookings","queue"].includes(staffTab)&&(remoteCanUndo||undoBlockedByCustomer)){
    // The real button requires a verified tenant, staff identity and RPC receipt.
    // This standalone trial only renders its own in-memory undo, not a fake login.
    const panel=document.createElement("section"),title=document.createElement("h2");
    panel.className="card";panel.dataset.previewStaffUndo="";
    title.textContent="試用還原";panel.append(title);
    if(remoteCanUndo){
     const button=document.createElement("button");
     button.type="button";button.className="btn secondary";button.dataset.act="undo-staff";
     button.dataset.undoRevision=String(undoRevision);button.textContent="還原上一步";panel.append(button);
    }else{
     const notice=document.createElement("p");
     notice.className="notice";notice.dataset.previewUndoBlocked="";notice.setAttribute("role","status");
     notice.textContent="顧客已有新的操作，無法還原較早的店員操作，以免覆蓋顧客紀錄。";panel.append(notice);
    }
    root.prepend(panel);
   }
   if(scene==="repair"&&staffTab==="queue")scheduleQueueHoldRefresh(render);
   if(staffTab==="bookings")for(const input of root.querySelectorAll('input[data-status-kind="reservation"]')){
    const booking=bookings.find(row=>row.id===input.dataset.id);
    if(booking)input.dataset.trialBookingScope=trialBookingDeskScope(booking);
   }
   if(staffTab==="bookings"&&bookingActionError){
    const id=CSS.escape(bookingActionError.id);
    const card=root.querySelector('[data-delete-kind="reservation"][data-id="'+id+'"]')?.closest(".staff-record");
    const alert=document.createElement("p");alert.className="alert";alert.setAttribute("role","alert");
    alert.textContent=bookingActionError.message;
    if(card)card.querySelector(".staff-record-head").after(alert);
    else root.prepend(alert);
   }
   if(scene==="clinic"&&staffTab==="queue"){
    const lockedCards=new Set();
    for(const input of root.querySelectorAll('input[data-status-kind="ticket"]')){
     if(trialClinicQueueStatusAllowed(find(input.dataset.id),input.value,bookings))continue;
     input.disabled=true;
     lockedCards.add(input.closest(".staff-record"));
    }
    for(const card of lockedCards)if(card){
     const note=document.createElement("p");note.className="staff-help";
     note.textContent="原預約未報到；如需恢復候位，請先在預約頁修正報到狀態。";card.append(note);
    }
   }
   if(staffTab==="queue"){
    for(const deletion of root.querySelectorAll('input[data-delete-kind="ticket"]')){
     const ticket=find(deletion.dataset.id);
     if(ticket?.status!=="CANCELLED"||ticket.preview_guest_cancelled!==true)continue;
     const note=document.createElement("p");note.className="staff-help";
     note.textContent="顧客自行取消（試用）";
     deletion.closest("article.staff-record")?.querySelector(".staff-record-head")?.after(note);
    }
   }
   if(scene==="repair"&&staffTab==="queue"){
    for(const card of root.querySelectorAll("article.staff-record")){
     const deletion=card.querySelector('input[data-delete-kind="ticket"]');
     const ticket=find(deletion?.dataset.id);
     if(ticket?.status==="CALLED"&&ticket.preview_arrived){
      const note=document.createElement("p");note.className="staff-help";note.dataset.trialArrival="";note.setAttribute("role","status");
      note.textContent="顧客已回報到場（試用）";card.querySelector(".staff-record-head")?.after(note);
     }
     describeTrialHoldBudget(card.querySelector(".staff-record-head"),ticket,true,
      card.querySelector('input[data-status-kind="ticket"][value="HOLD"]'));
     const manualCallProblem=repairManualCallProblem(ticket);
     if(manualCallProblem){
      const choice=card.querySelector('input[data-status-kind="ticket"][value="CALLED"]');
      if(choice){
       const note=document.createElement("p");note.className="staff-help";note.id="repair-trial-manual-call-"+ticket.id;
       note.dataset.previewRepairCurrentCall="";
       note.textContent=manualCallProblem;choice.disabled=true;choice.setAttribute("aria-describedby",note.id);
       card.querySelector(".staff-record-head")?.after(note);
      }
     }
     const blocker=repairConflict(ticket,ticket?.deleted_at?ticket.status:"WAITING");
     if(!blocker)continue;
     let locked=false;
     if(ticket.deleted_at){deletion.disabled=true;locked=true;}
     for(const choice of card.querySelectorAll('input[data-status-kind="ticket"]')){
      if(repairConflict(ticket,choice.value)){choice.disabled=true;locked=true;}
     }
     if(locked){
      const note=document.createElement("p");note.className="staff-help";
      note.textContent=repairConflictMessage(ticket,blocker);card.append(note);
     }
    }
   }
   if(supportsSelectedCall()){
    const pending=current(),buttons=[...root.querySelectorAll('[data-act="call-selected"]')];
    if(pending&&buttons.length){
     const note=document.createElement("p");note.id="preview-selected-call-blocked";note.className="staff-help";
     note.textContent=trialSelectedCallProblem(find(buttons[0].dataset.id),pending,"");
     const panel=buttons[0].closest(".card"),heading=panel?.querySelector(":scope > h2");
     if(heading)heading.after(note);else panel?.prepend(note);
     for(const button of buttons){button.disabled=true;button.setAttribute("aria-describedby",note.id)}
    }
   }
   // Keep the real menu visible, but clearly mark out-of-scope features.
   for(const b of root.querySelectorAll('[data-nav="staff"]')){
    if(!staffTabs.includes(b.dataset.tab)){b.disabled=true;b.dataset.previewUnavailable="true";b.title="此功能不在本產業試用範圍";}
   }
   // The standalone app uses fixed bottom navigation; an auto-height iframe must
   // keep the actual navigation buttons inside its content flow instead.
   const nav=root.querySelector(".staff-mobile-nav");
   if(nav){const buttons=staffTabs.map(tab=>nav.querySelector('[data-nav="staff"][data-tab="'+tab+'"]')).filter(Boolean);nav.replaceChildren(...buttons);nav.style.setProperty("--trial-nav-count",String(buttons.length));root.querySelector(".layout")?.before(nav)}
 }else if(pane==="customer"){
   const receipt=$("booking-receipt-overlay");
   if(receipt&&receipt.receiptScope!==trialReceiptScope(trialReceiptRecord(receipt.receiptBookingId)))closeBookingReceipt(false);
   const progress={
     // A matched room with no current call is not a reason to use the desk's selected room.
     current:visible?visible.current:current()?.number||"",
     unit_name:visible?.unit,session_name:visible?.session,mine:visible
   };
   const editable=editableTrialBooking(F.bookingState.editingBookingId);
   const previewEdit=editable?{
     slots:trialEditSlots(editable,F.bookingState.editDate),error:editError,pending:!!pendingEdit,
     originalRoom:scene==="clinic"?editable.unit:""
   }:null;
   const html=customerRender({data:progress,at:new Date().toISOString(),nearAlertTrial:scene==="repair"?{event:personalRepairNearAlert}:null,trialGuestHold:trialGuestHold()},scene==="breakfast"?{data:catalog,settings:catalog.settings,orders:myOrders,failed:false,reorderFromReceipt:true}:null,previewEdit);
   if(!preservePickupDraftInput||!updatePickupDraftAroundInput(root,html))root.innerHTML=html;
   if(scene==="clinic"&&customerTab==="detail"){
    const heading=root.querySelector('[data-customer-detail="reservation"] .customer-detail-heading');
    const otherCheckins=trialClinicOpenCheckins(open).filter(t=>t.reservation_id!==detailId);
    addTrialClinicCheckinLinks(heading,otherCheckins,"另有預約已報到。您可先留在這筆預約，或另開候診進度。");
    const editButton=root.querySelector('[data-act="edit-book"]');
    if(editButton&&!editableTrialBooking(detailId)){
     editButton.disabled=true;editButton.title="這筆試用預約已發出候診號碼，請聯絡櫃台。";
    }
   }
   if(scene==="clinic"&&customerTab==="queue"){
    const form=root.querySelector('[data-act="unit-take"]')?.closest(".card"),heading=form?.querySelector("h2");
    const slot=F.selectedUnitSession("queue");
    if(heading&&slot){
     const date=document.createElement("p");date.className="small";date.dataset.trialClinicWalkinDate="";
     date.textContent="取號日期："+slot.date+"（台灣時間）";heading.after(date);
    }
    if(heading&&clinicWalkinRefusal?.sessionId===serviceUnitsState.unitSessionChoice){
     const note=document.createElement("p");note.className="alert";note.dataset.trialClinicWalkinRefusal="";
     note.setAttribute("role","alert");note.textContent=clinicWalkinRefusal.message;heading.after(note);
    }
   }
   if(scene==="clinic"&&customerTab==="progress"&&visible){
    const otherCheckins=trialClinicOpenCheckins(open).filter(t=>t.id!==visible.id);
    addTrialClinicCheckinLinks(root.querySelector(".queue-board-note"),otherCheckins,
     "另有預約已報到；目前仍顯示這張號碼的進度，可自行切換。");
   }
   if(scene==="clinic"&&customerTab==="reserve"){
    if(clinicRechooseWindow){
     const original=F.unitList.find(unit=>unit.id===clinicRechooseWindow)?.name||"原選診間";
     const note=document.createElement("p");note.className="notice";note.dataset.trialClinicWindowChoice="";
     note.setAttribute("role","status");
     note.textContent=original+"的可約場次或名額已變更；請重新選擇診間，再確認預約。尚未建立新預約，填過的資料仍在。";
     root.querySelector("#customer-day")?.after(note);
    }
    const heading=root.querySelector("#customer-day")?.closest(".card")?.querySelector("h2");
    addTrialClinicCheckinLinks(heading,trialClinicOpenCheckins(open),"已有診間完成報到。目前的預約資料仍在，可隨時查看候診。");
   }
   if(["salon","clinic"].includes(scene)&&customerTab==="reserve"){
    if(bookingTimingNotice){
     const notice=document.createElement("p");notice.className="alert";notice.dataset.trialBookingError="";
     notice.setAttribute("role","alert");notice.tabIndex=-1;notice.textContent=bookingTimingNotice;
     const anchor=scene==="clinic"?root.querySelector('[data-act="unit-book-review"],[data-act="unit-book-final"]')?.closest(".staff-actionbar"):root.querySelector(".slots");
     anchor?.before(notice);
    }
    const submit=root.querySelector('[data-act="book-final"],[data-act="unit-book-final"]');
    if(submit&&bookingSubmission)submit.disabled=true;
   }
   if(scene==="breakfast"&&customerTab==="order"){
    const panel=root.querySelector("[data-pickup-review-controls]");
    for(const [message,style] of [[pickupTimingNotice,"alert"],[pickupRepeatNotice,"notice"]]){
     if(!message)continue;
     const notice=document.createElement("p");notice.className=style;notice.setAttribute("role","status");
     notice.textContent=message;panel?.prepend(notice);
    }
    if(pickupSubmitRequest){const submit=panel?.querySelector('[data-act="pickup-submit"]');if(submit)submit.disabled=true}
   }
   if(scene==="repair"){
    if(customerTab==="progress"&&visible){
     describeTrialHoldBudget(root.querySelector(".queue-board-note"),visible,false,root.querySelector('[data-act="hold-my-number"]'));
    }else for(const control of root.querySelectorAll('[data-act="hold-my-number"],[data-act="resume-my-number"]')){
     describeTrialHoldBudget(control,find(control.dataset.id),false,control.dataset.act==="hold-my-number"?control:null);
    }
   }
   if(scene==="repair"&&visible?.status==="CALLED"&&customerTab==="progress"){
    if(personalRepairRecall){
     const note=document.createElement("p");note.className="notice";note.dataset.trialRecallGuest="";
     note.setAttribute("role","status");note.textContent="店家再次叫到您的 "+visible.number+"（第 "+personalRepairRecall+" 次），請依現場指示。";
     root.querySelector(".queue-board-note")?.before(note);
    }
    if(visible.preview_arrived){
     const cue=root.querySelector(".queue-board-note");
     const notice=document.createElement("p");notice.className="notice";notice.setAttribute("role","status");
     notice.textContent="到場回報已同步給試用櫃台；請等櫃台安排。";
     if(cue){cue.textContent="已叫到您的號碼。";cue.after(notice);}
    }else{
     const button=document.createElement("button");button.type="button";button.className="btn primary";
     button.textContent="我已到場（試用）";button.dataset.act="report-trial-arrival";button.dataset.id=visible.id;
     root.querySelector(".queue-board .staff-actionbar")?.prepend(button);
    }
   }
   if(scene==="repair"&&visible?.status==="HOLD"&&visible.hold_until){
    const end=new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(visible.hold_until));
    root.querySelector(".queue-board-note")?.append(" 試用保留至 "+end+"（台灣時間）；到期不會直接叫號，店家下一次一般叫號時會排回隊尾。");
   }
   syncPickupCancellationClock();
   if(!mineId){for(const b of root.querySelectorAll('[data-act="cross-current-store"]'))b.disabled=true}
   if(scene==="repair")scheduleQueueHoldRefresh(refreshTrialGuestHold);
 }else root.replaceChildren();
 // No operational link may escape the fixture to a real store.
 for(const link of root.querySelectorAll("a[href]")){
   const href=link.getAttribute("href")||"";
   if(href.includes("board.html")){link.href="#board-panel";link.removeAttribute("target");link.dataset.previewRole="board";}
   else if(link.classList.contains("customer-shop-avatar")){link.href="#root";link.dataset.previewCustomerTab="home";}
   else {link.removeAttribute("href");link.setAttribute("aria-disabled","true");link.dataset.previewUnavailable="true";link.title="此連結不在本次試用範圍";}
 }
 // Explicitly disable features outside this isolated trial rather than leave fake actions.
 const allowed=pane==="staff"?staffActions:customerActions;
 const local=pane==="staff"?localStaff:localCustomer;
 for(const b of root.querySelectorAll("button[data-act]")){
  const contact=pane==="customer"&&b.dataset.act==="edit-book-contact"&&currentTrialContact(b.dataset.id);
  if(b.dataset.act==="booking-receipt"&&trialReceiptRecord(b.dataset.id))continue;
  if(b.dataset.act==="booking-ics"&&trialCalendarRecord(b.dataset.id)){
   b.textContent="下載試用行事曆（ICS）";b.title="下載示範檔案，不會新增到您的行事曆或自動同步。";continue;
  }
  if(!contact&&!allowed.has(b.dataset.act)&&!local.has(b.dataset.act)){b.disabled=true;b.title="此功能不在本次試用範圍";b.dataset.previewUnavailable="true"}
 }
 window.scrollTo(0,scroll);
 if(pane){const n=Math.ceil(root.getBoundingClientRect().height+parseFloat(getComputedStyle(root).marginTop||0)+parseFloat(getComputedStyle(root).marginBottom||0)+32);send(parent,{type:"qm-preview-pane-height",height:n})}
}
function markTrialCalled(ticket){
 const prior=current(ticket.service_session_id);
 if(prior&&prior!==ticket)prior.status="PASSED";
 delete ticket.preview_arrived;ticket.status="CALLED";
}
function applyCall(ticket){
 markTrialCalled(ticket);render("已叫號 "+ticket.number+"，三端同步更新。");
}
function call(ticket){
 if(!ticket||ticket.deleted_at||ticket.status!=="WAITING")return;
 recordTrialChange("staff");applyCall(ticket);
}
function changeStatus(ticket,status,actor){
 if(!ticket||ticket.deleted_at||ticket.status===status||scene==="clinic"&&!trialClinicQueueStatusAllowed(ticket,status,bookings))return;
 // A targeted status edit must not implicitly replace another active call.
 // The explicitly chosen "叫下一位" action still uses the normal queue workflow.
 const manualCallProblem=scene==="repair"&&status==="CALLED"?repairManualCallProblem(ticket):"";
 if(manualCallProblem){render(manualCallProblem);return;}
 const blocker=repairConflict(ticket,status);
 if(blocker){render(repairConflictMessage(ticket,blocker));return;}
 const holding=scene==="repair"&&status==="HOLD";
 const budget=holding?repairTrialHoldBudget(ticket):null;
 if(holding&&!budget.remaining){render(ticket.number+" 已用完本號碼的保留次數，未變更候位狀態。");return;}
 const previous=ticket.status;recordTrialChange(actor);if(ticket.withdrawn_by_booking)ticket.withdrawn_by_booking=false;if(status==="CALLED")markTrialCalled(ticket);
 if(holding){ticket.hold_count=budget.used+1;ticket.hold_until=repairTrialHoldUntil();}
 else if(scene==="repair"&&previous==="HOLD")ticket.hold_until=null;
 ticket.status=status;
 if(status==="CANCELLED"&&actor==="customer")ticket.preview_guest_cancelled=true;
 else delete ticket.preview_guest_cancelled;
 if(status==="WAITING"&&(["HOLD","PASSED"].includes(previous)||scene==="repair"&&["CANCELLED","COMPLETED"].includes(previous))){tickets=tickets.filter(t=>t!==ticket);tickets.push(ticket)}render("已更新 "+ticket.number+" 狀態。");
}
function followClinicCheckin(ticket){
 if(!shouldFollowTrialClinicCheckin(ticket,{tab:customerTab,detailKind,detailId,currentTicket:find(mineId)}))return;
 mineId=ticket.id;customerTab="progress";
}
function syncClinicBookingQueue(booking){
 const transition=trialClinicQueueTransition(booking,tickets);
 if(transition.kind==="none")return;
 if(transition.kind==="issue"){
  const t=makeTicket(nextId++,"linked-"+booking.id,booking.own,booking.party);
  Object.assign(t,{number:"C"+(booking.service_unit_id==="unit2"?2:1)+"-"+nextId,
   reservation_id:booking.id,source:"RESERVATION",service_session_id:booking.service_session_id,unit:booking.unit,session:booking.session});
  tickets.push(t);
  followClinicCheckin(t);
  return;
 }
 const t=transition.ticket;
 Object.assign(t,{status:transition.status,withdrawn_by_booking:transition.withdrawn});
 if(transition.kind==="restore"){
  tickets=tickets.filter(row=>row!==t);
  tickets.push(t);
  followClinicCheckin(t);
 }
}
// Carry the exact appointment state printed on a staff control, without
// copying name or telephone. The coordinator also rejects an old trial round.
function trialBookingDeskScope(booking){
 return JSON.stringify([resetEpoch,booking.id,booking.day,booking.time,booking.status,booking.party,
  booking.service_session_id||null,booking.deleted_at||null,booking.updated_at||null]);
}
// Parent is the sole owner of ticket data; children send user intents only.
const staffActions=new Set(["staff-tab","staff-session","booking-status","booking-delete","pickup-status","pickup-refresh","unit-call","unit-recall","call","call-selected","recall","undo-staff","set-queue-session","save-number-prefix","reset-serial","status","delete"]);
const customerActions=new Set(["create-booking","edit-trial-booking","edit-booking-contact","cancel-booking","open-detail","detail-back","unit-take","pickup-order","pickup-cancel","hold-my-number","resume-my-number","cancel-my-number","queue-refresh","report-trial-arrival","cross-refresh","cross-back","open-cross-ticket","take","save-queue-near-alert","customer-tab"]);
const localStaff=new Set(["staff-show-more","noop-queue-session","apply-booking-filter","clear-booking-filter","calendar-mode","calendar-today","calendar-jump","calendar-day","calendar-prev","calendar-next","calendar-refresh","pickup-refresh","pickup-history-filter","pickup-history-search-clear","pickup-history-retry","pickup-kitchen-toggle"]);
const localCustomer=new Set(["book","book-final","book-back","unit-book-review","unit-book-final","unit-book-back","unit-choose","refresh-service-slots","cancel-my-book","open-cross-booking","open-cross-order","open-linked-ticket","pickup-method","pickup-qty","pickup-review","pickup-review-back","pickup-submit","pickup-refresh","pickup-repeat","detail-refresh","detail-history","customer-detail-back","detail-back","unit-home-select"]);
if(scene==="breakfast"&&pane==="staff")for(const action of ["pickup-kitchen-fullscreen","pickup-sound-toggle"])localStaff.add(action);
if(["salon","clinic"].includes(scene))
 for(const action of ["edit-book","close-book-edit","save-book-edit"])localCustomer.add(action);
if(["salon","clinic"].includes(scene))for(const action of ["open-calendar-booking","back-calendar-booking"])localStaff.add(action);
if(scene==="salon")for(const action of trialHistoryActions)localStaff.add(action);
function command(source,el){
 const action=el.act,ticket=find(el.id);
 if(!(source==="staff"?staffActions:customerActions).has(action))return;
 if(action==="staff-tab"){if(staffTabs.includes(el.tab)){staffTab=el.tab;render()}return}
 if(action==="staff-session"){if(scene==="clinic"&&trialClinicSessions(bookings).some(x=>x.id===el.value&&x.date===today())){staffSession=el.value;render()}return}
 if(action==="unit-call"||action==="unit-recall"){
  if(scene!=="clinic")return;
  // Match the submitted toolbar session, and re-check the same Taipei cutoff
  // as the counter UI. A left-open tab must not call a now-closed queue.
  const target=el.session===staffSession&&trialClinicSessions().find(s=>s.id===el.session);
  if(staffTab!=="queue"||!staffSessionCurrent(target)){
   const reason=target?"試用場次已結束，沒有叫號。請選擇仍開放的場次。":"試用操作隊列已切換，沒有叫號。請重新核對場次。";
   render(reason);return;
  }
  if(action==="unit-call")call(waiting(target.id)[0]);
  else{
   const active=current(target.id);
   render(active&&active.id===el.id?"已模擬再次叫號":"試用叫號已變更，沒有再次叫號。");
  }
  return;
 }
 if(action==="booking-status"||action==="booking-delete"||action==="cancel-booking"){
  const b=bookings.find(x=>x.id===el.id);if(!b||source==="customer"&&(!b.own||b.status!=="CONFIRMED"))return;
  const v=action==="cancel-booking"?"CANCELLED":el.value;
  if(source==="staff"&&action==="booking-status"&&el.bookingScope!==trialBookingDeskScope(b)){
   const state=b.deleted_at?"顧客端已隱藏":customerServiceLabel("reservation",b.status);
   const message="試用預約 "+b.number+" 已更新，最新為 "+b.day+" "+b.time+"（"+state+"）；沒有變更狀態。請核對後再操作。";
   bookingActionError={id:b.id,message};render(message);return;
  }
  if(scene==="salon"&&action==="booking-status"&&v==="NO_SHOW"&&F.trialSalonNoShowUntil(b)){
   render("預約 "+b.number+" 的時段尚未開始，沒有標記未到。");return;
  }
  const counts=scene==="clinic"?clinicConsumesSeat:salonCountsTowardCapacity;
  const restoring=action==="booking-delete"?b.deleted_at&&!el.checked&&counts(b.status):
   !b.deleted_at&&!counts(b.status)&&counts(v);
  bookingActionError=null;
  if(restoring){
   let message="";
   if(scene==="clinic")message=clinicRestoreProblem(b,trialClinicSessions(bookings,b.day));
   if(scene==="salon"){
    const remaining=salonSlotRemaining(bookings,b.day,b.time,b.id);
    if(remaining<b.party)message="原時段剩 "+remaining+" 位，少於這筆預約的 "+b.party+" 位；預約 "+b.number+" 未恢復。";
   }
   if(message){bookingActionError={id:b.id,message};render(message);return}
  }
  if(action==="booking-delete"){recordTrialChange("staff");b.deleted_at=el.checked?new Date().toISOString():null}
  else{if(!["CONFIRMED","CHECKED_IN","COMPLETED","NO_SHOW","CANCELLED"].includes(v)||b.day>today()&&!["CONFIRMED","CANCELLED"].includes(v))return;
   recordTrialChange(source);b.status=v;
  }
  if(scene==="clinic")syncClinicBookingQueue(b);
  render("預約狀態已同步");return
 }
 if(action==="create-booking"){
  const tracksReceipt=["salon","clinic"].includes(scene),request=el.request;
  if(tracksReceipt&&(typeof request!=="string"||!request||bookingSubmitResult?.request===request))return;
  const retry="沒有建立預約。原填資料已保留，請改選時段。";
  const reject=error=>{if(tracksReceipt){bookingSubmitResult={request,error};render()}};
  const phone=normalizeBookingPhone(el.phone);
  if(tracksReceipt&&customerTab!=="reserve")return reject("已離開預約頁，沒有建立預約。");
  if(!["salon","clinic"].includes(scene)||!el.name?.trim()||!/^09\d{8}$/.test(phone)||!Number.isInteger(el.party)||el.party<1||el.party>20)
   return reject("資料未通過檢查，沒有建立預約。請核對姓名、手機與人數。");
  if(el.day<today())return reject("所選日期已過，"+retry);
  const unit=scene==="clinic"?trialClinicSessions(bookings,el.day).find(x=>x.id===el.session&&x.date===el.day):null;
  const time=unit?.start||el.time;
  if(scene==="clinic"&&!unit||!time)return reject("沒有選到可預約的時段，"+retry);
  if(Date.parse(el.day+"T"+time+":00+08:00")<=Date.now())return reject("所選時段已過，"+retry);
  const slot=unit?null:F.salonSlots(bookings,el.day).find(x=>x.time===time);
  if(!unit&&!slot)return reject("所選時段已不開放，"+retry);
  if(unit?unit.booked+el.party>unit.capacity:!bookingEditPartyFits(slot,el.party))return reject("所選時段名額不足，"+retry);
  const selectedItems=F.salonItems.filter(x=>(el.items||[]).includes(x.id)).map(x=>({...x}));
  recordTrialChange("customer");const b=F.newBooking({number:"P"+String(bookingSeq++).padStart(3,"0"),name:el.name.slice(0,80),phone,date:el.day,time,party:el.party,unit,selected_items:selectedItems});
  if(scene==="salon")b.preview_salon_estimate=true;
  bookings.push(b);detailKind="reservation";detailId=b.id;customerTab="detail";
  if(tracksReceipt)bookingSubmitResult={request,bookingId:b.id,error:""};
  render("已建立預約 "+b.number);return
 }
 if(action==="edit-booking-contact"){
  if(typeof el.request!=="string"||!el.request)return;
  const booking=currentTrialContact(el.id),fields=trialContactFields(el.name,el.phone,normalizeBookingPhone);
  const error=!booking?"預約目前已無法修改。":!fields?"請填寫有效的預約姓名與有效的台灣手機。":"";
  const unchanged=!error&&!trialContactChanged(booking,fields);
  contactSubmitResult={request:el.request,id:el.id,error,unchanged};
  // Same normalized values are not a customer mutation and must not discard the staff undo.
  if(error){render();return}
  if(unchanged){render("預約 "+booking.number+" 的聯絡資料未變更。");return}
  recordTrialChange("customer");Object.assign(booking,fields,{updated_at:new Date().toISOString()});
  render("已更新預約 "+booking.number+" 的聯絡資料");return
 }
 if(action==="edit-trial-booking"){
  if(typeof el.request!=="string"||!el.request||editResult?.request===el.request)return;
  const b=editableTrialBooking(el.id);
  const slot=b?trialEditSlots(b,el.day).find(s=>(scene==="clinic"?s.id:s.time)===el.time):null;
  const done=bookingEditPartyFits(slot,el.party);
  editResult={request:el.request,id:el.id,done};
  if(!done){render("試用改期未儲存");return}
  recordTrialChange("customer");Object.assign(b,{day:el.day,date:el.day,time:slot.time,party:el.party,updated_at:new Date().toISOString(),
   ...(scene==="clinic"?{session_id:slot.id,service_session_id:slot.id}:{})});
  render("試用預約 "+b.number+" 已改期");return
 }
 if(action==="open-detail"){const row=(el.kind==="order"?orders:bookings).find(x=>x.id===el.id&&x.own&&!x.deleted_at);if(row){detailKind=el.kind;detailId=row.id;customerTab="detail";render()}return}
 if(action==="detail-back"){setCustomerTab("mine");return}
 if(action==="unit-take"){
  if(scene!=="clinic"||customerTab!=="queue")return;
  const displayed=typeof el.session==="string"?el.session:"";
  const parts=/^([^-]+)-(\d{4}-\d{2}-\d{2})$/.exec(displayed);
  const room=F.unitList.find(row=>row.id===parts?.[1]);
  const u=room?trialClinicSessions(bookings,parts[2]).find(row=>row.id===displayed):null;
  // Apply the shared opening window to the exact session shown on the button.
  if(!unitSessionAvailable(u,"queue",F.unitList)){
   const original=u&&room?room.name+" "+u.date+" 的原場次":"原選診間場次";
   const message=original+" 已停止取號，沒有建立號碼。人數已保留，請重新選擇開放場次。";
   clinicWalkinRefusal={sessionId:displayed,message};render(message);return;
  }
  if(!Number.isInteger(el.party)||el.party<1||el.party>20)return;
  clinicWalkinRefusal=null;
  const existing=existingUnitTicket(ownTickets(),u.id);
  if(existing){mineId=existing.id;setCustomerTab("progress");return;}
  recordTrialChange("customer");
  const t=makeTicket(nextId++,"clinic-new-"+nextId,true,el.party);
  Object.assign(t,{number:"C"+(u.unit_id==="unit2"?2:1)+"-"+nextId,service_session_id:u.id,unit:room.name,session:u.name});
  tickets.push(t);mineId=t.id;customerTab="progress";render("已取得候診號碼");return;
 }
 if(action==="pickup-refresh"){render();return}
 if(action==="pickup-status"||action==="pickup-cancel"){
  const o=orders.find(x=>x.id===el.id);if(!o)return;
  if(action==="pickup-cancel"){
   if(!o.own||!trialPickupHandoff(o).canWithdraw)return;
   recordTrialChange("customer");o.status="CANCELLED";o.withdrawn_before_handoff=true;
  }else{
   if(!trialPickupHandoff(o).released)return;
   if(!trialPickupStaffDecision(o,el.expected,el.value)){render("訂單 "+o.number+" 狀態已變更或操作無效，請核對後再試。");return}
   if(trialPickupRestoreBlocked(F.pickupSlots,pickupUsage(),o,el.value)){render("原取餐時段已額滿，未恢復 "+o.number+"。");return}
   if(!trialPickupStatusAllowed(el.value,pickupPreparation(o).can_prepare)){render("尚未到建議製作時間");return}
   recordTrialChange("staff");o.status=el.value;
  }
  render("取餐進度已同步");return
 }
 if(action==="pickup-order"){
  if(scene!=="breakfast"||typeof el.request!=="string")return;
  const reject=error=>{pickupSubmitResult={request:el.request,error};render()};
  if(!pickupSlotUsable(el)){reject(pickupSlotExpired);return}
  if(!F.isValidTaiwanPhone(el.phone)||!Array.isArray(el.items)){reject("請確認聯絡電話和餐點。購物車與備註已保留。");return}
  const items=el.items.map(x=>{const item=F.food.find(i=>i.id===x.id);return item&&Number.isInteger(x.qty)&&x.qty>0&&x.qty<=20?{...item,qty:x.qty}:null}).filter(Boolean);
  if(!items.length){reject("請先選擇餐點。");return}
  recordTrialChange("customer");const o=F.newOrder({number:"B"+String(orderSeq++).padStart(3,"0"),items,phone:el.phone,note:String(el.note||"").slice(0,200),scheduled:el.method==="scheduled",pickup_at:el.method==="scheduled"?el.day+" "+el.slot:trialPickupMinute(Date.now()+F.pickupSettings.prep_minutes*60000)});
  pickupSubmitResult={request:el.request,error:""};orders.push(o);detailKind="order";detailId=o.id;customerTab="detail";render("已送出訂單 "+o.number+"，15 秒後店家收到");return
 }
 if(action==="status"){if(["WAITING","HOLD","CALLED","PASSED","COMPLETED","CANCELLED"].includes(el.value))changeStatus(ticket,el.value,"staff");return}
 if(action==="delete"){
  if(!ticket)return;
  const blocker=!el.checked&&ticket.deleted_at&&repairConflict(ticket,ticket.status);
  if(blocker){render(repairConflictMessage(ticket,blocker));return;}
  const rejoin=scene==="repair"&&!el.checked&&ticket.deleted_at&&ticket.status==="WAITING";
  recordTrialChange("staff");ticket.deleted_at=el.checked?new Date().toISOString():null;
  if(rejoin){tickets=tickets.filter(t=>t!==ticket);tickets.push(ticket);}
  render("已更新號碼牌顯示狀態。");return
 }
 if(action==="customer-tab"){if(customerTabs.includes(el.tab))setCustomerTab(el.tab);return}
 if(action==="call"){
  if(scene==="repair"){
   const nextQueue=repairTrialQueueForCall(tickets);
   const next=nextQueue.find(t=>!t.deleted_at&&t.status==="WAITING");
   if(next){recordTrialChange("staff");tickets=nextQueue;applyCall(next)}
  }else call(waiting()[0]);
 }else if(action==="call-selected"){
  if(!supportsSelectedCall())return;
  const problem=trialSelectedCallProblem(ticket,current(),el.reason);
  if(problem){render(problem);return}
  call(ticket);
 }
 else if(action==="recall"){
  const active=current();
  if(scene!=="repair"||!active||active.id!==el.id){render("目前試用號碼已變更，沒有再次叫號。");return;}
  repairRecall={id:active.id,count:(repairRecall?.id===active.id?repairRecall.count:0)+1};
  render("已模擬再次叫號 "+active.number+"（第 "+repairRecall.count+" 次），不會傳送 LINE。");
 }
 else if(action==="undo-staff"){const prev=el.revision===undoRevision&&history.pop();if(prev){undoRevision++;({tickets,bookings,orders,session,mineId,nextId,bookingSeq,orderSeq,detailId,detailKind}=prev);Object.assign(tenant,prev.tenant);render("已還原上一步。")}}
 else if(action==="set-queue-session"){if(!["MORNING","AFTERNOON","EVENING","REST"].includes(el.sessionCode))return;recordTrialChange("staff");session=el.sessionCode;render("已切換取號場次。")}
 else if(action==="report-trial-arrival"){
  if(scene!=="repair"||customerTab!=="progress"||!ticket?.own||ticket.id!==mineId||ticket.deleted_at||ticket.status!=="CALLED"||ticket.preview_arrived)return;
  recordTrialChange("customer");ticket.preview_arrived=true;render("已收到試用到場回報，不會發送通知。");
 }
 else if(action==="hold-my-number"&&ticket?.own&&(scene!=="repair"||ticket.status==="WAITING"))changeStatus(ticket,"HOLD","customer");
 else if(action==="resume-my-number"&&ticket?.own&&(scene!=="repair"||ticket.status==="HOLD"))changeStatus(ticket,"WAITING","customer");
 else if(action==="cancel-my-number"){
  const decision=trialQueueCancellation(ticket,resetEpoch);
  if(!decision||decision.scope!==el.scope||!["queue","progress","mine"].includes(customerTab)){
   render("原號碼或畫面已變更，沒有取消候位。");return;
  }
  changeStatus(ticket,"CANCELLED","customer");
 }
 else if(action==="queue-refresh"||action==="cross-refresh")render("已同步最新試用進度。");
 else if(action==="cross-back")setCustomerTab("mine");
 else if(action==="open-cross-ticket"){const t=find(el.ticket);if(t?.own&&!t.deleted_at){mineId=t.id;setCustomerTab("progress")}}
 else if(action==="take"){
   const party=Number(el.party);
   if(scene!=="repair"||session==="REST"||!Number.isInteger(party)||party<1||party>20||repairConflict({own:true},"WAITING"))return;
   recordTrialChange("customer");const n=++tenant.queue_last_number;mineId="demo-new-"+nextId++;tickets.push(makeTicket(n,mineId,true,party));customerTab="progress";render("已取得新號碼 "+find(mineId).number+"。");
 }
 else if(action==="save-queue-near-alert"){
  if(customerTab!=="progress"||ticket?.id!==mineId||!ticket.own||ticket.deleted_at||ticket.status!=="WAITING"||![0,3,5].includes(el.threshold))return;
  alerts[ticket.id]=el.threshold;
  render("已儲存模擬提醒設定，不會發送 LINE。");
 }
 else if(action==="save-number-prefix"){recordTrialChange("staff");tenant.queue_prefix=String(el.prefix||"").slice(0,3);render("已儲存試用編號前綴。")}
 else if(action==="reset-serial"){
  const tracksRound=scene==="repair"&&el.kind==="queue";
  if(tracksRound&&el.revision!==undoRevision){render("試用候位已變動，請重新確認再重置流水號。");return}
  recordTrialChange("staff");tenant.queue_last_number=0;
  if(tracksRound)tenant.preview_queue_round++;
  render(tracksRound?"已重置試用流水號；下一張為批次 "+tenant.preview_queue_round+"，歷史號碼不變。":"已重置試用流水號。");
 }
}
// Do not manufacture a LINE login to access production receipts. The trial may
// render only the confirmed, owned record in its exact current salon detail.
function trialReceiptRecord(id){
 if(pane!=="customer"||scene!=="salon"||customerTab!=="detail"||detailKind!=="reservation"||detailId!==id)return null;
 return bookings.find(b=>b.id===id&&b.own&&!b.deleted_at&&b.status==="CONFIRMED")||null;
}
function trialReceiptScope(record){
 return record?JSON.stringify([slug,record.id,record.day,record.time,record.party,record.status,record.updated_at||"",record.selected_items]):null;
}
function trialCalendarRecord(id){
 if(pane!=="customer"||scene!=="salon"||!(customerTab==="mine"||customerTab==="detail"&&detailKind==="reservation"&&detailId===id))return null;
 return bookings.find(b=>b.id===id&&b.own&&!b.deleted_at&&["CONFIRMED","CHECKED_IN"].includes(b.status))||null;
}
function intent(payload){send(parent,{type:"qm-preview-intent",payload})}
if(pane){
 root.hidden=false;document.body.dataset.portal=pane;document.body.dataset.previewPane=pane;
 if(pane==="staff")staffHistoryState.bookingFilterPreviewScope=slug;
 window.addEventListener("message",event=>{
  if(event.origin!==location.origin||event.source!==parent||event.data?.type!=="qm-preview-state")return;
  const st=event.data.state;if(!st||!Array.isArray(st.tickets))return;
  const priorTab=customerTab,priorEpoch=resetEpoch;
  personalRepairRecall=Number.isSafeInteger(st.repairRecallCount)&&st.repairRecallCount>0?st.repairRecallCount:0;
  personalRepairNearAlert=st.repairNearAlert||null;
  if(resetEpoch!==st.resetEpoch){resetEpoch=st.resetEpoch;leaveCalendarDesk();calendarNavigationFocus=null;if(pane==="staff"&&scene==="breakfast"){closeTrialPickupSound();seenTrialDeliveries=null;pickupAudioError="";}contactEditor?.close();trialBookingHistory?.reset();pickupRepeatNotice="";pickupTimingNotice="";pickupSubmitRequest=null;pickupNoteRevision=0;bookingSubmission=null;bookingTimingNotice="";clinicRechooseWindow="";clearClinicReview();staffHistoryState.staffHistoryDays=14;staffLayoutState.staffUiExpanded.clear();initializeStaffView();queueState.queuePartySize=2;routeState.day=F.day(1);F.bookingState.bookingContactName="示範顧客";F.bookingState.bookingContactPhone="0912345678";F.bookingState.bookingParty=1;F.bookingState.chosenSlot="";F.bookingState.bookingChosenItems=[];F.bookingState.bookingConfirmationKey="";serviceUnitsState.unitConfirmKey="";F.pickupState.method="immediate";F.pickupState.day=F.day(1);F.pickupState.slot="";F.pickupState.phone="0912345678";F.pickupState.cart={};F.pickupState.confirming=false;F.pickupState.note="";F.pickupState.phoneType="mobile";F.pickupState.phoneArea="02";F.pickupState.phoneLocal="";F.pickupState.kitchenMode=false;pickupFilter="all";pickupHistoryDraft="";pickupHistoryQuery="";serviceUnitsState.unitChoice="";serviceUnitsState.unitSessionChoice="";F.bookingState.bookingUnitFilter="";staffHistoryState.staffBookingSearch="";staffHistoryState.staffBookingDateFilter="all";staffHistoryState.staffBookingStatusFilter="all";staffHistoryState.bookingFilterDraft=null;F.calendarState.calendarMode="month";F.calendarState.calendarAnchor=today();F.calendarState.calendarStatus="ALL";trialCalendarUnit=""}
  clinicSeedDay=st.clinicSeedDay||clinicSeedDay;
  ({tickets,bookings,orders,staffOrders=[],detailId,detailKind,staffSession,session,mineId,nextId,alerts,customerTab,staffTab,bookingActionError,clinicWalkinRefusal}=st);Object.assign(tenant,st.tenant);remoteCanUndo=st.canUndo;undoBlockedByCustomer=st.undoBlockedByCustomer;undoRevision=st.undoRevision;receivedPickupUsage=st.pickupSlotUsage||{};
  if(pane==="staff"&&scene==="breakfast")updateTrialDeliveryAlert();
  if(pane==="customer"&&pickupSubmitRequest&&st.pickupSubmitResult?.request===pickupSubmitRequest.request){
   const P=F.pickupState,submittedNoteRevision=pickupSubmitRequest.noteRevision;
   pickupSubmitRequest=null;P.confirming=false;pickupTimingNotice=st.pickupSubmitResult.error;
   if(pickupTimingNotice){if(!pickupSlotUsable(P))P.slot=""}
   else{
    // The accepted order already owns its note. Do not carry it to a fresh
    // order, or clear a newer note typed before this receipt arrived.
    if(pickupNoteRevision===submittedNoteRevision)P.note="";
    P.cart={};pickupRepeatNotice="";
   }
  }
  let focusBookingError=false;
  if(pane==="customer"&&scene==="salon"){
   const B=F.bookingState;
   const receipt=st.bookingSubmitResult;
   if(bookingSubmission&&receipt?.request===bookingSubmission.request){
    const sameDraft=bookingSubmission.fingerprint===F.bookingConfirmationFingerprint();
    bookingSubmission=null;
    if(sameDraft){
     B.bookingConfirmationKey="";
     bookingTimingNotice=customerTab==="reserve"?receipt.error:"";
     if(bookingTimingNotice){
      if(!bookingEditPartyFits(F.salonSlots(bookings,routeState.day).find(x=>x.time===B.chosenSlot),B.bookingParty))B.chosenSlot="";
      focusBookingError=true;
     }else if(!receipt.error&&customerTab==="detail"&&detailKind==="reservation"&&receipt.bookingId===detailId){
      // A new booking must not silently inherit the completed appointment's choices.
      B.chosenSlot="";B.bookingChosenItems=[];
     }
    }
   }
   if(customerTab==="reserve"&&!bookingSubmission&&B.bookingConfirmationKey&&
      B.bookingConfirmationKey===F.bookingConfirmationFingerprint()){
    const selected=F.salonSlots(bookings,routeState.day).find(x=>x.time===B.chosenSlot);
    if(!bookingEditPartyFits(selected,B.bookingParty)){
     // A staff-side capacity update can invalidate an unsubmitted confirmation.
     // Never let that confirmation revive automatically if the slot opens again.
     B.chosenSlot="";B.bookingConfirmationKey="";
     bookingTimingNotice=(selected?"試用時段名額已更新，剩 "+selected.available+" 位。":"試用時段已停止預約。")+
       "沒有建立預約，原填資料已保留，請重新選擇時段。";
     focusBookingError=true;
    }
   }
  }
  if(pane==="customer"&&scene==="clinic"){
   const receipt=st.bookingSubmitResult;
   if(bookingSubmission&&receipt?.request===bookingSubmission.request){
    const original=clinicReview;
    const sameDraft=original?.fingerprint===bookingSubmission.fingerprint&&serviceUnitsState.unitConfirmKey===original.fingerprint;
    bookingSubmission=null;
    if(sameDraft){
     clearClinicReview();
     if(customerTab==="reserve"&&receipt.error){
      bookingTimingNotice=receipt.error;focusBookingError=true;
     }
    }
   }
  }
  if(pane==="customer"&&["salon","clinic"].includes(scene)){
   const B=F.bookingState;
   if(!editableTrialBooking(B.editingBookingId)){
    B.editingBookingId="";pendingEdit="";editError="";
   }else if(pendingEdit&&st.editResult?.request===pendingEdit&&st.editResult.id===detailId){
    pendingEdit="";
    if(st.editResult.done){B.editingBookingId="";editError=""}
    else editError="這個時段已停止預約或名額不足。原預約沒有變更，請選其他時段。";
   }
  }
  const preservePickupDraft=pane==="customer"&&scene==="breakfast"&&priorTab==="order"&&customerTab==="order"&&priorEpoch===resetEpoch;
  render("",preservePickupDraft);
  if(pane==="staff"&&calendarNavigationFocus?.tab===staffTab){
   focusCalendarDesk(document,calendarNavigationFocus.id);calendarNavigationFocus=null;
  }
  if(pane==="customer"){contactEditor?.reconcile(currentTrialContact,st.contactSubmitResult);if(priorTab!==customerTab)window.scrollTo(0,0);if(focusBookingError)root.querySelector("[data-trial-booking-error]")?.focus()}
 });
 document.addEventListener("click",event=>{
  const boardLink=event.target.closest("[data-preview-role]");
  if(boardLink){event.preventDefault();send(parent,{type:"qm-preview-jump",panel:"board-panel"});return}
  const customerHome=event.target.closest("[data-preview-customer-tab]");
  if(customerHome){event.preventDefault();intent({act:"customer-tab",tab:"home"});return}
  const nav=event.target.closest("[data-nav]");
  if(nav){event.preventDefault();if(!nav.disabled){if(pane==="staff"){leaveCalendarDesk();calendarNavigationFocus=null}intent({act:pane==="customer"?"customer-tab":"staff-tab",tab:nav.dataset.tab})}return}
  const slot=event.target.closest("[data-slot]");if(slot&&!slot.disabled){F.bookingState.chosenSlot=slot.dataset.slot;F.bookingState.bookingConfirmationKey="";bookingTimingNotice="";render();return}
  const el=event.target.closest("[data-act]");if(!el||el.disabled)return;
  event.preventDefault();const act=el.dataset.act;
  if(act==="open-calendar-booking"||act==="back-calendar-booking"){
   if(pane!=="staff")return;
   const desk=calendarDesk(staffState.staff,slug,"anonymous-trial-staff");
   if(act==="open-calendar-booking"){
    if(staffTab==="calendar"&&desk?.open(el.dataset.id,F.calendarState.calendarResult?.items)){calendarNavigationFocus={tab:"bookings",id:null};intent({act:"staff-tab",tab:"bookings"})}
   }else if(staffTab==="bookings"&&desk?.current){calendarNavigationFocus={tab:"calendar",id:desk.current};leaveCalendarDesk();intent({act:"staff-tab",tab:"calendar"});}
   return;
  }
  if(act==="booking-receipt"){
   const record=trialReceiptRecord(el.dataset.id);if(!record)return;
   const scope=trialReceiptScope(record);
   renderBookingReceiptDialog(record,tenant.name,scope,{preview:true,restoreOpener:()=>
    trialReceiptScope(trialReceiptRecord(record.id))===scope?
     root.querySelector('[data-act="booking-receipt"][data-id="'+CSS.escape(record.id)+'"]'):null});
   return;
  }
  if(act==="receipt-close"||act==="receipt-print"){
   const receipt=$("booking-receipt-overlay");
   if(pane!=="customer"||!receipt?.contains(el))return;
   if(act==="receipt-close"){closeBookingReceipt();return;}
   const record=trialReceiptRecord(receipt.receiptBookingId);
   if(record&&receipt.receiptScope===trialReceiptScope(record))window.print();
   else closeBookingReceipt(false);
   return;
  }
  if(act==="booking-ics"){
   const record=trialCalendarRecord(el.dataset.id);if(!record)return;
   let note=el.parentElement.nextElementSibling;
   if(!note?.hasAttribute("data-trial-calendar-note")){note=document.createElement("p");note.dataset.trialCalendarNote="";note.className="small";note.setAttribute("role","status");el.parentElement.after(note);}
   try{
    const data=reservationToIcs(record,{...tenant,name:"【試用】"+tenant.name});
    saveCalendarFile(data,"候位怪獸_試用_"+record.day+"_"+record.id.slice(0,8)+".ics");
    note.textContent="已產生試用檔案，尚未加入您的行事曆。改期後請重新下載；取消不會自動同步。";
   }catch{note.textContent="無法產生此筆預約的行事曆檔案，請重新查看預約。";}
   return;
  }
  if(act==="noop-queue-session")return;
  if(act==="report-trial-arrival"){intent({act,id:el.dataset.id});return;}
  const B=F.bookingState,P=F.pickupState;
  if(act==="book"||act==="unit-book-review"){
   if(act==="book"){
    if(!F.validBookingContact())return;
    B.bookingConfirmationKey=F.bookingConfirmationFingerprint();
   }else{
    if(!F.unitBookingReady())return;
    const session=F.selectedUnitSession("reserve");
    const fingerprint=F.unitBookingFingerprint(session,B.bookingParty);
    clinicReview={session,fingerprint};serviceUnitsState.unitConfirmKey=fingerprint;
   }
   bookingTimingNotice="";render();return;
  }
  if(act==="book-back"||act==="unit-book-back"){B.bookingConfirmationKey="";clearClinicReview();render();return}
  if(act==="book-final"||act==="unit-book-final"){
   if(bookingSubmission)return;
   const u=act==="unit-book-final"?F.selectedUnitSession("reserve"):null;
   let fingerprint=B.bookingConfirmationKey;
   if(act==="unit-book-final"){
    fingerprint=F.unitBookingFingerprint(u,B.bookingParty);
    if(!clinicReview||!F.unitBookingReady()||clinicReview.fingerprint!==fingerprint||serviceUnitsState.unitConfirmKey!==fingerprint){
     bookingTimingNotice=clinicReviewError(clinicReview?.session);clearClinicReview();render();root.querySelector("[data-trial-booking-error]")?.focus();return;
    }
   }else if(fingerprint!==F.bookingConfirmationFingerprint())return;
   bookingSubmission={request:crypto.randomUUID(),fingerprint};bookingTimingNotice="";el.disabled=true;
   intent({act:"create-booking",request:bookingSubmission.request,name:B.bookingContactName.trim(),phone:B.bookingContactPhone,party:B.bookingParty,day:routeState.day,time:B.chosenSlot,session:u?.id,items:B.bookingChosenItems});
   return;
  }
  if(act==="unit-choose"||act==="unit-home-select"){
   serviceUnitsState.unitChoice=el.dataset.id;serviceUnitsState.unitSessionChoice="";
   clinicRechooseWindow="";bookingTimingNotice="";clearClinicReview();
   if(act==="unit-home-select")intent({act:"customer-tab",tab:"reserve"});else render();return;
  }
  if(act==="unit-take"){
   const displayed=el.dataset.session;
   if(!displayed)return;
   serviceUnitsState.unitSessionChoice=displayed;
   intent({act,session:displayed,party:queueState.queuePartySize});return;
  }
  if(act==="refresh-service-slots"||act==="detail-refresh"){render();return}
  if(pane==="customer"&&act==="edit-book"){
   const b=editableTrialBooking(el.dataset.id);if(!b)return;
   B.editingBookingId=b.id;B.editDate=b.day;B.editTime=scene==="clinic"?b.service_session_id:b.time;B.editParty=b.party;editError="";render();return
  }
  if(pane==="customer"&&act==="close-book-edit"){B.editingBookingId="";pendingEdit="";editError="";render();return}
  if(pane==="customer"&&act==="save-book-edit"){
   if(pendingEdit||!editableTrialBooking(B.editingBookingId))return;
   pendingEdit=crypto.randomUUID();editError="";
   intent({act:"edit-trial-booking",request:pendingEdit,id:B.editingBookingId,day:B.editDate,time:B.editTime,party:B.editParty});render();return
  }
  if(act==="edit-book-contact"&&pane==="customer"){
   const booking=currentTrialContact(el.dataset.id);if(!booking)return;
   contactEditor??=createTrialContactEditor(intent);contactEditor.open(booking);return
  }
  if(act==="cancel-my-book"){if(confirm("確定取消模擬預約？"))intent({act:"cancel-booking",id:el.dataset.id});return}
  if(act==="cancel-my-number"&&pane==="customer"){
   const id=el.dataset.id;
   const decision=trialQueueCancellation(find(id),resetEpoch);
   if(!decision||!window.confirm(decision.message)||!el.isConnected)return;
   intent({act,id,scope:decision.scope});return;
  }
  if(act==="open-cross-booking"||act==="open-cross-order"){intent({act:"open-detail",kind:act.endsWith("order")?"order":"reservation",id:el.dataset.id});return}
  if(act==="open-linked-ticket"){intent({act:"open-cross-ticket",ticket:el.dataset.ticket});return}
  if(act==="detail-history"||act==="customer-detail-back"||act==="detail-back"){intent({act:"detail-back"});return}
  if(act==="pickup-method"){P.method=el.dataset.value;pickupTimingNotice="";P.confirming=false;render();return}
  if(act==="pickup-qty"){pickupRepeatNotice="";if(Number(el.dataset.delta)>0)F.pickupAdd(P.cart,el.dataset.id);else F.pickupRemove(P.cart,el.dataset.id);P.confirming=false;render();return}
  if(act==="pickup-review"||act==="pickup-submit"){
   if(pickupSubmitRequest||act==="pickup-submit"&&!P.confirming)return;
   if(!pickupSlotUsable(P)){P.confirming=false;P.slot="";pickupTimingNotice=pickupSlotExpired;render();return}
   if(!F.isValidTaiwanPhone(F.pickupContactPhone(P))){alert("請確認聯絡電話");return}
   pickupTimingNotice="";
   if(act==="pickup-review"){P.confirming=true;render();return}
   pickupSubmitRequest={request:crypto.randomUUID(),noteRevision:pickupNoteRevision};
   intent({act:"pickup-order",request:pickupSubmitRequest.request,items:F.pickupEntries(P.cart),phone:F.pickupContactPhone(P),note:P.note,method:P.method,day:P.day,slot:P.slot});render();return
  }
  if(act==="pickup-review-back"){P.confirming=false;render();return}
  if(act==="pickup-repeat"){
   if(pane!=="customer"||scene!=="breakfast"||pickupSubmitRequest)return;
   const id=el.dataset.id,order=orders.find(x=>x.id===id&&x.own);
   const fromReceipt=customerTab==="detail"&&detailKind==="order"&&detailId===id&&order?.status==="PICKED_UP";
   if(!order||!(fromReceipt||customerTab==="order"))return;
   // Both entries use today's catalog and the same consent check. Only the
   // editable cart moves; the previous order and submission stay separate.
   const {cart,skipped}=F.pickupRestoreOrder(order.items,F.food);
   const keys=Object.keys(cart),priorKeys=Object.keys(P.cart);
   if(!keys.length){
    const message="原訂單沒有仍可訂購的餐點；目前的草稿已保留。";
    if(fromReceipt)window.alert(message);
    else{pickupRepeatNotice=message;render();}
    return;
   }
   const same=keys.length===priorKeys.length&&keys.every(key=>cart[key].qty===P.cart[key]?.qty);
   if(((!same&&priorKeys.length)||P.note)&&!confirm("要用原單可訂的餐點取代目前的購物車和備註嗎？不會送出訂單。"))return;
   P.cart=cart;P.note="";P.confirming=false;
   pickupRepeatNotice="已帶入 "+order.number+" 的餐點；請確認內容後再送出。"+
    (skipped?" 有 "+skipped+" 項因停售、缺貨或規格變動無法完整帶入。":"");
   if(fromReceipt)intent({act:"customer-tab",tab:"order"});else render();
   return;
  }
  if(act==="pickup-status"){
   const id=el.dataset.id,expected=el.dataset.expected,value=el.dataset.status;
   const decision=trialPickupStaffDecision(staffOrders.find(o=>o.id===id),expected,value);
   if(!decision||decision.confirm&&!window.confirm(decision.confirm))return;
   intent({act,id,expected,value});return
  }
  if(act==="pickup-history-filter"){pickupFilter=el.dataset.filter;render();return}
  if(act==="pickup-history-search-clear"&&pane==="staff"&&scene==="breakfast"&&staffTab==="orders"){
   pickupHistoryDraft="";pickupHistoryQuery="";render();
   $("trial-pickup-order-number")?.focus({preventScroll:true});return;
  }
  if(act==="pickup-sound-toggle"){
   if(scene!=="breakfast"||pane!=="staff"||staffTab!=="orders")return;
   if(pickupAudioContext){closeTrialPickupSound();render();return;}
   pickupAudioError="";
   try{
    const context=openPickupAudioContext();pickupAudioContext=context;el.disabled=true;
    // Open in the actual staff click. Later handoffs reuse that same browser audio context.
    void pickupChime(context).then(()=>{
     if(pickupAudioContext!==context)return;
     P.soundOn=true;render();
    }).catch(()=>pickupAudioFailed(context));
   }catch{pickupAudioFailed(null);}
   return;
  }
  if(act==="pickup-kitchen-toggle"){P.kitchenMode=!P.kitchenMode;render();return}
  if(act==="pickup-kitchen-fullscreen"){
   if(pane==="staff"&&scene==="breakfast"&&P.kitchenMode)void toggleKitchenFullscreen();
   return;
  }
  if(["pickup-refresh","pickup-history-retry"].includes(act)){if(pane==="staff")intent({act:"pickup-refresh"});else render();return}
  if(trialBookingHistory&&trialHistoryActions.includes(act)){trialBookingHistory.action(act);render();return}
  if(act==="apply-booking-filter"||act==="clear-booking-filter"){
   const {search,date,status}=act==="clear-booking-filter"?{search:"",date:"all",status:"all"}:readStaffBookingFilters(id=>$(id)?.value||"");
   Object.assign(staffHistoryState,{staffBookingSearch:search,staffBookingDateFilter:date,staffBookingStatusFilter:status,bookingFilterDraft:null});
   render();return
  }
  if(act.startsWith("calendar-")&&localStaff.has(act)){const C=F.calendarState;if(act==="calendar-mode")C.calendarMode=el.dataset.mode;else if(act==="calendar-today")C.calendarAnchor=today();else if(act==="calendar-jump")C.calendarAnchor=$("calendar-jump-date").value||today();else if(act==="calendar-day"){C.calendarAnchor=el.dataset.date;C.calendarMode="day"}else if(act==="calendar-prev"||act==="calendar-next"){C.calendarAnchor=calendarShiftAnchor(C.calendarMode,C.calendarAnchor,act==="calendar-prev"?-1:1)}render();return}
  if(act==="staff-show-more"&&pane==="staff"){const key=el.dataset.listKey;staffViewState.staffVisibleLimits.set(key,(staffViewState.staffVisibleLimits.get(key)||12)+12);render();return}
  if(act==="call-selected"&&pane==="staff"&&supportsSelectedCall()){
   const ticket=find(el.dataset.id);
   if(!ticket||ticket.status!=="WAITING"||ticket.deleted_at||current())return;
   const reason=window.prompt("指定叫號 "+ticket.number+"：請填寫原因（2～200 字，本試用不會通知 LINE）。","");
   if(reason===null)return;
   el.parentElement.querySelector("[data-preview-call-error]")?.remove();
   const problem=trialSelectedCallProblem(ticket,current(),reason);
   if(problem){
    const alert=document.createElement("p");alert.dataset.previewCallError="";alert.className="alert";alert.setAttribute("role","alert");
    alert.textContent=problem;el.after(alert);return
   }
   intent({act,id:ticket.id,reason});return
  }
  if(act==="set-queue-session"){
   const code=el.dataset.sessionCode;
   if(window.confirm(queueSessionChangePrompt(code)))intent({act,sessionCode:code});
   return
  }
  if(act==="undo-staff"){intent({act,revision:Number(el.dataset.undoRevision)});return}
  if(act==="reset-serial"){
   if(pane!=="staff")return;
   const kind=el.dataset.kind;
   if(scene!=="repair"||kind!=="queue"){
    if(confirm("重置試用流水號？既有號碼不變。"))intent({act,kind});
    return;
   }
   const revision=undoRevision,round=tenant.preview_queue_round+1;
   const open=tickets.filter(t=>!t.deleted_at&&!["COMPLETED","CANCELLED"].includes(t.status)).length;
   const warning=open?"仍有 "+open+" 筆未結案；請特別核對仍在候位的舊票。":"目前沒有未結案候位。";
   if(confirm("重置試用流水號？\n"+warning+"\n下一張為 "+tenant.queue_prefix+"001（批次 "+round+"）。新舊批次可能有相同號碼；既有號碼與狀態不變。"))intent({act,kind,revision});
   return;
  }
  intent({act,id:el.dataset.id,session:el.dataset.session,sessionCode:el.dataset.sessionCode,ticket:el.dataset.ticket,party:Number($("customer-queue-party")?.value||queueState.queuePartySize),threshold:Number($("queue-near-alert-threshold")?.value||0),prefix:$("prefix-queue")?.value||""});
 });
 document.addEventListener("submit",event=>{
  const form=event.target;
  if(!form.matches("[data-trial-pickup-history-search]")||pane!=="staff"||scene!=="breakfast"||staffTab!=="orders")return;
  event.preventDefault();
  const field=form.querySelector("#trial-pickup-order-number");
  if(!field)return;
  pickupHistoryDraft=field.value;pickupHistoryQuery=field.value;render();
  (root.querySelector("[data-trial-pickup-lookup-result]")||$("trial-pickup-order-number"))?.focus({preventScroll:true});
 });
 document.addEventListener("input",event=>{
  const el=event.target,B=F.bookingState,P=F.pickupState;
  if(el.id==="trial-pickup-order-number"&&pane==="staff"&&scene==="breakfast"&&staffTab==="orders"){pickupHistoryDraft=el.value;return;}
  trackStaffBookingDraft(el);trialBookingHistory?.trackInput(el);
  if(el.id==="customer-book-name"||el.id==="customer-book-phone"){B[el.id.endsWith("name")?"bookingContactName":"bookingContactPhone"]=el.value;B.bookingConfirmationKey="";serviceUnitsState.unitConfirmKey="";syncBookingSubmitButtons();return}
  if(el.id==="customer-party"){syncBookingPartyInput(el.value);return}
  if(pane==="customer"&&scene==="breakfast"&&["pickup-customer-phone","pickup-customer-local","pickup-note"].includes(el.id)){
   const priorNote=P.note;
   updatePickupCheckoutField(P,el);
   if(el.id==="pickup-note"&&P.note!==priorNote)pickupNoteRevision++;
   return;
  }
  if(event.target.id==="customer-queue-party"){
   const n=Number(event.target.value);queueState.queuePartySize=n;
   const b=root.querySelector('[data-act="take"]');if(b)b.disabled=session==="REST"||!Number.isInteger(n)||n<1||n>20;
  }
 });
 document.addEventListener("change",event=>{
  const el=event.target;
  trackStaffBookingDraft(el);trialBookingHistory?.trackInput(el);
  const B=F.bookingState,P=F.pickupState;
  if(el.id==="staff-unit-session"){intent({act:"staff-session",value:el.value});return}
  if(el.id==="staff-booking-unit-filter"){B.bookingUnitFilter=el.value;render();return}
  if(el.id==="calendar-status"){F.calendarState.calendarStatus=el.value;render();return}
  if(el.id==="calendar-unit-filter"&&pane==="staff"&&scene==="clinic"&&staffTab==="calendar"){
   if(!el.value||F.unitList.some(unit=>unit.id===el.value)){trialCalendarUnit=el.value;render();}
   return;
  }
  if(el.id==="customer-day"){
   routeState.day=el.value;bookingTimingNotice="";clinicRechooseWindow="";B.chosenSlot="";B.bookingConfirmationKey="";
   clearClinicReview();serviceUnitsState.unitSessionChoice="";render();return;
  }
  if(["edit-book-date","edit-book-time","edit-book-party"].includes(el.id)&&editableTrialBooking(B.editingBookingId)){
   if(el.id==="edit-book-date"){B.editDate=el.value;B.editTime=""}
   else if(el.id==="edit-book-time")B.editTime=el.value;
   else B.editParty=Number(el.value);
   editError="";render();return
  }
  if(el.id==="unit-session"){serviceUnitsState.unitSessionChoice=el.value;serviceUnitsState.unitConfirmKey="";render();return}
  if(el.dataset.menuChoice==="booking"){B.bookingChosenItems=[...root.querySelectorAll('[data-menu-choice="booking"]:checked')].map(x=>x.value);B.bookingConfirmationKey="";render();return}
  if(el.id==="pickup-day"){
   if(P.day===el.value)return;
   pickupTimingNotice=P.slot?"取餐日期已變更，請重新選擇時段。購物車與備註已保留。":"";
   P.day=el.value;P.slot="";P.confirming=false;render();return
  }
  if(el.id==="pickup-slot"||el.id==="pickup-phone-type"||el.id==="pickup-customer-area"){P[{"pickup-slot":"slot","pickup-phone-type":"phoneType","pickup-customer-area":"phoneArea"}[el.id]]=el.value;if(el.id==="pickup-slot")pickupTimingNotice="";P.confirming=false;render();return}
  if(el.dataset.statusKind==="reservation"){
   const id=el.dataset.id,value=el.value,bookingScope=el.dataset.trialBookingScope;
   if(scene==="salon"&&pane==="staff"&&value==="CANCELLED"){
    const booking=bookings.find(b=>b.id===id);
    if(!booking||booking.deleted_at||booking.status==="CANCELLED"||booking.status!==el.dataset.previous){render();return;}
    if(!window.confirm("確定取消試用預約 "+booking.number+"（"+booking.day+" "+booking.time+"）？這會更新試用顧客明細，不會發送 LINE。")){
     const prior=el.closest("fieldset")?.querySelector('input[value="'+CSS.escape(booking.status)+'"]');
     if(prior){prior.checked=true;prior.focus({preventScroll:true});}else render();
     return;
    }
   }
   intent({act:"booking-status",id,value,bookingScope});return;
  }
  if(el.dataset.deleteKind==="reservation"){intent({act:"booking-delete",id:el.dataset.id,checked:el.checked});return}
  if(el.id==="staff-history-days"){staffHistoryState.staffHistoryDays=Number(el.value);render()}
  else if(el.dataset.statusKind==="ticket")intent({act:"status",id:el.dataset.id,value:el.value});
  else if(el.dataset.deleteKind==="ticket")intent({act:"delete",id:el.dataset.id,checked:el.checked});
 });
 new ResizeObserver(()=>{if(root.firstElementChild){const n=Math.ceil(root.getBoundingClientRect().height+parseFloat(getComputedStyle(root).marginTop||0)+parseFloat(getComputedStyle(root).marginBottom||0)+32);send(parent,{type:"qm-preview-pane-height",height:n})}}).observe(root);
 send(parent,{type:"qm-preview-ready"});
}else{
 document.body.dataset.previewShell="true";shell.dataset.scene=scene;shell.hidden=false;
 $("board-panel").hidden=scene==="salon";for(const a of shell.querySelectorAll(".preview-jumps a"))if(a.hash==="#board-panel")a.hidden=scene==="salon";
 if(scene==="breakfast"){$("board-panel").querySelector("summary").textContent="02　店內取餐看板";$("board-panel").querySelector(".preview-description").textContent="現場顧客查看準備中及可取餐號碼。"}
 window.addEventListener("message",event=>{
  if(event.origin!==location.origin)return;
  const source=event.source===staffFrame.contentWindow?"staff":event.source===customerFrame.contentWindow?"customer":"";
  if(event.source===board.contentWindow&&event.data?.type==="qm-board-ready"){sendBoard();return}
  if(!source)return;
  if(event.data?.type==="qm-preview-ready")send(event.source,{type:"qm-preview-state",state:snapshot(source)});
  else if(event.data?.type==="qm-preview-intent"&&event.data.payload)command(source,event.data.payload);
  else if(event.data?.type==="qm-preview-pane-height"){const n=Number(event.data.height),frame=source==="staff"?staffFrame:customerFrame;if(Number.isFinite(n)&&n>=180&&n<=8000)frame.style.height=n+"px"}
  else if(event.data?.type==="qm-preview-jump"){const panel=$("board-panel");panel.open=true;panel.scrollIntoView({block:"start",behavior:"smooth"})}
 });
 reset();
 for(const frame of [staffFrame,board,customerFrame]){
  if(frame===board&&scene==="salon")continue;
  frame.addEventListener("load",()=>{if(frame===board)sendBoard();else send(frame.contentWindow,{type:"qm-preview-state",state:snapshot(frame===staffFrame?"staff":"customer")})});
  const u=new URL(frame.dataset.src,location.href);u.searchParams.set("scene",scene);if(frame===board&&scene==="breakfast")u.pathname=u.pathname.replace(/board\.html$/,"pickup-board.html");frame.src=u.href;
 }
 $("reset-preview").addEventListener("click",reset);
 for(const link of shell.querySelectorAll(".preview-jumps a"))link.addEventListener("click",event=>{event.preventDefault();const panel=document.getElementById(link.hash.slice(1));panel.open=true;panel.scrollIntoView({block:"start",behavior:"smooth"})});
 let lastHeight=0;
 function reportSize(){const height=Math.ceil(shell.getBoundingClientRect().height);if(parent!==window&&height>0&&height!==lastHeight){lastHeight=height;send(parent,{type:"qm-queue-preview-height",height})}}
 new ResizeObserver(reportSize).observe(shell);reportSize();
}
