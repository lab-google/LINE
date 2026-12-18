// The fixture and its booking coordinator share one wall-clock policy.
// Parse a Taiwan civil date explicitly, rather than using the browser timezone.
export function trialScheduledPickupSlots(slots,day,now=Date.now()){
 if(typeof day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(day))return [];
 const civil=Date.parse(day+"T00:00:00Z");
 if(!Number.isFinite(civil)||new Date(civil).toISOString().slice(0,10)!==day)return [];
 return slots.filter(({time,left})=>left>0&&Date.parse(day+"T"+time+":00+08:00")>now);
}
