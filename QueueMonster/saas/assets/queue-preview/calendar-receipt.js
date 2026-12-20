// The offline trial supplies the same daily status and headcount fields as
// the real calendar receipt, without calling a service or borrowing its data.
const dayStatusField=new Map([
 ["CONFIRMED","confirmed"],["CHECKED_IN","checked_in"],["COMPLETED","completed"],["CANCELLED","cancelled"],["NO_SHOW","no_show"]
]);

export function trialBookingCalendar(bookings,period,status,unitId=""){
 const days=new Set(period.days);
 const items=bookings.filter(b=>!b.deleted_at&&days.has(b.day)&&dayStatusField.has(b.status)&&
  (status==="ALL"||b.status===status)&&(!unitId||b.service_unit_id===unitId)).sort((a,b)=>
   a.day.localeCompare(b.day)||a.time.localeCompare(b.time)||a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
 const daily=new Map();
 for(const booking of items){
  const day=booking.day,field=dayStatusField.get(booking.status);
  let group=daily.get(day);
  if(!group){
   group={day,total:0,booked_people:0,confirmed:0,checked_in:0,completed:0,cancelled:0,no_show:0};
   daily.set(day,group);
  }
  group.total++;
  group[field]++;
  if(field==="confirmed"||field==="checked_in")group.booked_people+=booking.party;
 }
 return {daily:[...daily.values()],items,total:items.length,has_more:false};
}
