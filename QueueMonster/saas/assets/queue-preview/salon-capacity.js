const capacityPerSlot=3;
export const salonCountsTowardCapacity=status=>status==="CONFIRMED"||status==="CHECKED_IN";

export function salonSlotRemaining(bookings,day,time,excludeId=null){
 const occupied=bookings.reduce((count,booking)=>
  booking.id!==excludeId&&!booking.deleted_at&&booking.day===day&&booking.time===time&&
  salonCountsTowardCapacity(booking.status)?count+booking.party:count,0);
 return Math.max(0,capacityPerSlot-occupied);
}
