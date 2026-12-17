import {authState} from "../state/authState.js";
import {routeState} from "../state/routeState.js";
import {staffState} from "../state/staffState.js";
import {rpc} from "../data-loading.js";
import {render} from "../staff-layout.js";

const orderHistoryFilters=new Set(["all","active","closed"]);
const initial=Object.freeze({filter:"closed",page:1,status:"idle",data:null});
let activeRequest=null;

function historyScope(){
 const actor=authState.session?.user,tenant=staffState.staff?.tenant;
 if(routeState.view!=="staff"||staffState.staffTab!=="orders"||!routeState.slug||!actor?.id||actor.is_anonymous||!tenant)return "";
 return JSON.stringify([routeState.slug,tenant.slug||"",actor.id,staffState.staff.role]);
}

export function pickupOrderHistory(){
 const scope=historyScope();
 return scope&&activeRequest?.scope===scope?activeRequest:initial;
}

export async function loadPickupOrderHistory({filter,page,initialRender=true}={}){
 const scope=historyScope();
 if(!scope)return;
 const selection=pickupOrderHistory();
 const requestedFilter=filter??selection.filter,requestedPage=page??selection.page;
 if(!orderHistoryFilters.has(requestedFilter)||!Number.isInteger(requestedPage)||requestedPage<1)return;
 const request={scope,filter:requestedFilter,page:requestedPage,status:"loading",data:null};
 activeRequest=request;
 if(initialRender)render();
 try{
  async function read(target){
   const result=await rpc("so_pickup_history",{p_slug:routeState.slug,p_page:target,p_filter:requestedFilter});
   if(activeRequest!==request||historyScope()!==scope)return null;
   if(!Array.isArray(result?.orders)||!Number.isInteger(result.total)||result.total<0||
     result.page!==target||!Number.isInteger(result.page_size)||result.page_size<1)throw Error("讀取到不完整的歷史訂單");
   const offset=(target-1)*result.page_size;
   const expectedRows=Math.min(result.page_size,Math.max(0,result.total-offset));
   if(result.orders.length!==expectedRows)throw Error("歷史訂單筆數與頁碼不符");
   return result;
  }
  const lastPage=result=>Math.max(1,Math.ceil(result.total/result.page_size));
  let result=await read(requestedPage);
  if(!result)return;
  const last=lastPage(result);
  if(requestedPage>last){
   request.page=last;
   result=await read(last);
   if(!result)return;
   if(last>lastPage(result)){request.page=lastPage(result);throw Error("歷史訂單頁數已變更，請重新查詢");}
  }
  request.data=result;
  request.status="ready";
 }catch(error){
  if(activeRequest!==request||historyScope()!==scope)return;
  request.status="error";
 }finally{
  if(activeRequest===request&&historyScope()===scope)render();
 }
}
