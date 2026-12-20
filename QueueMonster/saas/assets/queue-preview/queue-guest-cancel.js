const customerMayCancel=new Set(["WAITING","HOLD","PASSED"]);

// A guest decision is limited to their own still-cancellable local ticket.
// The display number can repeat after a reset, so the prompt is not its identity.
export function trialQueueCancellation(ticket,resetEpoch){
 if(!ticket?.own||ticket.deleted_at||!customerMayCancel.has(ticket.status)||
    typeof ticket.id!=="string"||!ticket.id||typeof ticket.number!=="string"||!ticket.number)return null;
 const batch=ticket.preview_queue_round?"（批次 "+ticket.preview_queue_round+"）":"";
 const room=ticket.unit?"，"+ticket.unit:"";
 return {
  scope:JSON.stringify([resetEpoch,ticket.id,ticket.number,ticket.day,ticket.status,ticket.service_session_id,
   ticket.preview_queue_round,ticket.hold_count,ticket.hold_until]),
  message:"確定取消試用候位 "+ticket.number+batch+room+"？\n取消後這張票不再候位；若仍需要服務，請重新取號。"
 };
}
