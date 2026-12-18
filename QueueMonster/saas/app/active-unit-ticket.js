// Only pass the current customer's own tickets, never the merchant list.
// The fixture exposes service_session_id; so_unit_records supplies session_id.
const active=new Set(["WAITING","CALLED","ARRIVED","ADMITTED","SERVING","HOLD"]);
export function existingUnitTicket(tickets,sessionId){
 if(!sessionId||!Array.isArray(tickets))return null;
 return tickets.find(t=>t?.id&&t.number&&!t.deleted_at&&active.has(t.status)&&
   (t.session_id??t.service_session_id)===sessionId)||null;
}
