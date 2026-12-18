import {authState} from "./state/authState.js";
import {lineState} from "./state/lineState.js";
import {routeState} from "./state/routeState.js";
import {rpc} from "./data-loading.js";
import {pickupAdd,pickupCartKey,pickupEntries,pickupGroupFromUrl} from "./pickup-upgrades.js";

const itemId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let scope="",sequence=0,ready=false,baseline=null,createdDraft=null;

function groupIdFromPage(){return pickupGroupFromUrl(location.href).toLowerCase();}
function keyFor(id){
 const actor=authState.session?.user?.id;
 return id&&actor&&routeState.view==="customer"&&routeState.slug&&lineState.lineLinkStatus==="linked"?
  JSON.stringify([routeState.slug,id,actor]):"";
}
function signature(cart){
 return JSON.stringify(pickupEntries(cart).map(line=>[pickupCartKey(line.id,line.options),line.qty])
  .sort((a,b)=>a[0].localeCompare(b[0])));
}
function cartFromLines(lines){
 if(!Array.isArray(lines))throw Error("未收到完整的團購餐點");
 const cart={};
 for(const line of lines){
  const qty=line?.qty,options=line?.options??[];
  const whole=value=>(typeof value==="number"||(typeof value==="string"&&/^\d+$/.test(value)))&&
   Number.isSafeInteger(Number(value))&&Number(value)>=0;
  if(typeof line?.id!=="string"||!itemId.test(line.id)||!whole(qty)||Number(qty)<1||Number(qty)>20||!Array.isArray(options)||
   options.some(x=>!whole(x?.group)||!whole(x?.choice)))throw Error("未收到完整的團購餐點");
  const id=line.id.toLowerCase(),key=pickupCartKey(id,options);
  if(Object.hasOwn(cart,key))throw Error("未收到唯一的團購餐點");
  pickupAdd(cart,id,options,Number(qty));
 }
 return cart;
}
export function rememberCreatedGroupDraft(id,cart){
 const key=keyFor(String(id).toLowerCase());
 if(key)createdDraft={key,cart};
}
export function clearPickupGroupDraft(state){
 scope="";sequence++;ready=false;baseline=null;createdDraft=null;
 state.groupId="";state.groupData=null;state.cart={};state.note="";state.configuringItemId="";state.confirming=false;
}
export async function loadPickupGroupDraft(state){
 const id=groupIdFromPage(),key=keyFor(id);
 if(!id){if(scope||state.groupId)clearPickupGroupDraft(state);return;}
 if(scope!==key||state.groupId!==id){
  const initial=key&&createdDraft?.key===key?createdDraft.cart:null;
  clearPickupGroupDraft(state);
  scope=key;state.groupId=id;
  if(initial)createdDraft={key,cart:initial};
 }
 ready=false;
 if(!key||!state.customer)return;
 const request=++sequence,slug=routeState.slug;
 const isCurrent=()=>request===sequence&&scope===key&&keyFor(groupIdFromPage())===key;
 try{
  const data=await rpc("so_pickup_group_view",{p_slug:slug,p_group:id});
  if(!isCurrent())return;
  if(String(data?.id||"").toLowerCase()!==id||!Array.isArray(data.participants))throw Error("未收到完整的團購資料");
  const mine=data.participants.filter(row=>row?.mine===true);
  if(mine.length>1)throw Error("未收到唯一的本人團購資料");
  const saved=cartFromLines(mine.length?mine[0].items:[]);
  const signatureBefore=signature(state.cart);
  if(baseline===null||signatureBefore===baseline)state.cart=!mine.length&&createdDraft?.key===key?createdDraft.cart:saved;
  createdDraft=null;
  baseline=signature(saved);
  state.groupData=data;
  ready=true;
 }catch(error){
  if(isCurrent())state.groupData=null;
 }
}
export function pickupGroupDraftReceipt(state){
 const id=groupIdFromPage(),key=keyFor(id);
 return ready&&key&&key===scope&&state.groupId===id&&state.groupData&&!state.groupData.submitted?
  {scope:key,slug:routeState.slug,id,generation:sequence,unsaved:signature(state.cart)!==baseline}:null;
}
export function confirmSavedPickupGroupDraft(receipt,items){
 if(receipt.scope===scope&&keyFor(groupIdFromPage())===scope)baseline=signature(cartFromLines(items));
}
