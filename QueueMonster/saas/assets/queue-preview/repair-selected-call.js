// Preview equivalent of the selected-call contract: a targeted call cannot displace a pending call.
export const trialSelectedCallReasonProblem="請輸入 2～200 字的指定叫號原因，不可包含控制字元。";
export function trialCallDisplacementProblem(ticket,pending){
 if(!ticket||!pending||ticket===pending||ticket.id&&ticket.id===pending.id)return "";
 const duplicateNumber=ticket.number===pending.number&&Number.isSafeInteger(pending.preview_queue_round);
 const currentLabel=pending.number+(duplicateNumber?"（批次 "+pending.preview_queue_round+"）":"");
 return "請先處理 "+currentLabel+" 的叫號，再指定其他號碼。";
}
export function trialSelectedCallProblem(ticket,pending,reason){
 if(!ticket||ticket.deleted_at||ticket.status!=="WAITING")return "只能指定仍在等候中的號碼。";
 const displacement=trialCallDisplacementProblem(ticket,pending);
 if(displacement)return displacement;
 const why=typeof reason==="string"?reason.trim():"", length=[...why].length;
 if(length<2||length>200||/\p{Cc}/u.test(why))return trialSelectedCallReasonProblem;
 return "";
}
