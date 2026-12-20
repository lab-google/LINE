// Apply the existing history status filter and the entered receipt number to
// orders already handed to the trial counter. No contact or prefix search.
export function trialPickupHistoryLookup(orders,filter,draft,query){
 const number=query.trim().toUpperCase();
 const invalid=!!number&&!/^B[0-9]{3,11}$/.test(number);
 const matched=invalid?[]:orders.filter(order=>
  (filter==="all"||(filter==="closed")===["PICKED_UP","CANCELLED","REJECTED"].includes(order.status))&&
  (!number||order.number===number));
 return {data:{orders:matched,total:matched.length,page_size:25},search:{draft,number,invalid}};
}
