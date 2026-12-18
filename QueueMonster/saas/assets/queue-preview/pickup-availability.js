const releasesSlot=status=>status==="CANCELLED"||status==="REJECTED";

// Count reservations, not quantity, including orders still in their grace window.
export function trialPickupSlotUsage(orders){
 const counts={};
 for(const order of orders){
  if(order?.scheduled!==true||releasesSlot(order.status)||typeof order.pickup_at!=="string")continue;
  counts[order.pickup_at]=(counts[order.pickup_at]||0)+1;
 }
 return counts;
}

export function trialPickupRestoreBlocked(slots,usage,order,next,now=Date.now()){
 if(order?.scheduled!==true||!releasesSlot(order.status)||releasesSlot(next))return false;
 const [day,time]=String(order.pickup_at).split(" ");
 if(!(Date.parse(day+"T"+time+":00+08:00")>now))return false;
 const slot=slots.find(row=>row.time===time);
 return !!slot&&(usage[order.pickup_at]||0)>=slot.left;
}

// The fixture and its booking coordinator share one wall-clock policy.
// Parse a Taiwan civil date explicitly, rather than using the browser timezone.
export function trialScheduledPickupSlots(slots,day,now=Date.now(),usage={}){
 if(typeof day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(day))return [];
 const civil=Date.parse(day+"T00:00:00Z");
 if(!Number.isFinite(civil)||new Date(civil).toISOString().slice(0,10)!==day)return [];
 return slots.map(slot=>({...slot,left:Math.max(0,slot.left-(usage[day+" "+slot.time]||0))}))
  .filter(({time,left})=>left>0&&Date.parse(day+"T"+time+":00+08:00")>now);
}
