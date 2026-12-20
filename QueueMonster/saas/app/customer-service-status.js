// Customer-visible pickup states have one owner for both the shop and cross-store views.
const pickupStates=Object.freeze({
 NEW:["待店家接單",true],ACCEPTED:["已接單・待製作",true],PREPARING:["製作中",true],
 READY:["已完成待取",true],PICKED_UP:["已取餐",false],REJECTED:["店家已取消訂單",false],
 CANCELLED:["已取消",false],CANCELED:["已取消",false]
});
const otherActive=new Set(["CONFIRMED","CHECKED_IN","WAITING","HOLD","CALLED","ARRIVED","ADMITTED","SERVING"]);
const otherLabels=Object.freeze({CONFIRMED:"已預約",CHECKED_IN:"已報到",WAITING:"等待中",HOLD:"暫停等候",
 CALLED:"已叫號",ARRIVED:"已報到",ADMITTED:"已入場",SERVING:"服務中",NO_SHOW:"未到",PASSED:"已過號",
 COMPLETED:"已完成",DONE:"已完成",CANCELLED:"已取消",CANCELED:"已取消"});
const code=value=>String(value||"").toUpperCase();
export const pickupStatusLabel=value=>pickupStates[code(value)]?.[0]||value;
// The existing boolean is the order's selected method, independent of readiness.
export function pickupReadyInstruction(scheduled){
 return scheduled===true?"餐點已完成，請依原訂取餐時間到店。":
  scheduled===false?"餐點已完成，請前往店家取餐。":"餐點已完成，請確認原訂取餐時間。";
}
export const kitchenPickupLabel=scheduled=>scheduled===true?"指定時間取餐":scheduled===false?"立即取餐":"取餐";
export const customerServiceLabel=(kind,value)=>kind==="order"?pickupStatusLabel(value):(otherLabels[code(value)]||value);
export function matchesCustomerScope(scope,kind,value){
 if(scope!=="active"&&scope!=="history")return true;
 const state=code(value);
 const active=kind==="order"?pickupStates[state]?.[1]===true:otherActive.has(state);
 const ended=kind==="order"?pickupStates[state]?.[1]===false:Object.hasOwn(otherLabels,state)&&!active;
 return scope==="active"?active:ended;
}
