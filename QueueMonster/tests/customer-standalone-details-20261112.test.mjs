import {pickupSpecsLabel} from "../saas/app/pickup-upgrades.js";
import {pickupStatusLabel} from "../saas/app/customer-service-status.js";
import {bookingDestination} from "../saas/app/booking-destination.js";
import {pickupCancellation} from "../saas/app/pickup-cancel-window.js";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import path from "node:path";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=file=>readFileSync(path.join(root,file),"utf8");
const uuid="29d38151-251e-44d8-908f-5fdb393424c0";
const other="29d38151-251e-44d8-908f-5fdb393424c1";

function harness(){
 const routeState={view:"customer",slug:"qa-tenant",customerTab:"detail",detailKind:"reservation",detailId:uuid};
 const customerState={customer:{tenant:{name:"測試1"},
  my_reservations:[{id:uuid,number:"A102",day:"2026-11-15",time:"10:00",party:2,status:"CONFIRMED",name:"測試使用者",phone:"0912345678"}],
  my_tickets:[]}};
 const crossStoreState={customerActivity:{reservations:[],tickets:[],orders:[]}};
 const pickupState={customerHistory:{orders:[]},customer:null};
 const bookingState={manageKind:"",manageItem:"",manageMode:"view"};
 const lineState={lineConfig:{merchantOaConnected:true,messagingReady:true}};
 const location={href:"https://lab-google.github.io/LINE/booking/?view=customer&merchant=qa-tenant&tab=mine"};
 const URLs=[];
 const history={pushState(_a,_b,url){URLs.push(url);location.href=new URL(url,location.href).href},
                replaceState(_a,_b,url){URLs.push(url);location.href=new URL(url,location.href).href}};
 const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll('"',"&quot;");
 const btn=(label,act,style="",attrs="")=>'<button data-act="'+act+'" '+attrs+'>'+esc(label)+'</button>';
 const box=(label,inner)=>'<section><h2>'+label+'</h2>'+inner+'</section>';
 const jsStatus=status=>({CONFIRMED:"已預約",CHECKED_IN:"已報到",COMPLETED:"已完成",CANCELLED:"已取消"})[status]||status;
 const source=read("saas/app/customer-detail.js")
  .replace(/^import .*;\s*$/gm,"")
  .replace(/\bexport function\b/g,"function");
 const exports=new Function("bookingState","lineState","customerState","crossStoreState","routeState","sharedUiState","currentCustomerPickupHistory","currentCustomerPickupCatalogOrders","pickupStatusLabel","pickupSpecsLabel","pickupCancellation","bookingDestination","editBookingForm","box","btn","esc","formatTaipeiCreated","jsStatus","selectedItemsHtml","history","location",source+"\nreturn {renderCustomerDetail,selectCustomerDetail,returnToCustomerHistory};")(
  bookingState,lineState,customerState,crossStoreState,routeState,{},()=>pickupState.customerHistory,()=>pickupState.customer?.orders||[],pickupStatusLabel,pickupSpecsLabel,pickupCancellation,bookingDestination,()=>"",box,btn,esc,()=>"",jsStatus,()=>"",history,location);
 return {...exports,routeState,customerState,crossStoreState,pickupState,lineState,history,location,URLs};
}

test("one reservation result screen confirms success with correct edit/cancel actions",()=>{
 const h=harness();
 const html=h.renderCustomerDetail();
 assert.match(html,/測試1/);
 assert.match(html,/預約成功/);
 assert.match(html,/A102/);
 assert.match(html,/2026-11-15/);
 assert.match(html,/10:00/);
 assert.match(html,/修改預約日期／人數/);
 assert.match(html,/修改姓名／電話/);
 assert.match(html,/取消預約/);
 assert.doesNotMatch(html,/booking-line-reply/,"connected merchant OA must not show the obsolete manual LINE reply button");
 h.lineState.lineConfig.merchantOaConnected=false;
 h.lineState.lineConfig.messagingReady=false;
 assert.doesNotMatch(h.renderCustomerDetail(),/booking-line-reply/,"unbound merchants cannot send LINE notice");
 h.lineState.lineConfig.merchantOaConnected=true;
 h.lineState.lineConfig.messagingReady=true;
 assert.doesNotMatch(html,/取餐訂單管理/);
 h.customerState.customer.my_reservations[0].status="CANCELLED";
 const cancelled=h.renderCustomerDetail();
 assert.match(cancelled,/預約已取消/);
 assert.doesNotMatch(cancelled,/data-act="cancel-my-book"/);
});

test("one pickup order screen shows its own 15-second cancel and real status",()=>{
 const h=harness();h.routeState.detailKind="order";
 h.pickupState.customerHistory.orders=[{id:uuid,number:"P0012",status:"NEW",pickup_at:"2026-11-15 08:00",scheduled:true,total:110,created_at:new Date().toISOString(),items:[{name:"蛋餅",qty:2}]}];
 let html=h.renderCustomerDetail();
 assert.match(html,/訂單已送出/);
 assert.match(html,/P0012/);
 assert.match(html,/pickup-grace-seconds/);
 assert.match(html,/取消訂單/);
 assert.match(html,/蛋餅/);
 h.pickupState.customerHistory.orders[0].status="READY";
 html=h.renderCustomerDetail();
 assert.match(html,/餐點已完成待取/);
 assert.doesNotMatch(html,/data-act="pickup-cancel"/);
});

