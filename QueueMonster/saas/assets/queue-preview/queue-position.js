// Match the regular and per-session service queue receipts using demo data only.
const inService=new Set(["CALLED","ARRIVED","ADMITTED","SERVING"]);
export function trialQueueAhead(ticket,ordered,inLane){
 const lane=ordered.filter(row=>!row.deleted_at&&inLane(row));
 const index=lane.findIndex(row=>row.id===ticket.id);
 if(index<0)return null;
 if(inService.has(ticket.status))return 0;
 if(ticket.status!=="WAITING")return null;
 return lane.reduce((total,row,i)=>total+
   Number(inService.has(row.status)||(row.status==="WAITING"&&i<index)),0);
}
