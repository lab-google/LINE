import {authState} from "../state/authState.js";
import {bookingState} from "../state/bookingState.js";
import {feedbackState} from "../state/feedbackState.js";
import {lineState} from "../state/lineState.js";
import {routeState} from "../state/routeState.js";
import {staffState} from "../state/staffState.js";


import {menuModeLabel,showActionFeedback} from "./../shared-ui.js";
import {act,rpc,val} from "./../data-loading.js";
import {render} from "./../staff-layout.js";
import {refreshServiceSlots} from "./../customer-booking.js";

export async function handleMerchantSettings(ev,b,a,id){
if(a==="save-customer-homepage"){
  const shop=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role;
  const names=["homepage-title","homepage-subtitle","homepage-label","homepage-show-intro","homepage-show-label"];
  const inputs=names.map(name=>routeState.$(name));
  const current=()=>shop&&actor&&routeState.view==="staff"&&routeState.slug===shop&&
    authState.session?.user?.id===actor&&staffState.staff?.tenant?.slug===shop&&
    staffState.staff?.role===role&&["OWNER","MANAGER","PLATFORM"].includes(role)&&
    b?.isConnected&&inputs.every((input,i)=>input?.isConnected&&routeState.$(names[i])===input);
  const stale="門市或首頁設定畫面已變更，請回原門市確認。";
  const uncertain="無法確認首頁設定是否已儲存，請先重新查閱，不要直接重送。";
  if(!current()){showActionFeedback(stale,"error");return true;}
  await act(async()=>{
    if(!current())throw Error(stale);
    const title=val("homepage-title"),subtitle=val("homepage-subtitle"),label=val("homepage-label");
    if(title.length>60||subtitle.length>180||label.length>32)throw Error("顧客首頁文字超過允許長度");
    if(/[\u0000-\u001f\u007f]/.test(title+subtitle+label))throw Error("首頁文字不可包含換行或控制字元");
    let receipt;
    try{receipt=await rpc("so_set_customer_homepage",{
      p_slug:shop,p_title:title,p_subtitle:subtitle,p_label:label,
      p_show_label:inputs[4].checked,p_show_intro:inputs[3].checked
    });}catch{throw Error(uncertain);}
    if(!current())throw Error(stale);
    if(receipt?.saved!==true)throw Error(uncertain);
    return "顧客首頁文字與顯示設定已儲存";
  });
  return true;
}
 if(a==="toggle-oa-visibility"){
  const target=b.dataset.target||"";
  if(!["own-oa-token","own-oa-secret"].includes(target))return true;
  const input=routeState.$(target);
  if(!input||input.tagName!=="INPUT")return true;
  const visible=input.type==="password";
  input.type=visible?"text":"password";
  b.setAttribute("aria-pressed",String(visible));
  b.setAttribute("aria-label",(visible?"隱藏 ":"顯示 ")+(input.labels?.[0]?.textContent||"憑證"));
  const open=b.querySelector(".oa-eye-open"),closed=b.querySelector(".oa-eye-closed");
  if(open)open.hidden=visible;
  if(closed)closed.hidden=!visible;
  return true;
 }
 if(a==="replace-own-oa"){
  lineState.oaReplacing=true;
  render();
  return true;
 }
 if(a==="cancel-replace-own-oa"){
  lineState.oaReplacing=false;
  render();
  return true;
 }
 if(a==="disconnect-own-oa"){
  const shop=routeState.slug,actor=authState.session?.user?.id;
  if(!shop||!actor||routeState.view!=="staff"){showActionFeedback("請先登入企業管理者帳號","error");return true;}
  if(!window.confirm("確定要解除此門市的 LINE OA 綁定嗎？解除後將停止以本店官方帳號發送 LINE 通知。"))return true;
  await act(async()=>{
   if(routeState.slug!==shop||authState.session?.user?.id!==actor)throw Error("門市或帳號已變更，請重新確認。");
   const res=await fetch(lineState.LINE_BRIDGE_URL,{
    method:"POST",
    headers:{"content-type":"application/json","authorization":"Bearer "+authState.session.access_token},
    body:JSON.stringify({action:"disconnect-merchant-oa",slug:shop})
   });
   const data=await res.json().catch(()=>({}));
   if(!res.ok||!data.ok){
    const message={MANAGER_REQUIRED:"只有店家管理者能解除 LINE 官方帳號綁定。",TENANT_NOT_FOUND:"找不到對應門市。"}[data.error];
    throw Error(message||"解除 LINE OA 綁定失敗（"+(data.error||"HTTP "+res.status)+"），請稍後再試。");
   }
   if(routeState.slug!==shop||authState.session?.user?.id!==actor)return "原門市已解除綁定";
   lineState.oaReplacing=false;lineState.lineConfig=null;lineState.lineConfigSlug="";
   return "已解除此門市的 LINE OA 綁定。";
  });return true;
 }
 if(a==="connect-own-oa"){
  await act(async()=>{
   if(lineState.lineConfig?.merchantOaConnected&&!lineState.oaReplacing)throw Error("此店家已綁定 LINE OA，如需修改請先點「更換憑證」。");
   const channelSecret=val("own-oa-secret");
   const botToken=val("own-oa-token");
   const liffId=val("own-oa-liff");
   if(!/^[0-9a-fA-F]{32}$/.test(channelSecret))throw Error("Channel secret 格式不正確：必須為 32 位十六進位字元。");
   if(botToken.length<32)throw Error("Channel access token (long-lived) 尚未填寫或格式不完整。");
   if(!/^[0-9]{8,}-[A-Za-z0-9]+$/.test(liffId))throw Error("LIFF ID 格式不正確（範例：2001234567-AbCdEfGh），請填寫與 Messaging API 同一 Provider 的 LIFF ID。");
   const payload={action:"connect-merchant-oa",slug:routeState.slug,botToken,channelSecret,liffId};
   if(!authState.session?.access_token)throw Error("請先登入企業管理者帳號");
   const res=await fetch(lineState.LINE_BRIDGE_URL,{
    method:"POST",
    headers:{"content-type":"application/json","authorization":"Bearer "+authState.session.access_token},
    body:JSON.stringify(payload)
   });
   const data=await res.json().catch(()=>({}));
   if(!res.ok||!data.ok){
     const message={
       LINE_LIFF_ID_INVALID:"LIFF ID 格式不正確（範例：2001234567-AbCdEfGh），請確認已建立與 Messaging API 同一 Provider 的 LIFF App。",
       LINE_CHANNEL_FIELDS_INVALID:"欄位格式不正確，請依 LINE Developers 的 Messaging API 設定重新確認。",
       LINE_BOT_TOKEN_INVALID:"Channel access token 無效、過期或已撤銷，請在 LINE Developers → Messaging API 重新取得。",
       LINE_BOT_PROFILE_INVALID:"LINE 官方帳號資料驗證失敗，請確認此頻道已啟用 Messaging API。",
       MERCHANT_OA_STORAGE_UNAVAILABLE:"目前無法安全儲存 LINE OA 設定，請聯絡平台管理員檢查後端部署。",
       MANAGER_REQUIRED:"只有店家管理者能綁定 LINE 官方帳號。"
     }[data.error];
     throw Error(message||"LINE OA 綁定失敗（"+(data.error||"HTTP "+res.status)+"），請確認 LINE 設定與管理權限。");
   }
   lineState.oaReplacing=false;lineState.lineConfig=null;lineState.lineConfigSlug="";
   return "Messaging API 與店家 LIFF 已驗證連接。請以手機確認顧客登入與店家 LINE OA 通知是否正常送達。";
  });return true;
 }
 if(a==="save-directory"){
   const slug=routeState.slug,actor=authState.session?.user?.id;
   const field=routeState.$("directory-enabled"),enabled=field?.checked;
   const current=()=>routeState.view==="staff"&&routeState.slug===slug&&authState.session?.user?.id===actor;
   if(!slug||!actor||!current()||typeof enabled!=="boolean"){
     showActionFeedback("目前無法讀取門市公開設定，請重新開啟設定頁。","error");return true;
   }
   await act(async()=>{
     if(!current()||routeState.$("directory-enabled")!==field||field.checked!==enabled)
       throw Error("公開設定畫面已變更，未送出。");
     const uncertain=()=>Error("無法確認原門市公開設定，請先重新讀取，不要直接重送。");
     let receipt;
     try{receipt=await rpc("so_set_directory_listing",{p_slug:slug,p_enabled:enabled,p_oa_mode:"PLATFORM"});}
     catch{throw uncertain();}
     if(!current()||receipt?.slug!==slug||receipt.enabled!==enabled||receipt.oa_mode!=="PLATFORM")
       throw uncertain();
     return enabled?"門市已開放在候位怪獸平台搜尋":"門市已取消公開搜尋（原有專屬連結仍可使用）";
   });return true;
 }
 if(a==="menu-edit"){
   bookingState.menuEditDraft=null;
   bookingState.editingMenuItemId=id;
   render();
   const editor=document.getElementById("menu-edit-panel");
   if(editor){editor.scrollIntoView({behavior:"smooth",block:"start"});editor.focus({preventScroll:true});}
   return true;
 }
 if(a==="menu-edit-clear"){
   bookingState.menuEditDraft=null;bookingState.editingMenuItemId="";render();return true;
 }
 if(a==="refresh-service-slots"){void refreshServiceSlots();return true;}
 if(a==="menu-save"){
   const actor=authState.session?.user?.id,merchant=routeState.slug,itemId=bookingState.editingMenuItemId||null;
   const eligible=()=>actor&&merchant&&actor===authState.session?.user?.id&&merchant===routeState.slug&&
     routeState.view==="staff"&&["OWNER","MANAGER","PLATFORM"].includes(staffState.staff?.role)&&
     itemId===(bookingState.editingMenuItemId||null)&&
     (!itemId||(staffState.staff?.menu_items||[]).some(item=>item.id===itemId));
   const prior=bookingState.menuEditDraft;
   if(!eligible()||feedbackState.busy||
      (prior?.uncertain&&prior.actor===actor&&prior.merchant===merchant&&prior.itemId===itemId))return true;
   const read=id=>routeState.$(id)?.value??"";
   const draft={actor,merchant,itemId,kind:read("menu-kind"),customKind:read("menu-custom-kind"),
     name:read("menu-name"),description:read("menu-description"),price:read("menu-price"),
     order:read("menu-order"),active:!!routeState.$("menu-active")?.checked};
   const price=draft.price===""?null:Number(draft.price),sortOrder=Number(draft.order||0);
   const kind=(draft.kind==="__CUSTOM__"?draft.customKind:draft.kind).trim(),name=draft.name.trim(),description=draft.description.trim();
   const issue=!kind||[...kind].length>30||kind==="__CUSTOM__"||/[<>\u0000-\u001f\u007f]/.test(kind)?"請輸入 1～30 字的有效類型名稱":
     !name||[...name].length>100?"名稱需為 1 至 100 個字":
     [...description].length>500?"說明請勿超過 500 字":
     price!==null&&(!Number.isFinite(price)||price<0||price>99999999)?"請輸入有效的價格（0～99,999,999）":
     !Number.isInteger(sortOrder)||Math.abs(sortOrder)>9999?"排序需為 -9999～9999 的整數":"";
   if(issue){showActionFeedback(issue,"error");return true;}
   bookingState.menuEditDraft=draft;
   const sameDraft=()=>eligible()&&bookingState.menuEditDraft===draft;
   const stale=()=>Error("畫面或帳號已切換，請回原門市重新查對菜單。");
   const uncertain=()=>{
     if(!sameDraft())return stale();
     draft.uncertain=true;
     return Error("無法確認是否已儲存。請先重新整理並查看菜單，避免新增重複項目。");
   };
   await act(async()=>{
     if(!sameDraft())throw stale();
     let result;
     try{
       result=await rpc("so_menu_save",{p_slug:merchant,p_kind:kind,p_name:name,
         p_description:description,p_price:price,p_sort_order:sortOrder,p_active:draft.active,p_item_id:itemId});
     }catch{throw uncertain();}
     if(!sameDraft())throw stale();
     if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(result?.id||"")||
        (itemId&&result.id!==itemId)||result.name!==name||result.active!==draft.active)throw uncertain();
     bookingState.menuEditDraft=null;bookingState.editingMenuItemId="";
     return "「"+name+"」已儲存";
   });return true;
 }
 if(a==="pickup-menu-enabled"||a==="pickup-menu-sold-out"){
   const actor=authState.session?.user?.id,merchant=routeState.slug,role=staffState.staff?.role;
   const getItem=()=>(staffState.staff?.menu_items||[]).find(x=>x.id===id);
   const item=getItem();
   const sameScope=()=>Boolean(actor&&merchant&&actor===authState.session?.user?.id&&merchant===routeState.slug&&
      routeState.view==="staff"&&staffState.staff?.tenant?.slug===merchant&&role===staffState.staff?.role&&
      ["OWNER","MANAGER","PLATFORM"].includes(role));
   if(!sameScope()||!item||item.kind==="SERVICE"||typeof item.pickup_enabled!=="boolean"||typeof item.pickup_sold_out!=="boolean"){
     showActionFeedback("無法確認本店商品狀態，請重新讀取菜單。","error");return true;
   }
   const {pickup_enabled:wasEnabled,pickup_sold_out:wasSoldOut,kind,name}=item;
   const enabled=a==="pickup-menu-enabled"?!wasEnabled:wasEnabled;
   const soldOut=a==="pickup-menu-sold-out"?!wasSoldOut:wasSoldOut;
   await act(async()=>{
     const current=getItem();
     if(!sameScope()||!current||current.kind!==kind||current.pickup_enabled!==wasEnabled||current.pickup_sold_out!==wasSoldOut)
       throw Error("商品或門市狀態已變更，請重新讀取菜單。");
     const result=await rpc("so_pickup_menu_control",{p_slug:merchant,p_item_id:id,p_enabled:enabled,p_sold_out:soldOut});
     if(!sameScope()||result?.id!==id||result.pickup_enabled!==enabled||result.pickup_sold_out!==soldOut)
       throw Error("無法確認訂餐供應狀態，請重新讀取菜單後再確認。");
     return "「"+name+"」的訂餐供應狀態已更新";
   });return true;
 }
 if(a==="menu-toggle"){
   const merchant=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role,tab=staffState.staffTab;
   const item=()=>(staffState.staff?.menu_items||[]).find(x=>x.id===id);
   const original=item();
   const current=()=>merchant&&actor&&b?.isConnected&&routeState.view==="staff"&&routeState.slug===merchant&&
     authState.session?.user?.id===actor&&staffState.staff?.tenant?.slug===merchant&&staffState.staff?.role===role&&
     staffState.staffTab===tab&&["OWNER","MANAGER","PLATFORM"].includes(role);
   if(!current()||!original||typeof original.active!=="boolean"){
     showActionFeedback("無法確認本門市菜單項目，請重新讀取。","error");return true;
   }
   const snapshot={...original},active=!snapshot.active;
   await act(async()=>{
     const live=item();
     if(!current()||!live||!["name","kind","description","price","sort_order","active"].every(k=>live[k]===snapshot[k]))
       throw Error("菜單項目或門市已變更，未送出修改。");
     const uncertain=()=>Error("無法確認原門市的上下架結果，請重新讀取菜單核對，不要直接重送。");
     let result;
     try{result=await rpc("so_menu_save",{p_slug:merchant,p_kind:snapshot.kind,p_name:snapshot.name,
       p_description:snapshot.description||"",p_price:snapshot.price,
       p_sort_order:snapshot.sort_order,p_active:active,p_item_id:id});}
     catch{throw uncertain();}
     if(!current()||result?.id!==id||result.name!==snapshot.name||result.active!==active)throw uncertain();
     return "「"+snapshot.name+"」已"+(active?"上架":"下架");
   });return true;
 }
 if(a==="save-number-prefix"){
   const kind=b.dataset.kind;
   if(!["booking","queue"].includes(kind))return true;
   const merchant=routeState.slug,actor=authState.session?.user?.id;
   const current=()=>merchant&&actor&&routeState.view==="staff"&&routeState.slug===merchant&&
     authState.session?.user?.id===actor&&staffState.staff?.tenant?.slug===merchant&&
     ["OWNER","MANAGER","PLATFORM"].includes(staffState.staff?.role)&&b.isConnected;
   if(!current())return true;
   const input=document.getElementById("prefix-"+kind);
   if(typeof input?.value!=="string"){showActionFeedback("請重新讀取前綴設定","error");return true;}
   const prefix=input.value;
   if(Array.from(prefix).length>3||/\p{Cc}/u.test(prefix)){
     showActionFeedback("前綴最多 3 個字元，不能包含控制字元","error");return true;
   }
   const changed="門市或登入已切換；請回原門市確認前綴。";
   await act(async()=>{
     if(!current())throw Error(changed);
     const result=await rpc(kind==="booking"?"so_set_booking_prefix":"so_set_queue_prefix",{p_slug:merchant,p_prefix:prefix});
     if(!current())throw Error(changed);
     if(result?.prefix!==prefix)throw Error("無法確認前綴是否已儲存，請先重新查詢，不要直接重送。");
     return (kind==="booking"?"預約":"叫號")+"前綴已設為："+(prefix||"（無前綴）")+"，不影響既有編號";
   });return true;
  }
  if(a==="reset-serial"){
   const kind=b.dataset.kind;
   if(!["booking","queue"].includes(kind))return true;
   const label=kind==="booking"?"預約":"叫號";
   const merchant=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role;
   const current=()=>merchant&&actor&&routeState.slug===merchant&&routeState.view==="staff"&&
     authState.session?.user?.id===actor&&staffState.staff?.tenant?.slug===merchant&&
     staffState.staff?.role===role&&["OWNER","MANAGER","PLATFORM"].includes(role)&&b.isConnected;
   if(!current()||feedbackState.busy||b.disabled)return true;
   // Bind the read/confirmation to the exact store and account that opened it.
   b.disabled=true;
   let preview;
   try{
     preview=await rpc("so_number_reset_preview",{p_slug:merchant,p_kind:kind});
   }catch(error){
     if(current())showActionFeedback("無法確認未結案筆數，為避免錯誤重置，請稍後重試："+(error?.message||"未知錯誤"),"error");
     return true;
   }finally{
     if(b.isConnected)b.disabled=false;
   }
   if(!current()||feedbackState.busy)return true;
   const count=preview?.still_open,round=preview?.next_round,prefix=preview?.prefix;
   if(preview?.kind!==kind||!Number.isSafeInteger(count)||count<0||
      !Number.isSafeInteger(round)||round<1||typeof prefix!=="string"){
     showActionFeedback("無法確認未結案筆數或下個編號批次，已取消重置。","error");return true;
   }
   const warning=count>0
     ?"目前還有 "+count+" 筆未結案"+label+"。重置後新舊批次可能出現相同顯示號碼，請以批次及紀錄識別，避免錯誤操作。"
     :"目前沒有未結案"+label+"。";
   if(!confirm("確定重置門市「"+merchant+"」的"+label+"編號嗎？\n\n"+warning+"\n\n下一筆新"+(kind==="booking"?"預約":"取號")+"預計從 "+prefix+"1 開始（批次 "+round+"）；歷史資料與原編號都會保留。")||!current()||feedbackState.busy)return true;
   await act(async()=>{
     if(!current())throw Error("門市或登入已切換，未送出編號重置。");
     const uncertain=()=>Error("無法確認原門市的編號是否依確認內容重置，請先回原門市重新讀取，不要直接重送。");
     let result;
     try{result=await rpc(kind==="booking"?"so_reset_booking_number":"so_reset_queue_number",{p_slug:merchant});}
     catch{throw uncertain();}
     const currentOpen=result?.still_open;
     if(!current()||result?.next_number!==1||result?.round!==round||result?.prefix!==prefix||
        !Number.isSafeInteger(currentOpen)||currentOpen<0)throw uncertain();
     const changedCount=Number.isSafeInteger(currentOpen)&&currentOpen!==count
       ?"（重置時尚有 "+currentOpen+" 筆未結案；資料可能在確認期間變動）":"";
     return label+"編號已重置，新資料將從 "+(result.prefix||"")+"1 開始；既有資料未更動。"+changedCount;
   });return true;
  }
  if(a==="resource-save"){
   const shop=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role;
   const name=val("resource-name"),kind=val("resource-kind");
   const current=()=>shop&&actor&&b?.isConnected&&routeState.view==="staff"&&routeState.slug===shop&&
     authState.session?.user?.id===actor&&staffState.staff?.tenant?.slug===shop&&staffState.staff?.role===role&&
     ["OWNER","MANAGER","PLATFORM"].includes(role)&&staffState.staffTab==="settings"&&staffState.settingsSection==="catalog";
   await act(async()=>{
     if(!current())throw Error("門市或登入已變更，未新增預約資源。");
     if(!name||[...name].length>80||!["STAFF","ROOM","EQUIPMENT"].includes(kind))throw Error("請輸入 1 至 80 字的資源名稱並選擇類型。");
     const uncertain=()=>Error("無法確認是否已新增原門市資源，請重新讀取核對，不要直接重送。");
     let receipt;
     try{receipt=await rpc("so_resource_upsert",{p_slug:shop,p_name:name,p_kind:kind,p_active:true,p_resource_id:null});}
     catch{throw uncertain();}
     if(!current()||typeof receipt?.id!=="string"||!/^([0-9a-f]{8}-)([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(receipt?.id??"")||
        receipt.name!==name||receipt.kind!==kind||receipt.active!==true)throw uncertain();
     return "已新增本店資源："+name;
   });return true;
 }
 if(a==="resource-toggle"){
   const shop=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role;
   const resource=()=>staffState.staff?.resourceContext?.resources?.find(x=>x.id===id);
   const item=resource(),name=item?.name,kind=item?.kind,active=item?.active;
   const current=()=>{
     const row=resource();
     return shop&&actor&&b?.isConnected&&routeState.view==="staff"&&routeState.slug===shop&&
       authState.session?.user?.id===actor&&staffState.staff?.tenant?.slug===shop&&staffState.staff?.role===role&&
       ["OWNER","MANAGER","PLATFORM"].includes(role)&&staffState.staffTab==="settings"&&staffState.settingsSection==="catalog"&&
       row?.name===name&&row?.kind===kind&&row?.active===active&&b.dataset.resourceActive===String(active);
   };
   if(typeof active!=="boolean"||typeof name!=="string"||!name.trim()||
      !["STAFF","ROOM","EQUIPMENT"].includes(kind)||!current()){
     showActionFeedback("無法確認本門市的資源狀態，請重新讀取設定。","error");return true;
   }
   const change=active?"停用":"重新啟用",next=!active;
   if(!confirm("確定"+change+"門市「"+shop+"」的預約資源「"+name+"」？既有預約不會更改。"))return true;
   await act(async()=>{
     if(!current())throw Error("門市、登入或資源已變更，未送出修改。");
     const uncertain=()=>Error("無法確認原門市資源是否已更新，請重新讀取核對，不要直接重送。");
     let receipt;
     try{receipt=await rpc("so_resource_upsert",{p_slug:shop,p_name:name,p_kind:kind,p_active:next,p_resource_id:id});}
     catch{throw uncertain();}
     if(!current()||receipt?.id!==id||receipt.name!==name||receipt.kind!==kind||receipt.active!==next)
       throw uncertain();
     return "資源「"+name+"」已"+change;
   });return true;
 }
 if(a==="service-rule-save"){
   const merchant=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role,tab=staffState.staffTab;
   const ids=["rule-service","rule-duration","rule-buffer","rule-resource","rule-show-duration"];
   const fields=ids.map(id=>routeState.$(id)),[service,durationField,bufferField,resourceField,visibility]=fields;
   const current=()=>merchant&&actor&&b?.isConnected&&routeState.view==="staff"&&routeState.slug===merchant&&
     authState.session?.user?.id===actor&&staffState.staff?.tenant?.slug===merchant&&staffState.staff?.role===role&&
     staffState.staffTab===tab&&["OWNER","MANAGER","PLATFORM"].includes(role)&&fields.every((field,i)=>field&&routeState.$(ids[i])===field);
   if(!current()){showActionFeedback("請重新讀取本門市的服務規則。","error");return true;}
   const item=service.value,duration=Number(durationField.value),buffer=Number(bufferField.value);
   const showDuration=visibility.checked,option=resourceField.selectedOptions?.[0],resource=option?.value;
   const resourceValid=()=>option&&!option.disabled&&(!resource||
     (staffState.staff?.resourceContext?.resources||[]).some(x=>x.id===resource&&x.active));
   if(!resourceValid()){
     showActionFeedback("目前資源已停用或無法確認；請選擇有效資源，或明確改成不指定。","error");return true;
   }
   if(!item||!/^\d+$/.test(durationField.value)||!/^\d+$/.test(bufferField.value)||duration<5||duration>480||buffer<0||buffer>120){
     showActionFeedback("服務時間應為 5～480 分鐘，緩衝 0～120 分鐘；無緩衝請明確填 0。","error");return true;
   }
   const draft=fields.map(field=>field.value);
   const matches=row=>row?.item_id===item&&row.duration_minutes===duration&&row.buffer_minutes===buffer&&row.resource_id===(resource||null);
   await act(async()=>{
     if(!current()||fields.some((field,i)=>field.value!==draft[i])||visibility.checked!==showDuration||!resourceValid())
       throw Error("門市或服務規則已變更，未送出修改。");
     const previous=fields.map(field=>field.disabled);
     fields.forEach(field=>{field.disabled=true;});
     try{
       const uncertain=()=>Error("無法確認原門市的服務規則，請先重新讀取核對，不要直接重送。");
       let receipt;
       try{receipt=await rpc("so_service_rule_save",{p_slug:merchant,p_item_id:item,p_duration:duration,p_buffer:buffer,
         p_resource_id:resource||null,p_show_duration:showDuration});}catch{throw uncertain();}
       if(!current()||!matches(receipt))throw uncertain();
       let saved;
       try{saved=await rpc("so_staff_resource_context",{p_slug:merchant});}catch{throw uncertain();}
       const exact=Array.isArray(saved?.service_rules)?saved.service_rules.filter(row=>row?.item_id===item):[];
       if(!current()||exact.length!==1||!matches(exact[0])||exact[0].show_duration_to_customer!==showDuration)
         throw uncertain();
       return "服務時長、緩衝與指定資源已儲存；既有預約保留原本的時間快照";
     }finally{fields.forEach((field,i)=>{field.disabled=previous[i];});}
   });return true;
 }
 if(a==="save-menu-modes"){
   const merchant=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role,tab=staffState.staffTab;
   const bookingField=routeState.$("menu-book-mode"),queueField=routeState.$("menu-queue-mode");
   const booking=bookingField?.value,queue=queueField?.value,valid=["REQUIRED","OPTIONAL","DISABLED"];
   const current=()=>merchant&&actor&&b?.isConnected&&routeState.view==="staff"&&routeState.slug===merchant&&
     authState.session?.user?.id===actor&&staffState.staff?.tenant?.slug===merchant&&staffState.staff?.role===role&&
     staffState.staffTab===tab&&["OWNER","MANAGER","PLATFORM"].includes(role)&&
     routeState.$("menu-book-mode")===bookingField&&routeState.$("menu-queue-mode")===queueField;
   if(!current()||!valid.includes(booking)||!valid.includes(queue)){
     showActionFeedback("請重新讀取本門市的預約與取號選擇規則，再確認兩項設定。","error");return true;
   }
   await act(async()=>{
     if(!current()||bookingField.value!==booking||queueField.value!==queue)
       throw Error("門市或選擇規則已變更，未送出修改。");
     const fields=[bookingField,queueField].map(field=>[field,field.disabled]);
     fields.forEach(([field])=>{field.disabled=true;});
     try{
       const receipt=await rpc("so_menu_set_modes",{p_slug:merchant,p_booking_mode:booking,p_queue_mode:queue});
       if(!current()||receipt?.booking!==booking||receipt.queue!==queue)
         throw Error("無法確認原門市的選擇規則，請先重新讀取核對，不要直接重送。");
       return "菜單及服務規則已儲存：預約「"+menuModeLabel(booking)+"」，現場取號「"+menuModeLabel(queue)+"」";
     }finally{fields.forEach(([field,disabled])=>{field.disabled=disabled;});}
   });return true;
 }
return false;
}
