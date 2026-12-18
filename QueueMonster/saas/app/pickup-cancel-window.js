const CANCEL_WINDOW_MS=15000;
const CANCEL_EXPIRED="取消期限已結束，訂單已交給店家，無法自行取消。";
let clockTimer=null;

export function pickupGraceSeconds(deadline,now=Date.now()){
 return Number.isFinite(deadline)?Math.max(0,Math.ceil((deadline-now)/1000)):0;
}
function pickupCreatedInstant(value){
 const match=typeof value==="string"&&/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
 if(!match)return NaN;
 const midnight=new Date(match[1]+"T00:00:00Z");
 return Number.isFinite(midnight.getTime())&&midnight.toISOString().slice(0,10)===match[1]?Date.parse(value):NaN;
}
export function pickupCancellation(order,now=Date.now()){
 const deadline=order?.status==="NEW"?pickupCreatedInstant(order.created_at)+CANCEL_WINDOW_MS:NaN;
 return {deadline,remaining:pickupGraceSeconds(deadline,now)};
}
export function pickupCancelButtonIsCurrent(button){
 const container=button.closest("[data-pickup-grace-until]");
 return !!container&&pickupGraceSeconds(Number(container.dataset.pickupGraceUntil))>0;
}
export function syncPickupCancellationClock(){
 if(clockTimer!==null)clearTimeout(clockTimer);
 clockTimer=null;
 const now=Date.now();
 let next=null;
 for(const group of document.querySelectorAll("[data-pickup-grace-until]")){
  const deadline=Number(group.dataset.pickupGraceUntil);
  const remaining=pickupGraceSeconds(deadline,now);
  if(!remaining){
   const hadFocus=group.contains(document.activeElement);
   const order=group.closest("[data-pickup-grace-record]");
   for(const label of order?.querySelectorAll("[data-pickup-grace-done]")||[]){
    label.textContent=label.dataset.pickupGraceDone;
    label.removeAttribute("data-pickup-grace-done");
   }
   group.closest("[data-pickup-grace-feature]")?.setAttribute("aria-label","最新訂單");
   const notice=document.createElement("p");
   notice.className="small";notice.textContent=CANCEL_EXPIRED;
   group.setAttribute("role","status");group.setAttribute("aria-live","polite");
   group.removeAttribute("data-pickup-grace-until");
   group.replaceChildren(notice);
   if(hadFocus){notice.tabIndex=-1;notice.focus({preventScroll:true});}
   continue;
  }
  const count=group.querySelector(".pickup-grace-seconds");
  if(count)count.textContent=String(remaining);
  const changeAt=deadline-(remaining-1)*1000;
  if(next===null||changeAt<next)next=changeAt;
 }
 // Only run while a cancellable order is actually on screen; never request data.
 if(next!==null)clockTimer=setTimeout(syncPickupCancellationClock,Math.max(1,next-Date.now()));
}
