// Browser-local preview of the existing queue-near thresholds. The ordinary
// repair trial is one queue: count only earlier WAITING tickets. The progress
// board separately includes people already in service; do not reuse that number.
export function captureTrialRepairNearAlerts(tickets,thresholds,seen){
 let ahead=0;
 for(const ticket of tickets){
  if(ticket.deleted_at||ticket.status!=="WAITING")continue;
  const threshold=thresholds[ticket.id];
  if(ticket.own&&(threshold===3||threshold===5)&&ahead<=threshold&&!seen.has(ticket.id)){
   seen.set(ticket.id,{threshold,ahead});
  }
  ahead++;
 }
}
