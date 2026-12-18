const valid=new Set(["NEW","ACCEPTED","PREPARING","READY","PICKED_UP","REJECTED","CANCELLED"]);
export function trialPickupStaffDecision(order,expected,desired){
 if(!order||order.status!==expected||expected===desired||!valid.has(expected)||!valid.has(desired))return null;
 const number=order.number;
 return {confirm:desired==="PICKED_UP"?"確認顧客已領取 "+number+"？":
  ["REJECTED","CANCELLED"].includes(desired)?"確定要取消 "+number+"？":""};
}
