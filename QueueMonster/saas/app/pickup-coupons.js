
import {authState} from "./state/authState.js";
import {staffState} from "./state/staffState.js";
import {routeState} from "./state/routeState.js";
import {rpc,act} from "./data-loading.js";
import {box,btn,esc,field} from "./shared-ui.js";
import {render} from "./staff-layout.js";

export const couponState={code:"",preview:null,admin:[],edit:null};
let pendingAdmin=null,pickupCouponEditRevision=0;
function adminScope(){
 const user=authState.session?.user,staff=staffState.staff;
 if(routeState.view!=="staff"||staffState.staffTab!=="customers"||!routeState.slug||
    !user?.id||user.is_anonymous||!staff?.tenant||!["OWNER","MANAGER","PLATFORM"].includes(staff.role))return "";
 return JSON.stringify([routeState.slug,staff.tenant.slug||"",user.id,staff.role]);
}
function currentAdmin(){const scope=adminScope();return scope&&scope===pendingAdmin?.scope?pendingAdmin:null;}
const money=x=>"NT$ "+Number(x||0).toLocaleString("zh-TW",{maximumFractionDigits:2});
export const pickupCouponCode=()=>couponState.code.trim().toUpperCase();
function pickupCouponActor(){
 const user=authState.session?.user;
 return routeState.view==="customer"&&routeState.customerTab==="order"&&!user?.is_anonymous?user?.id||"":"";
}
export function currentPickupCoupon(total){
 const quote=couponState.preview,actor=pickupCouponActor();
 return actor&&quote&&quote.actor===actor&&quote.slug===routeState.slug&&quote.cartAmount===total&&quote.code===pickupCouponCode()?quote:null;
}
export async function loadCouponAdmin(){
 const scope=adminScope();
 if(!scope)return;
 const request={scope,status:"loading",rows:[]};
 if(pendingAdmin?.scope!==scope)couponState.edit=null;
 pendingAdmin=request;
 couponState.admin=[];
 try{
  const rows=await rpc("so_pickup_coupon_admin",{p_slug:routeState.slug});
  if(currentAdmin()!==request)return;
  if(!Array.isArray(rows)||rows.some(row=>typeof row?.code!=="string"||!row.code))throw Error("優惠碼清單格式無法確認");
  request.rows=rows;couponState.admin=rows;request.status="ready";
 }catch(error){
  if(currentAdmin()!==request)return;
  request.status="error";console.warn("優惠碼管理暫時無法讀取",error);
 }
}
export function renderCouponCustomer(total,groupId=""){
 if(groupId)return '<p class="small">團體訂餐由主揪統一結帳，目前優惠碼僅適用個人訂餐。</p>';
 const quote=currentPickupCoupon(total);
 return '<div class="inset" style="margin:12px 0">'+
 '<strong>店家優惠碼（選填）</strong>'+
 '<div class="staff-actionbar"><input class="field" id="pickup-coupon-code" aria-label="優惠碼" maxlength="24" placeholder="輸入店家優惠碼" value="'+esc(couponState.code)+'">'+
 btn("套用優惠碼","pickup-coupon-preview","outline")+'</div>'+
 (quote?'<p class="notice">優惠折抵 '+money(quote.discount)+'，預計應付 '+money(quote.estimated_payable)+'</p>':
 (couponState.code?'<p class="small">確認優惠碼後才會套用折抵；餐點小計變更後需重新套用。</p>':''))+
 '<p class="small">優惠金額由店家設定，下單時重新確認是否符合門檻、次數與有效期限；實際付款仍依店家現場方式。</p></div>';
}
export function renderCouponAdmin(){
 const admin=currentAdmin();
 if(!adminScope())return "";
 if(admin?.status!=="ready")return box("本店熟客優惠碼",admin?.status==="error"?
  '<p class="alert" role="alert">暫時無法讀取優惠碼。原有優惠碼不受影響。</p>'+btn("重新讀取優惠碼","pickup-coupon-admin-retry","outline"):
  '<p class="small" role="status">正在讀取優惠碼…</p>');
 const e=couponState.edit||{};
 const rows=admin.rows.map(c=>'<tr><td><strong>'+esc(c.code)+'</strong></td><td>'+money(c.discount)+
 '</td><td>'+money(c.minimum)+'</td><td>'+esc(c.uses)+' / '+esc(c.max_uses)+'</td><td>'+
 esc(c.ends_at)+'</td><td>'+esc(c.active?'啟用':'已停用')+'</td><td>'+
 btn("編輯","pickup-coupon-edit","outline",'data-code="'+esc(c.code)+'"')+'</td></tr>').join("");
 return box("本店熟客優惠碼",
 '<p class="small">可發給熟客的店家專屬折價碼。每位顧客同一碼最多使用一次，店家可設定折抵金額、最低消費、總使用次數及有效期限。不含線上收款。</p>'+
 (rows?'<div class="scroll"><table class="rows"><thead><tr><th>優惠碼</th><th>折抵</th><th>低消</th><th>使用次數</th><th>到期日</th><th>狀態</th><th></th></tr></thead><tbody>'+rows+'</tbody></table></div>':
 '<p class="small">目前還沒有建立優惠碼。</p>')+
 '<div class="grid"><div>'+field("優惠碼（英數或 -，4～24 碼）","pickup-coupon-admin-code",e.code||"","text",'maxlength="24" placeholder="WELCOME50"')+
 field("折抵金額（NT$）","pickup-coupon-discount",e.discount??50,"number",'min="1" max="10000"')+
 field("最低消費門檻（NT$，無門檻請輸入 0）","pickup-coupon-minimum",e.minimum??100,"number",'min="0" max="100000"')+'</div><div>'+
 field("最多使用次數（所有顧客合計）","pickup-coupon-max",e.max_uses??100,"number",'min="1" max="100000"')+
 field("優惠截止日期","pickup-coupon-expiry",e.ends_at||"","date")+
 '<label class="checklist"><input type="checkbox" id="pickup-coupon-active" '+(e.active===false?'':'checked')+'> 開放使用</label></div></div>'+
 '<div class="staff-actionbar">'+btn("儲存優惠碼","pickup-coupon-save","primary")+
 (couponState.edit?btn("取消編輯","pickup-coupon-clear","outline"):'')+'</div>');
}
export function initializeCouponInputs(onChange=()=>{}){
 document.addEventListener("input",event=>{
  if(event.target?.id==="pickup-coupon-code"){
   couponState.code=event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g,"").slice(0,24);
   event.target.value=couponState.code;
   pickupCouponEditRevision++;
   const hadQuote=!!couponState.preview;
   couponState.preview=null;
   const leftReview=onChange();
   if(hadQuote||leftReview){
    const caret=event.target.selectionStart;
    render();
    const next=document.getElementById("pickup-coupon-code");
    next?.focus({preventScroll:true});
    if(caret!=null)next?.setSelectionRange(caret,caret);
   }
  }
 });
}
function couponAmounts(discountText,minimumText,maxText){
 const decimal=/^(?:\d+(?:\.\d*)?|\.\d+)$/;
 const discount=Number(discountText),minimum=Number(minimumText),max=Number(maxText);
 if(!decimal.test(discountText)||!decimal.test(minimumText)||!/^\d+$/.test(maxText)||
     !Number.isFinite(discount)||discount<=0||discount>10000||
     !Number.isFinite(minimum)||minimum<0||minimum>100000||!Number.isSafeInteger(max)||max<1||max>100000)return null;
 return {discount,minimum,max};
}
function couponExpiry(date,now=new Date()){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 const midnight=new Date(date+"T00:00:00Z");
 if(!Number.isFinite(midnight.valueOf())||midnight.toISOString().slice(0,10)!==date)return null;
 const ends=new Date(date+"T23:59:59+08:00");
 return ends>now?ends:null;
}
export async function handleCouponAction(action,button,total){
 if(!action.startsWith("pickup-coupon-"))return false;
 if(action==="pickup-coupon-admin-retry"){
  const loading=loadCouponAdmin();render();await loading;render();return true;
 }
 if(["pickup-coupon-clear","pickup-coupon-edit","pickup-coupon-save"].includes(action)&&currentAdmin()?.status!=="ready")return true;
 if(action==="pickup-coupon-clear"){couponState.edit=null;render();return true;}
 if(action==="pickup-coupon-edit"){
   const code=button.dataset.code;
   couponState.edit=currentAdmin().rows.find(x=>x.code===code)||null;
   render();return true;
 }
 if(action==="pickup-coupon-preview"){
   const code=pickupCouponCode(),slug=routeState.slug,actor=pickupCouponActor();
   if(!actor)return true;
   const revision=pickupCouponEditRevision;
   const current=()=>pickupCouponEditRevision===revision&&pickupCouponActor()===actor&&routeState.slug===slug&&pickupCouponCode()===code;
   if(!code){window.alert("請先輸入店家優惠碼");return true;}
   await act(async()=>{
     if(!current())throw Error("訂餐身分或門市已變更，請重新套用優惠碼。");
     couponState.preview=null;
     const result=await rpc("so_pickup_coupon_preview",{p_slug:slug,p_code:code,p_estimated_total:total});
     if(!current())throw Error("訂餐身分、門市或優惠碼已變更，請重新套用。");
     const discount=result?.discount,payable=result?.estimated_payable;
     if(result?.code!==code||!Number.isFinite(discount)||!Number.isFinite(payable)||
        discount<0||payable<0||Math.abs(discount+payable-total)>0.01)
       throw Error("優惠碼金額無法確認，請重新套用。");
     couponState.preview={code,discount,estimated_payable:payable,cartAmount:total,slug,actor};
     return "優惠碼已確認：折抵 "+money(discount);
   });return true;
 }
 if(action==="pickup-coupon-save"){
   const value=id=>document.getElementById(id)?.value?.trim()||"";
   const code=value("pickup-coupon-admin-code").toUpperCase();
   const amounts=couponAmounts(value("pickup-coupon-discount"),value("pickup-coupon-minimum"),value("pickup-coupon-max"));
   const date=value("pickup-coupon-expiry");
   const ends=couponExpiry(date);
   if(!/^[A-Z0-9-]{4,24}$/.test(code)||!amounts||
     !ends){
       window.alert("請確認優惠碼格式、折抵金額、最低消費、次數與到期日");return true;
   }
   const {discount,minimum,max}=amounts;
   const scope=adminScope(),slug=routeState.slug,staff=staffState.staff,edit=couponState.edit;
   const sameStore=()=>!!scope&&adminScope()===scope&&staffState.staff===staff;
   if(!sameStore())return true;
   const payload={p_slug:slug,p_code:code,p_discount:discount,p_minimum:minimum,
     p_max_uses:max,p_ends_at:ends.toISOString(),p_active:!!document.getElementById("pickup-coupon-active")?.checked};
   await act(async()=>{
     if(!sameStore())throw Error("門市或帳號已變更，未送出優惠碼設定。");
     const receipt=await rpc("so_pickup_coupon_save",payload);
     if(!sameStore()||receipt?.saved!==true||receipt.code!==code)
       throw Error("無法確認原門市的優惠碼設定，請先重查，不要直接重送。");
     if(couponState.edit===edit)couponState.edit=null;
     await loadCouponAdmin();
     if(adminScope()!==scope)throw Error("門市或帳號已變更，請回原門市確認優惠碼。");
     return "優惠碼 "+code+" 已儲存";
   });return true;
 }
 return false;
}
