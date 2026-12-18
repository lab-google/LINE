import {pickupCancellation} from "../../app/pickup-cancel-window.js";

// Handoff is independent of the merchant's reversible order status.
export function trialPickupHandoff(order,now=Date.now()){
 const {deadline}=pickupCancellation({status:"NEW",created_at:order?.created_at},now);
 if(order?.withdrawn_before_handoff||!Number.isFinite(deadline)||!Number.isFinite(now))
  return {released:false,canWithdraw:false,next:Infinity};
 const released=now>=deadline;
 const canWithdraw=!released&&order.status==="NEW";
 return {released,canWithdraw,next:canWithdraw?deadline:Infinity};
}
