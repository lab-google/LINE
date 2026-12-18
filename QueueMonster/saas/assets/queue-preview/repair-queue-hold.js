import {queueCallAvailability} from "../../app/staff/queue-eligibility.js";

// The ordinary repair demo uses the site's default: 20 minutes, then return to the end on the next call.
export const repairTrialHoldUntil=(now=Date.now())=>new Date(now+20*60*1000).toISOString();
export function repairTrialQueueForCall(tickets,now=Date.now()){
 const {due}=queueCallAvailability(tickets.filter(t=>!t.deleted_at),now);
 if(!due.size)return tickets;
 return [...tickets.filter(t=>!due.has(t.id)),
  ...tickets.filter(t=>due.has(t.id)).map(t=>({...t,status:"WAITING",hold_until:null}))];
}