test("a foreign record ID is not accepted without a user-scoped record",()=>{
 const h=harness();h.routeState.detailId=other;
 assert.match(h.renderCustomerDetail(),/查無預約紀錄/);
 h.routeState.detailKind="order";
 assert.match(h.renderCustomerDetail(),/目前還無法取得這筆訂單/);
});

test("deep link includes identity-scoped record and back to history clears it",()=>{
 const h=harness();
 assert.ok(h.selectCustomerDetail("order",uuid));
 assert.equal(h.routeState.customerTab,"detail");
 assert.match(h.URLs.at(-1),/tab=detail/);
 assert.match(h.URLs.at(-1),/kind=order/);
 assert.match(h.URLs.at(-1),/item=29d38151/);
 h.returnToCustomerHistory();
 assert.equal(h.routeState.customerTab,"mine");
 assert.match(h.URLs.at(-1),/tab=mine/);
 assert.doesNotMatch(h.URLs.at(-1),/[?&]item=/);
 assert.equal(h.selectCustomerDetail("reservation","bad"),false);
});

test("all three successful customer flows navigate to a single detail/queue board",()=>{
 const book=read("saas/app/actions/booking-submit.js");
 const units=read("saas/app/actions/service-unit-actions.js");
 const orders=read("saas/app/pickup-mode.js");
 const queue=read("saas/app/actions/cross-store-actions.js");
 const history=read("saas/app/cross-store.js");
 const portal=read("saas/app/customer-booking.js");
 const router=read("saas/app/route-state.js");
 assert.match(book,/selectCustomerDetail\("reservation",result\.id\)/);
 assert.match(units,/selectCustomerDetail\("reservation",result\.id\)/);
 assert.match(units,/queueState\.progressTicketId=result\.id;routeState\.customerTab="progress"/);
 assert.match(orders,/selectCustomerDetail\("order",res\.id\)/);
 assert.match(queue,/queueState\.progressTicketId=result\.id/);
 assert.match(history,/customer-history-entry/);
 assert.match(history,/open-cross-order/);
 assert.match(portal,/nav\("我的紀錄"/);
 assert.match(portal,/html=renderCustomerDetail\(/);
 assert.match(router,/"detail"/);
 assert.match(read("saas/app/line-session.js"),/routeState\.customerTab==="detail"/);
});


test("customer pickup cancel closes exactly 15 seconds after creation",()=>{
 const created_at="2026-12-07T03:45:00Z",start=Date.parse(created_at);
 const order={created_at,status:"NEW"};
 assert.deepEqual(pickupCancellation(order,start),{deadline:start+15000,remaining:15});
 assert.equal(pickupCancellation(order,start+14999).remaining,1);
 assert.equal(pickupCancellation(order,start+15000).remaining,0);
 assert.equal(pickupCancellation({...order,status:"READY"},start).remaining,0);
 assert.equal(pickupCancellation({...order,created_at:"unknown"},start).remaining,0);
});


test("pickup detail identifies merchant cancellation without guessing whether it was previously accepted",()=>{
 const h=harness();h.routeState.detailKind="order";
 for(const [status,title,note] of [
  ["REJECTED","店家已取消訂單","這張訂單已由店家取消，不需要前往取餐"],
  ["CANCELLED","訂單已取消","這張訂單已取消，不需要前往取餐"],
  ["CANCELED","訂單已取消","這張訂單已取消，不需要前往取餐"],
  ["PICKED_UP","已完成取餐","這張訂單已取餐完成。"],
  ["READY","餐點已完成待取","餐點已完成，請前往店家取餐。"]
 ]){
  h.pickupState.customerHistory.orders=[{id:uuid,status,number:"QA-019"}];
  const html=h.renderCustomerDetail();
  assert.ok(html.includes("<h2>"+title+"</h2>"),status);
  assert.ok(html.includes(note),status);
  assert.doesNotMatch(html,/店家未接單|店家未接受|請依目前訂單進度安排取餐|data-act="pickup-cancel"/,status);
 }
});

test("pickup receipt keeps the exact item options and note after pickup without using the active draft",()=>{
 const h=harness();h.routeState.detailKind="order";
 const order={id:uuid,number:"P0012",status:"PICKED_UP",note:"不要加辣 & <原包裝>",
   items:[{name:"招牌蛋餅",qty:1,options:[{choice_name:"加起司"}]},{name:"招牌蛋餅",qty:2,options:[{name:"不要蔥"}]},{name:"奶茶",qty:1}]};
 h.pickupState.customerHistory={orders:[order,{...order,id:other,note:"另一筆訂單的備註"}]};
 const html=h.renderCustomerDetail();
 assert.match(html,/已完成取餐/);
 assert.match(html,/招牌蛋餅（加起司） × 1/);
 assert.match(html,/招牌蛋餅（不要蔥） × 2/);
 assert.match(html,/奶茶 × 1/);
 assert.match(html,/給店家的備註/);
 assert.match(html,/不要加辣 &amp; &lt;原包裝>/);
 assert.doesNotMatch(html,/另一筆訂單的備註/);
 for(const note of [null,"","   "]){order.note=note;assert.doesNotMatch(h.renderCustomerDetail(),/給店家的備註/);}
});
