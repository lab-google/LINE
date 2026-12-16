import {authState} from "../state/authState.js";
import {routeState} from "../state/routeState.js";
import {staffState} from "../state/staffState.js";
import {act,rpc} from "../data-loading.js";
import {pickupStatusLabel} from "../customer-service-status.js";

const pickupOrderConflict="訂單狀態已被其他店員更新，請重新整理";

export async function updateStaffPickupOrder(state,refresh,{id,desired,expected}){
 const merchant=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role;
 function currentStaffOrderScope(){
  return routeState.view==="staff"&&staffState.staffTab==="orders"&&merchant===routeState.slug&&
   actor===authState.session?.user?.id&&role===staffState.staff?.role;
 }
 if(!id||desired===expected||!merchant||!actor||!currentStaffOrderScope()||!state.staff||state.staffSlug!==merchant||state.staff.can_update===false)return;
 if(["REJECTED","CANCELLED"].includes(desired)&&!confirm("確定要取消這筆訂單？"))return;
 if(desired==="PICKED_UP"&&!confirm("確認顧客已領取這筆訂單？"))return;
 await act(async()=>{
  let receipt;
  try{
   receipt=await rpc("so_pickup_update",{p_slug:merchant,p_order_id:id,p_expected:expected,p_status:desired});
  }catch(error){
   if(error?.message?.trim()!==pickupOrderConflict||!currentStaffOrderScope())throw error;
   // Refresh only the existing order data, never replay a rejected change.
   state.staff=null;
   await refresh();
   if(!currentStaffOrderScope())throw error;
   if(!state.staff||state.staffSlug!==merchant)
    throw Error("訂單狀態已被其他店員更新，原操作未執行。尚未取得最新狀態，請重新讀取取餐訂單。");
   throw Error("訂單狀態已被其他店員更新，原操作未執行。清單已更新，請依最新狀態操作。");
  }
  if(receipt?.changed!==true||receipt.status!==desired){
   // An ambiguous response is not a success and must never replay the update.
   if(!currentStaffOrderScope())throw Error("未收到可確認的訂單回執，請回到原店家核對。");
   state.staff=null;
   let refreshed=false;
   try{await refresh();}catch{/* Leave the stale controls hidden. */}
   if(currentStaffOrderScope())refreshed=!!state.staff&&state.staffSlug===merchant;
   throw Error(refreshed?
    "未收到可確認的訂單回執。已重新讀取清單，請核對目前狀態；未自動重送。":
    "未收到可確認的訂單回執，請重新讀取取餐訂單後核對；未自動重送。");
  }
  return "訂單狀態已更新為："+pickupStatusLabel(desired);
 });
}
