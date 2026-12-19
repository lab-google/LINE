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

export function clinicEditSlots(booking,sessions,date,now){
 if(!booking?.service_unit_id||!booking.service_session_id)return [];
 const sameRoom=sessions.filter(s=>s.date===date&&s.unit_id===booking.service_unit_id);
 return sameRoom.filter(s=>{
  const start=Date.parse(s.date+"T"+s.start+":00+08:00");
  return s.active&&s.id&&sameRoom.filter(row=>row.id===s.id).length===1&&
   Number.isFinite(start)&&start>now&&Number.isSafeInteger(s.capacity)&&s.capacity>=0&&
   Number.isSafeInteger(s.booked)&&s.booked>=0;
 }).map(s=>{
  const original=s.id===booking.service_session_id&&s.date===booking.day&&clinicConsumesSeat(booking.status)?booking.party:0;
  return {id:s.id,time:s.start,label:booking.unit+" ・ "+s.name+" "+s.start+"–"+s.end,
   available:Math.min(s.capacity,Math.max(0,s.capacity-s.booked+original))};
 });
}
