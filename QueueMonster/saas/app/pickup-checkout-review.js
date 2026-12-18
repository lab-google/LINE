// Personal checkout summary and its next/submit controls share one renderer.
// Updating this small region must not replace the editor or interrupt typing.
import {btn,esc} from "./shared-ui.js";
import {normalizeTaiwanPhone,pickupPhoneInputValue} from "./tw-phone.js";
import {pickupCartAmount,pickupCartCount,pickupCartKey,pickupChosen,pickupEntries} from "./pickup-upgrades.js";
import {currentPickupCoupon,pickupCouponCode} from "./pickup-coupons.js";

const money=n=>"NT$ "+Number(n||0).toLocaleString("zh-TW",{maximumFractionDigits:2});
const checkoutFields={
 "pickup-note":{key:"note"},
 "pickup-customer-phone":{key:"phone",type:"mobile"},
 "pickup-customer-local":{key:"phoneLocal",type:"landline"}
};

export function pickupContactPhone(state){
 return state.phoneType==="landline"?state.phoneArea+state.phoneLocal:state.phone;
}

function selectedSlotRemaining(state){
 const slots=state.customer?.slots;
 if(!Array.isArray(slots))return null;
 const matches=slots.filter(slot=>slot?.time===state.slot);
 if(matches.length!==1)return null;
 const raw=matches[0].left;
 if(typeof raw!=="number"&&(typeof raw!=="string"||!/^\d+$/.test(raw)))return null;
 const count=Number(raw);
 return Number.isSafeInteger(count)&&count>=0?count:null;
}

export function pickupSelectedSlotOpen(state){
 return state.method==="immediate"||selectedSlotRemaining(state)>0;
}

export function pickupCapacityProblem(state){
 if(state.method==="immediate"||!state.slot)return "";
 const remaining=selectedSlotRemaining(state);
 if(remaining===null)return "目前無法確認這個取餐時段的名額，請重查或另選時間。";
 if(remaining===0)return "這個取餐時段目前無法接新單，請另選時間。";
 const count=pickupCartCount(state.cart);
 return state.customer.settings?.capacity_basis==="ITEMS"&&count>remaining?
  "這個時段剩 "+remaining+" 份／已選 "+count+" 份；請減少份數或另選時間。":"";
}

export function individualPickupOrderDraft(state,slug){
 const immediate=state.method==="immediate";
 const items=pickupEntries(state.cart).map(x=>({id:x.id,qty:x.qty,options:x.options||[]}));
 const args={p_slug:slug,p_date:immediate?null:state.day,p_time:immediate?null:state.slot,
   p_items:items,p_note:state.note,p_immediate:immediate,p_customer_phone:normalizeTaiwanPhone(pickupContactPhone(state))};
 const couponCode=pickupCouponCode();
 if(couponCode)args.p_coupon_code=couponCode;
 // Keep exactly the existing intent format and preserve display/RPC order.
 const intent={...args,p_items:items.slice().sort((a,b)=>pickupCartKey(a.id,a.options).localeCompare(pickupCartKey(b.id,b.options)))};
 return {args,intent};
}

export function renderIndividualPickupCheckout(state){
 const data=state.customer,items=data?.items||[];
 const immediate=state.method==="immediate",problem=pickupCapacityProblem(state);
 const availability=problem?'<p class="alert" role="status">'+esc(problem)+
   ' 若已送出但未收到回覆，可用完全相同的內容重試原單。</p>':"";
 if(!state.confirming)return availability+btn("下一步：確認訂單內容","pickup-review","primary full",
   (!pickupCartCount(state.cart)||(immediate&&data?.settings?.open_now===false)||(!immediate&&!state.slot))?"disabled":"");
 const total=pickupCartAmount(state.cart,items);
 const coupon=currentPickupCoupon(total),couponNeedsReview=!!pickupCouponCode()&&!coupon;
 return '<div class="inset" role="group" aria-label="確認訂餐內容"><strong>請核對送出前的訂餐內容</strong>'+availability+
   '<p>聯絡電話：'+esc(normalizeTaiwanPhone(pickupContactPhone(state)))+'</p>'+
   '<p>預計取餐：'+(immediate?'立即取餐（以店家接單為準）':esc(state.day)+' '+esc(state.slot))+'</p>'+
   '<p>餐點：'+pickupEntries(state.cart).map(line=>{
    const item=items.find(x=>x.id===line.id);
    const specs=pickupChosen(item,line.options).map(x=>x.choice_name);
    return esc(item?.name||"餐點")+esc(specs.length?"（"+specs.join("／")+"）":"")+' × '+esc(line.qty);
   }).join('、')+'</p>'+
   '<p>餐點小計：'+money(total)+'</p>'+
   (coupon?'<p>優惠折抵（'+esc(coupon.code)+'）：−'+money(coupon.discount)+'</p>':'')+
   (couponNeedsReview?'<p class="alert">請重新套用優惠碼，確認折抵金額後再下單。</p>':
     '<p><strong>預計應付：'+money(coupon?coupon.estimated_payable:total)+'</strong></p>'+
     '<p class="small">送出時以店家菜單價格及優惠條件重新核對。</p>')+
   '<p>備註：'+esc(state.note||'無')+'</p><div class="staff-actionbar">'+
   btn("返回修改","pickup-review-back","outline")+btn("確定送出訂單","pickup-submit","primary",couponNeedsReview?"disabled":"")+'</div></div>';
}

export function updatePickupCheckoutField(state,input){
 if(typeof input?.value!=="string"||!Object.hasOwn(checkoutFields,input.id))return;
 const field=checkoutFields[input.id];
 const value=field.type?pickupPhoneInputValue(input.value,field.type):input.value;
 if(input.value!==value)input.value=value;
 if(state[field.key]===value)return;
 state[field.key]=value;
 if(!state.confirming)return;
 state.confirming=false;
 const panel=input.closest(".content")?.querySelector("[data-pickup-review-controls]");
 if(panel)panel.innerHTML='<p class="small" role="status">訂餐內容已修改，請重新確認。</p>'+renderIndividualPickupCheckout(state);
}
