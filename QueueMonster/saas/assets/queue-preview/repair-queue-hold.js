import {queueCallAvailability} from "../../app/staff/queue-eligibility.js";

// The ordinary repair demo uses the site's default: 20 minutes, then return to the end on the next call.
export const repairTrialHoldUntil=(now=Date.now())=>new Date(now+20*60*1000).toISOString();
export function repairTrialHeldCallProblem(ticket,now=Date.now()){
 if(ticket?.status!=="HOLD"||ticket.deleted_at)return "";
 return queueCallAvailability([ticket],now).due.has(ticket.id)?
  "這張號碼已到保留期限；請用「叫下一位」，系統會依規則把它放回隊尾。":
  "這張號碼正在保留；請先恢復候位，再依隊伍順序叫號。";
}
export function repairTrialQueueForCall(tickets,now=Date.now()){
 const {due}=queueCallAvailability(tickets.filter(t=>!t.deleted_at),now);
 if(!due.size)return tickets;
 return [...tickets.filter(t=>!due.has(t.id)),
  ...tickets.filter(t=>due.has(t.id)).map(t=>({...t,status:"WAITING",hold_until:null}))];
}


// A private read of the same ticket and deadline the staff queue uses. It
// cannot restore the ticket; the existing call/resume path remains authoritative.
export function repairTrialGuestHold(ticket,now=Date.now()){
 if(!ticket?.own||ticket.deleted_at||ticket.status!=="HOLD")return null;
 const expiry=Date.parse(ticket.hold_until);
 if(!Number.isFinite(expiry))return null;
 return {id:ticket.id,expiry,expired:queueCallAvailability([ticket],now).due.has(ticket.id)};
}
