// Preview equivalent of the selected-call contract: a targeted call cannot displace a pending call.
export const trialSelectedCallReasonProblem="請輸入 2～200 字的指定叫號原因，不可包含控制字元。";
export function trialSelectedCallProblem(ticket,pending,reason){
 if(!ticket||ticket.deleted_at||ticket.status!=="WAITING")return "只能指定仍在等候中的號碼。";
 if(pending)return "請先處理 "+pending.number+" 的叫號，再指定其他號碼。";
 const why=typeof reason==="string"?reason.trim():"", length=[...why].length;
 if(length<2||length>200||/\p{Cc}/u.test(why))return trialSelectedCallReasonProblem;
 return "";
}
