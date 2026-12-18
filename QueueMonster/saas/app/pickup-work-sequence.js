// The staff and public preview contracts expose Taipei business time as YYYY-MM-DD HH:mm.
const minute=value=>{
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value))return Infinity;
 // A synthetic UTC key preserves Taipei wall-clock order and avoids the browser's own zone.
 // Round-trip validation rejects overflow such as 02-30 and 24:00.
 const local=value.replace(" ","T"),timestamp=Date.parse(local+":00Z");
 return Number.isFinite(timestamp)&&new Date(timestamp).toISOString().slice(0,16)===local?timestamp:Infinity;
};
export function pickupWorkSequence(rows,byPreparation=false){
 return rows.map((order,index)=>{
  const pickup=minute(order.pickup_at),prepare=minute(order.prepare_at);
  return {order,index,pickup,first:byPreparation&&Number.isFinite(prepare)?prepare:pickup};
 }).sort((a,b)=>a.first-b.first||a.pickup-b.pickup||a.index-b.index).map(x=>x.order);
}
