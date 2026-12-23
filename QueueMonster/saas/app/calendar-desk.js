// A pointer to one existing booking in the current staff workspace, not a copy of
// a calendar row and never a new editing or data-loading endpoint.
let selected=null;
export function calendarDesk(staff,merchant,viewer){
 if(!merchant||!viewer||staff?.tenant?.slug!==merchant)return null;
 // Most staff tabs do not use the calendar. Build this read-only index at
 // most once per view and only when needed.
 let records;
 const lookup=id=>{
  if(!id)return null;
  if(!records){
   records=new Map();
   for(const list of [staff.pending_reservations,staff.processed_reservations])for(const row of list||[]){
    if(typeof row?.id!=="string"||!row.id||row.deleted_at)continue;
    records.set(row.id,records.has(row.id)?null:row);
   }
  }
  return records.get(id)||null;
 };
 // Both read models can be individually valid but from different refreshes.
 // Never carry an apparent old time/status into a newer desk action.
 const stateFor=row=>{
  const match=lookup(row?.id);
  if(!match||row.deleted_at)return "unavailable";
  const same=!!row.day&&!!row.time&&typeof row.status==="string"&&
   row.day===match.day&&String(row.time).slice(0,5)===String(match.time).slice(0,5)&&
   row.status===match.status&&Number.isInteger(Number(row.party))&&Number(row.party)>0&&Number(row.party)===Number(match.party);
  return same?"ready":"changed";
 };
 const current=selected?.merchant===merchant&&selected?.viewer===viewer?selected.id:"";
 return {
  current,record:lookup(current),stateFor,
  open(id,visible){
   const row=visible?.find(row=>row.id===id);
   if(!row||stateFor(row)!=="ready")return false;
   selected={merchant,viewer,id};return true;
  }
 };
}
export function leaveCalendarDesk(){selected=null;}
export function focusCalendarDesk(doc,id){
 const row=id&&[...doc.querySelectorAll('[data-act="open-calendar-booking"]')].find(b=>b.dataset.id===id);
 (id?(row||doc.querySelector(".booking-calendar-title")):doc.getElementById("calendar-desk-title"))?.focus();
}
