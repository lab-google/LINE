// One scoped source of pickup menu data for initial load, refresh, date and method.
import {authState} from "./state/authState.js";
import {lineState} from "./state/lineState.js";
import {routeState} from "./state/routeState.js";
import {btn,esc,field,taipei} from "./shared-ui.js";
import {pickupCatalogDate} from "./pickup-upgrades.js";

let pending=null,last=null,failed="";
function catalogScope(state){
 const slug=routeState.slug,actor=authState.session?.user?.id;
 if(routeState.view!=="customer"||lineState.lineLinkStatus!=="linked"||!slug||!actor)return null;
 const method=state.method,day=pickupCatalogDate(method,state.day,taipei());
 if(!day)return null;
 const owner=JSON.stringify([slug,actor]);
 return {slug,method,day,owner,key:JSON.stringify([owner,method,day])};
}

export function invalidatePickupCatalog(){
 pending=null;last=null;failed="";
}

export function visiblePickupCatalog(state){
 const scope=catalogScope(state);
 if(!scope)return {data:null,settings:null,orders:[],failed:false};
 const previous=last?.owner===scope.owner?last:null;
 return {data:previous?.key===scope.key&&failed!==scope.key?previous.data:null,
   settings:previous?.data?.settings||null,orders:previous?.data?.orders||[],failed:failed===scope.key};
}

const methodFor=(method,data)=>data.settings.schedule_mode==="DISABLED"?"immediate":
 data.settings.schedule_mode==="REQUIRED"?"scheduled":method;

// The published pickup RPC returns a complete dated snapshot even when pickup is closed.
function pickupCatalogMatchesDay(data,day){
 if(data?.day!==day||typeof data.settings?.enabled!=="boolean"||
   !["DISABLED","REQUIRED","OPTIONAL"].includes(data.settings.schedule_mode))return false;
 if(!Array.isArray(data.slots)||!Array.isArray(data.items)||!Array.isArray(data.orders))return false;
 const clock=/^([01]\d|2[0-3]):[0-5]\d$/;
 const present=value=>typeof value==="string"&&value.trim().length>0;
 const unique=(rows,key)=>new Set(rows.map(row=>row[key])).size===rows.length;
 return data.slots.every(row=>row&&present(row.time)&&clock.test(row.time)&&
    Number.isSafeInteger(row.left)&&row.left>=0)&&unique(data.slots,"time")&&
   data.items.every(row=>row&&present(row.id)&&present(row.name)&&
    typeof row.price==="number"&&Number.isFinite(row.price)&&row.price>=0)&&unique(data.items,"id")&&
   data.orders.every(row=>row&&present(row.id)&&present(row.status))&&unique(data.orders,"id");
}

export function readPickupCatalog(state,read,{reuse=false}={}){
 const scope=catalogScope(state);
 if(!scope)return Promise.resolve(false);
 if(pending?.key===scope.key)return pending.promise;
 if(reuse&&last?.key===scope.key&&failed!==scope.key){
  pending=null;failed="";
  return Promise.resolve(true);
 }
 const request=pending={key:scope.key,promise:null};
 const current=()=>pending===request&&catalogScope(state)?.key===scope.key;
 const fetchDay=async day=>{
  const data=await read("so_pickup_public",{p_slug:scope.slug,p_date:day});
  if(!pickupCatalogMatchesDay(data,day))throw Error("未取得所選日期的完整取餐菜單");
  return data;
 };
 failed="";
 request.promise=(async()=>{
  try{
   let data=await fetchDay(scope.day);
   if(!current())return false;
   // When the merchant enforces another mode, only commit the catalog for its actual inventory date.
   let method=methodFor(scope.method,data),day=pickupCatalogDate(method,state.day,taipei());
   if(day!==scope.day){
    data=await fetchDay(day);
    if(!current())return false;
    method=methodFor(method,data);
    if(pickupCatalogDate(method,state.day,taipei())!==day)throw Error("取餐方式已更新，請重新讀取");
   }
   state.method=method;state.customer=data;
   // Keep the selected time for exact lost-receipt recovery; a full slot cannot create a new order.
   const latest=catalogScope(state);
   last={key:latest.key,owner:latest.owner,data};
   return true;
  }catch{
   if(!current())return false;
   failed=scope.key;
   return true;
  }finally{if(pending===request)pending=null;}
 })();
 return request.promise;
}

export function renderPickupTiming(state,settings,data){
 const immediate=state.method==="immediate",openNow=settings?.open_now!==false;
 const available=(data?.slots||[]).filter(x=>x.left>0);
 return (settings?.schedule_mode==="OPTIONAL"?'<div class="staff-actionbar">'+
   btn("立即取餐","pickup-method",immediate?"primary":"outline",'data-value="immediate" '+(openNow?"":'disabled'))+
   btn("預約指定時間","pickup-method",!immediate?"primary":"outline",'data-value="scheduled"')+'</div>':"")+
  (immediate&&!openNow?'<p class="alert">目前不在營業時間內，無法立即取餐；可切換預約取餐日期查看開放時段。</p>':"")+
  (immediate?(data?'<p class="notice">預估製作時間約 '+esc(settings.prep_minutes)+' 分鐘，實際以店家接單進度為準。</p>':""):
   '<div class="grid"><div>'+field("取餐日期","pickup-day",state.day||taipei(),"date",'min="'+taipei()+'"')+
   '</div><div><label for="pickup-slot">取餐時間</label><select class="field" id="pickup-slot"'+(data?"":" disabled")+'><option value="">請選擇取餐時間</option>'+
   (data&&state.slot&&!available.some(x=>x.time===state.slot)?
    '<option value="'+esc(state.slot)+'" selected disabled>'+esc(state.slot)+'（目前無法接新單）</option>':"")+
   available.map(x=>'<option value="'+esc(x.time)+'" '+(state.slot===x.time?"selected":"")+'>'+esc(x.time)+'（可接 '+esc(x.left)+(settings?.capacity_basis==='ITEMS'?' 份':' 單')+'）</option>').join("")+
   '</select></div></div>'+
   (data&&!available.length?'<p class="alert">本日沒有可預約時段，請更換日期或稍後再試。</p>':""));
}
