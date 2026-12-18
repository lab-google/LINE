const taipeiMinutes=new Intl.DateTimeFormat("sv-SE",{
 timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
});

export const trialPickupMinute=milliseconds=>taipeiMinutes.format(milliseconds);
export function trialPreparation(order,prepMinutes,now=Date.now()){
 const pickup=Date.parse(String(order.pickup_at).replace(" ","T")+":00+08:00");
 const at=pickup-prepMinutes*60000;
 return {at,prepare_at:Number.isFinite(at)?trialPickupMinute(at):"—",can_prepare:!order.scheduled||now>=at};
}

// In the demo, accepting and cancelling remain possible early, but the demo
// teaches the proper kitchen flow before exposing a pickup as actionable.
export function trialPickupStatusAllowed(status,canPrepare){
 return canPrepare||!["PREPARING","READY","PICKED_UP"].includes(status);
}
