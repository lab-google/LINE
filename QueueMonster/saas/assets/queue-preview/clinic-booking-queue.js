// Only the isolated clinic coordinator owns this lifecycle.
const activeStatuses=new Set(["WAITING","HOLD","CALLED","PASSED"]);
export const clinicBookingAllowsQueue=booking=>!!booking&&!booking.deleted_at&&booking.status==="CHECKED_IN";
export const isClinicBookingTicket=ticket=>ticket?.source==="RESERVATION"&&!!ticket.reservation_id;

export function trialClinicQueueTransition(booking,tickets){
 const ticket=tickets.find(t=>isClinicBookingTicket(t)&&t.reservation_id===booking.id);
 if(clinicBookingAllowsQueue(booking)){
  if(!ticket)return {kind:"issue"};
  // Reversing a booking correction can recover the same ticket at the end, never ahead of others.
  if(!ticket.deleted_at&&ticket.status==="CANCELLED"&&ticket.withdrawn_by_booking)
   return {kind:"restore",ticket,status:"WAITING",withdrawn:false};
 }else if(ticket&&activeStatuses.has(ticket.status)){
  const completed=booking.status==="COMPLETED"&&!booking.deleted_at;
  return {kind:"close",ticket,status:completed?"COMPLETED":"CANCELLED",withdrawn:!completed};
 }
 return {kind:"none"};
}

export function trialClinicQueueStatusAllowed(ticket,status,bookings){
 return !isClinicBookingTicket(ticket)||!activeStatuses.has(status)||
  clinicBookingAllowsQueue(bookings.find(b=>b.id===ticket.reservation_id));
}
