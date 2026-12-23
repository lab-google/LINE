import {renderStaffDashboard} from "./staff/dashboard.js";
import {renderStaffAnalytics} from "./staff/analytics.js";
import {routeState} from "./state/routeState.js";
import {calendarDesk} from "./calendar-desk.js";
import {renderStaffBookings} from "./staff/bookings.js";
import {renderStaffCalendar} from "./staff/calendar.js";
import {renderStaffQueue} from "./staff/queue.js";
import {renderStaffMembers} from "./staff/members.js";
import {renderStaffSettings} from "./staff/settings.js";
import {renderStaffPickup,renderPickupLoyalCustomers} from "./pickup-mode.js";
import {authState} from "./state/authState.js";

import {sharedUiState} from "./state/sharedUiState.js";
import {staffHistoryState} from "./state/staffHistoryState.js";
import {staffState} from "./state/staffState.js";
import {serviceUnitsState} from "./state/serviceUnitsState.js";
import {staffTicketCurrent,staffQueueRefreshAt} from "./staff/queue-scope.js";

import {authReady,box,btn,esc,layout,nav,requireAuth} from "./shared-ui.js";

export function staffRender(){
 if(!authReady())return requireAuth();
 const memberships=authState.context?.memberships||[];
 if(!staffState.staff){
  const isHeadquarters=!!authState.context?.platform_admin;
  const guidance=isHeadquarters
   ?'<p class="muted">總部管理員請先到企業列表選擇門市，再開啟該門市的設定或管理頁面。</p><p><a class="btn primary" href="./?view=platform">前往總部企業列表</a></p>'
   :'<p class="muted">請先加入企業或由公司平台管理員核發邀請。'+(memberships.length?"請從下列企業進入：":"")+'</p>';
  return box(isHeadquarters?"選擇要管理的門市":"企業員工後台",guidance+
    memberships.map(m=>'<p><a href="'+esc(sharedUiState.route("staff",m.slug))+'">'+esc(m.name)+'（'+esc(m.role)+'）→</a></p>').join("")+
    (authState.context?.invitations||[]).map(i=>'<div class="listline"><div>'+esc(i.tenant)+'－'+esc(i.role)+'</div>'+btn("接受邀請","accept-invite","primary",'data-id="'+esc(i.id)+'"')+'</div>').join(""));
 }
 return renderStaffWorkspace();
}

// Shared operational workspace; caller supplies state. Production staffRender retains its auth gate.
export function renderStaffWorkspace(previewPickupHistory=null,previewSalonNoShowUntil=null,previewCalendar=null,trialDeskViewer=null){
 if(["units","menu","branches"].includes(staffState.staffTab)){
   staffState.settingsSection=({units:"operations",menu:"catalog",branches:"profile"})[staffState.staffTab];
   staffState.staffTab="settings";
 }
 // Incomplete onboarding must not override the requested staff tab. Public listing remains controlled by the backend.
 const t=staffState.staff.tenant,openBookings=staffState.staff.pending_reservations||[],doneBookings=staffState.staff.processed_reservations||[],openTickets=staffState.staff.active_tickets||[],doneTickets=staffState.staff.processed_tickets||[],deletedBookings=staffState.staff.deleted_reservations||[],deletedTickets=staffState.staff.deleted_tickets||[];
 const desk=calendarDesk(staffState.staff,routeState.slug,trialDeskViewer||authState.session?.user?.id);
 const r=openBookings.concat(doneBookings),q=openTickets.concat(doneTickets);
 const sessions=serviceUnitsState.unitConfig?.sessions||[],unitMode=serviceUnitsState.unitEnabled();
 const now=Date.now();
 const currentTickets=openTickets.filter(x=>staffTicketCurrent(x,sessions,unitMode,now));
 const active=currentTickets.find(x=>x.status==="CALLED"),waiting=currentTickets.filter(x=>x.status==="WAITING");
 const pendingBookings=openBookings.filter(x=>x.status==="CONFIRMED"), finishedBookings=doneBookings.filter(x=>x.status==="COMPLETED");
 const role=staffState.staff.role,isManager=["OWNER","MANAGER","PLATFORM"].includes(role);
 const menu='<div class="staff-side-label">日常作業</div>'+
 nav("工作台","dashboard",staffState.staffTab,"staff")+nav("預約管理","bookings",staffState.staffTab,"staff")+
 nav("叫號管理","queue",staffState.staffTab,"staff")+nav("取餐訂單","orders",staffState.staffTab,"staff")+nav("預約日曆","calendar",staffState.staffTab,"staff")+
 '<div class="staff-side-label">營運管理</div>'+
 nav("營運分析","analytics",staffState.staffTab,"staff")+nav("顧客管理","customers",staffState.staffTab,"staff")+
 nav("員工管理","members",staffState.staffTab,"staff")+nav("設定","settings",staffState.staffTab,"staff")+ '<div class="staff-side-label">使用支援</div><a class="side-item guide-link" href="./merchant-center.html#guide">操作說明 ↗</a>'+(isManager?'<a class="side-item guide-link" href="./pro.html">升級 Pro ↗</a>':"");
 let html=(["bookings","queue"].includes(staffState.staffTab)&&!(staffState.staffTab==="bookings"&&desk?.current)?
  '<div class="staff-context-bar staff-context-compact"><div class="staff-history-controls">'+
  '<label for="staff-history-days">歷史紀錄</label><select class="field" id="staff-history-days" aria-label="已處理紀錄範圍">'+
  [7,14,30,90].map(n=>'<option value="'+n+'" '+(n===staffHistoryState.staffHistoryDays?"selected":"")+'>最近 '+n+' 天</option>').join("")+
  '</select></div></div>':"");

 if(staffState.staffTab==="dashboard"){
  html=renderStaffDashboard({isManager,pendingBookings,openBookings,waiting,active,openTickets:currentTickets,html});
 }
 else if(staffState.staffTab==="analytics"){
  html=renderStaffAnalytics({isManager,html});
 }
 else if(staffState.staffTab==="bookings"){
  html=renderStaffBookings({openBookings,doneBookings,deletedBookings,isManager,pendingBookings,t,html,previewSalonNoShowUntil,desk});
 }
 else if(staffState.staffTab==="calendar"){
  html=renderStaffCalendar({html,previewCalendar,desk});
 }
 else if(staffState.staffTab==="queue"){
  html=renderStaffQueue({isManager,t,html,now});
 }
 else if(staffState.staffTab==="orders"){
  html=renderStaffPickup(previewPickupHistory);
 }
 else if(staffState.staffTab==="members"){
  html=renderStaffMembers({isManager,html});
 }
 else if(staffState.staffTab==="settings"){
  html=renderStaffSettings({t,isManager,html});
 }
 else if(staffState.staffTab==="customers"){
  html=renderStaffSettings({t,isManager,html,customersOnly:true});
  if(isManager)html+=renderPickupLoyalCustomers();
 }
 if(["dashboard","queue"].includes(staffState.staffTab)&&unitMode)html+='<span hidden data-queue-scope-refresh="'+staffQueueRefreshAt(sessions,now)+'"></span>';
 if(t.onboarding_complete===false&&staffState.staffTab!=="settings"){
  html='<div class="alert" role="status">店家基本資料尚未完成，'+
    (isManager?'請至設定填寫並儲存後，店家才會公開搜尋。 <button type="button" class="btn outline" data-nav="staff" data-tab="settings">前往店家設定</button>':'請聯絡店家管理者完成設定。')+'</div>'+html;
 }
 return layout(t.name||(t.onboarding_complete===false?"尚未命名店家":"店家管理"),"企業員工營運後台",menu,html);
}
