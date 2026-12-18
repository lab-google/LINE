// The repair demo has one simulated customer identity; display names are not identifiers.
const live=new Set(["WAITING","HOLD","CALLED","ARRIVED","ADMITTED","SERVING"]);

export function trialRepairQueueConflict(tickets,target,status){
 if(!target?.own||!live.has(status))return null;
 return tickets.find(row=>row.own&&row.id!==target.id&&!row.deleted_at&&live.has(row.status))||null;
}
