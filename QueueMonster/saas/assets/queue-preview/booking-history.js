import {historyDefaultFilters,historyFilterDraft,readHistoryFilterDraft,trackHistoryFilterInput} from "../../app/history-booking-filters.js";
import {trialHistoryBookingResultHtml} from "../../app/staff-history.js";
import {staffHistoryState} from "../../app/state/staffHistoryState.js";

export const trialHistoryActions=["historical-search","historical-reset","historical-prev","historical-next"];
const pageSize=25;

// Only the anonymous trial's in-memory records are available here. No staff
// identity, export, contact fields, or production history response is simulated.
export function createTrialBookingHistory(root,readBookings){
 let applied=null,page=1,error="";
 function results(){
  const word=applied.p_search.toLocaleLowerCase();
  return readBookings().filter(b=>
   (applied.p_deleted==="all"||!!b.deleted_at===(applied.p_deleted==="deleted"))&&
   (applied.p_status==="ALL"||b.status===applied.p_status)&&
   (!applied.p_date_from||b.day>=applied.p_date_from)&&
   (!applied.p_date_to||b.day<=applied.p_date_to)&&
   (!word||[b.number,b.name,...(b.selected_items||[]).map(item=>item.name)].some(text=>String(text||"").toLocaleLowerCase().includes(word))))
   .sort((a,b)=>(b.day+" "+b.time+" "+b.number).localeCompare(a.day+" "+a.time+" "+a.number));
 }
 function render(){
  const region=root.querySelector("#historical-booking-results"),panel=region?.closest("details");
  if(!panel)return;
  const summary=panel.querySelector("summary");
  if(summary)summary.textContent="試用預約歷史";
  const [intro,exportHelp]=panel.querySelectorAll(".staff-fold-body > p.small");
  if(intro)intro.textContent="僅供查閱這次試用的預約，可用姓名、編號、服務、日期及狀態區分。";
  exportHelp?.remove();
  const query=panel.querySelector('[data-act="historical-search"]');
  if(query)query.textContent="查詢試用歷史";
  const input=panel.querySelector("#historical-booking-search");
  if(input?.labels?.[0])input.labels[0].textContent="姓名、編號或服務";
  const changed=!!applied&&JSON.stringify(applied)!==JSON.stringify(historyFilterDraft());
  const hint=panel.querySelector("#historical-booking-filter-hint");
  if(hint){hint.hidden=!changed;hint.textContent="查詢條件已變更，請重新查詢。";}
  region.hidden=changed;
  if(changed)return;
  if(error){
   const note=document.createElement("p");note.className="alert";note.setAttribute("role","alert");note.textContent=error;
   region.replaceChildren(note);return;
  }
  if(!applied){
   const note=document.createElement("p");note.className="muted";note.textContent="按「查詢試用歷史」開始搜尋。";
   region.replaceChildren(note);return;
  }
  const matches=results(),total=matches.length;
  page=Math.min(page,Math.max(1,Math.ceil(total/pageSize)));
  const items=matches.slice((page-1)*pageSize,page*pageSize).map(({id,number,name,day,time,party,status,created_at,selected_items,deleted_at})=>
   ({id,number,name,day,time,party,status,created_at,selected_items,deleted_at}));
  region.innerHTML=trialHistoryBookingResultHtml({items,total,page,page_size:pageSize,has_more:page*pageSize<total});
 }
 return {render,trackInput(el){
  if(!el?.id?.startsWith("historical-booking-"))return;
  trackHistoryFilterInput(el);render();
 },action(act){
  if(act==="historical-search"||act==="historical-reset"){
   applied=act==="historical-reset"?{...historyDefaultFilters}:readHistoryFilterDraft();
   staffHistoryState.historicalBookingDraft=applied;
   error=applied.p_date_from&&applied.p_date_to&&applied.p_date_from>applied.p_date_to?"結束日期不能早於開始日期。":"";
   page=1;
  }else if(applied&&!error&&JSON.stringify(applied)===JSON.stringify(historyFilterDraft())){
   page=Math.max(1,page+(act==="historical-prev"?-1:1));
  }
 },reset(){applied=null;page=1;error="";staffHistoryState.historicalBookingDraft=null;}};
}
