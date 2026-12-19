// The trial's session list, booking submission and staff restoration share one occupancy rule.
// A completed visit still occupies its original session's capacity.
export const clinicConsumesSeat=status=>["CONFIRMED","CHECKED_IN","COMPLETED"].includes(status);

export function clinicRestoreProblem(booking,sessions){
 const s=sessions.find(s=>s.id===booking.service_session_id&&s.unit_id===booking.service_unit_id&&s.date===booking.day&&s.active);
 if(!s||!Number.isSafeInteger(s.capacity)||s.capacity<0||!Number.isSafeInteger(s.booked)||s.booked<0||!Number.isSafeInteger(booking.party)||booking.party<1)
  return "無法確認原診間場次與名額；預約 "+booking.number+" 未恢復。";
 const left=Math.max(0,s.capacity-s.booked);
 return left<booking.party?(booking.unit||"原診間")+" "+s.date+" 場次剩 "+left+" 位，少於這筆預約的 "+booking.party+" 位；預約 "+booking.number+" 未恢復。":"";
}
