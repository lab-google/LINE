import {staffState} from "../state/staffState.js";
import {currentStaffPickupOrders,pickupStatusLabel} from "../pickup-mode.js";
import {box,btn,esc,stat,tag} from "../shared-ui.js";

const pickupActiveStates=new Set(["NEW","ACCEPTED","PREPARING","READY"]);
const pickupClosedStates=new Set(["PICKED_UP","REJECTED","CANCELLED","CANCELED"]);
function dashboardPickupOrders(orders){
 if(!Array.isArray(orders))return null;
 const seen=new Set();
 for(const order of orders){
  if(typeof order?.id!=="string"||!order.id.trim()||seen.has(order.id))return null;
  seen.add(order.id);
  if(pickupClosedStates.has(order.status))continue;
  if(!pickupActiveStates.has(order.status)||typeof order.number!=="string"||!order.number.trim()||
     typeof order.pickup_at!=="string"||!order.pickup_at.trim()||!Array.isArray(order.items)||
     !order.items.length||order.items.some(item=>typeof item?.name!=="string"||!item.name.trim()||
       !((typeof item.qty==="number"||typeof item.qty==="string"&&/^\d+$/.test(item.qty))&&
         Number.isSafeInteger(Number(item.qty))&&Number(item.qty)>0)))return null;
 }
 return orders;
}

export function renderStaffDashboard({isManager,pendingBookings,openBookings,waiting,active,openTickets,html}){
  if(isManager&&staffState.staffNoticeHealth&&(Number(staffState.staffNoticeHealth.failed||0)>0||Number(staffState.staffNoticeHealth.retry||0)>0))
    html+=box("LINE 通知異常｜需管理者處理",
      '<div class="alert">最近 7 天有 '+esc(staffState.staffNoticeHealth.retry||0)+' 筆等待重試、'+esc(staffState.staffNoticeHealth.failed||0)+
      ' 筆已達重試上限。請檢查通知資格與額度。</div>');
  const orders=dashboardPickupOrders(currentStaffPickupOrders());
  const pendingOrders=orders?.filter(x=>x.status==="NEW").length??"—";
  const makingOrders=orders?.filter(x=>["ACCEPTED","PREPARING"].includes(x.status)).length??"—";
  const readyOrders=orders?.filter(x=>x.status==="READY").length??"—";
  const pickupRows=orders===null
    ?'<p class="alert" role="alert">暫時無法讀取取餐訂單，請重試。</p>'+btn("重新讀取取餐訂單","pickup-refresh","outline")
    :orders.filter(o=>pickupActiveStates.has(o.status)).slice(0,5).map(o=>
      '<div class="staff-dash-row"><div><strong>'+esc(o.number)+' ・ '+esc(o.pickup_at)+'</strong><span>'+esc((o.items||[]).map(i=>i.name+"×"+i.qty).join("、"))+'</span></div><span>'+esc(pickupStatusLabel(o.status))+'</span></div>'
    ).join("")||'<p class="muted">無待處理訂單</p>';
  html+='<div class="staff-stats grid4">'+
    stat("待報到",pendingBookings.length)+stat("已報到",openBookings.filter(x=>x.status==="CHECKED_IN").length)+
    stat("候位中",waiting.length)+stat("目前叫號",active?.number||"—")+'</div>'+
    '<div class="staff-stats grid4">'+stat("待接單",pendingOrders)+stat("製作中",makingOrders)+
    stat("待取餐",readyOrders)+'</div>'+
    '<div class="staff-dashboard-quick">'+
    btn("預約管理","open-bookings","primary")+
    btn("叫號管理","open-queue","outline")+
    '<button type="button" class="btn outline" data-nav="staff" data-tab="orders">取餐訂單</button></div>'+
    '<div class="staff-dashboard-grid">'+
    box("近期待處理預約",openBookings.length?openBookings.slice(0,5).map(x=>
      '<div class="staff-dash-row"><div><strong>'+esc(x.day)+'　'+esc(x.time)+'</strong><span>'+esc(x.name)+' · '+esc(x.party||1)+' 人</span></div>'+tag(x.status)+'</div>'
    ).join(""):'<p class="muted">無待處理預約</p>')+
    box("候位清單",waiting.length?waiting.slice(0,5).map(x=>
      '<div class="staff-dash-row"><div><strong>'+esc(x.number)+'</strong><span>'+esc(x.name)+' · '+esc(x.party||1)+' 人</span></div>'+tag(x.status)+'</div>'
    ).join(""):'<p class="muted">無候位</p>')+
    box("近期取餐訂單",pickupRows)+'</div>';
  return html;
}
