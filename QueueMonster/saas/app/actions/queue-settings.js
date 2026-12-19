import {routeState} from "../state/routeState.js";
import {authState} from "../state/authState.js";
import {lineState} from "../state/lineState.js";
import {merchantBrandState} from "../state/merchantBrandState.js";
import {staffState} from "../state/staffState.js";
import {serviceUnitsState} from "../state/serviceUnitsState.js";

import {queueSessionName,queueSessionChangePrompt,showActionFeedback} from "./../shared-ui.js";
import {act,rpc,val} from "./../data-loading.js";
import {render} from "./../staff-layout.js";
import {acknowledgeStaffCustomerFlagDraft,currentStaffCustomerBookRows,rememberStaffCustomerFlagDraft} from "../staff/customer-book.js";

export async function handleQueueSettings(ev,b,a,id){
if(a==="noop-queue-session"){return true;}
 if(a==="set-queue-session"){
   const session=b.dataset.sessionCode;
   if(!["MORNING","AFTERNOON","EVENING","REST"].includes(session))return true;
   const shop=routeState.slug,actor=authState.session?.user?.id;
   const current=()=>shop&&actor&&b.isConnected&&routeState.view==="staff"&&routeState.slug===shop&&
     authState.session?.user?.id===actor&&staffState.staff?.tenant?.slug===shop;
   if(!current()){
     showActionFeedback("目前門市資料尚未載入，請重新整理後再切換場次。","error");
     return true;
   }
   if(!confirm(queueSessionChangePrompt(session)))return true;
   await act(async()=>{
     if(!current())throw Error("門市或登入已切換，未送出場次變更。");
     const receipt=await rpc("so_set_queue_session",{p_slug:shop,p_session:session});
     if(!current())throw Error("門市或登入已切換，請回原門市核對場次。");
     if(receipt?.session!==session||receipt.queue_open!==(session!=="REST"))
       throw Error("無法確認場次已切換，請重新整理本門市後核對。");
     return "已切換為「"+queueSessionName(session)+"」，現有號碼及順序不變";
   });return true;
 }
 if(a==="save-hold-policy"){
   const shop=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role;
   const ids=["hold-minutes","hold-limit","hold-return-mode"],inputs=ids.map(id=>routeState.$(id));
   const values=inputs.map(input=>input?.value?.trim()),[rawMinutes,rawLimit,mode]=values;
   const current=()=>shop&&actor&&b.isConnected&&routeState.view==="staff"&&routeState.slug===shop&&
     authState.session?.user?.id===actor&&staffState.staffTab==="settings"&&staffState.settingsSection==="catalog"&&
     staffState.staff?.tenant?.slug===shop&&staffState.staff?.role===role&&["OWNER","MANAGER","PLATFORM"].includes(role)&&
     inputs.every((input,i)=>input?.isConnected&&input===routeState.$(ids[i])&&input.value.trim()===values[i]);
   if(!current())return true;
   await act(async()=>{
     if(!current())throw Error("門市、權限或設定內容已變更，未送出保留規則。");
     const minutes=Number(rawMinutes),max=Number(rawLimit);
     if(!rawMinutes||!rawLimit||!Number.isInteger(minutes)||minutes<1||minutes>120||!Number.isInteger(max)||max<0||max>10||!["END","ORIGINAL"].includes(mode))throw Error("請設定有效的保留時間、次數與恢復順位");
     const uncertain=()=>Error("無法確認原門市的保留規則是否已儲存，請重新讀取核對，不要直接重送。");
     let receipt;
     try{receipt=await rpc("so_set_queue_hold_policy",{p_slug:shop,p_hold_minutes:minutes,p_max_holds:max,p_return_mode:mode});}
     catch{throw uncertain();}
     if(!current()||receipt?.hold_minutes!==minutes||receipt.max_holds!==max||receipt.return_mode!==mode)throw uncertain();
     return "候位保留規則已儲存";
   });return true;
  }
  if(a==="save-customer-flags"){
   await act(async()=>{
     const picker=routeState.$("customer-flag-picker");
     if(!picker?.value||!currentStaffCustomerBookRows().some(row=>row.id===picker.value))throw Error("請先選擇本店顧客");
     const draft=rememberStaffCustomerFlagDraft();
     if(!draft||draft.id!==picker.value)throw Error("無法確認目前顧客草稿，請重新選擇。");
     const tags=draft.tags.split(/[,，、;；\n]+/).map(x=>x.trim()).filter(Boolean);
     if(tags.length>10)throw Error("最多十個顧客標籤");
     const result=await rpc("so_staff_set_customer_flag",{
       p_slug:routeState.slug,p_user_id:draft.id,p_notes:draft.notes.trim(),p_tags:tags,
       p_blacklisted:draft.blacklisted,p_block_new_bookings:draft.block
     });
     if(result?.saved!==true||result?.customer_id!==draft.id)throw Error("無法確認這位顧客已儲存；已保留輸入，請先核對。");
     const acknowledged=acknowledgeStaffCustomerFlagDraft(draft);
     if(acknowledged==="stale")throw Error("顧客畫面已切換，請回原顧客確認儲存結果。");
     if(acknowledged==="newer-draft")return "上一版顧客資料已保存；另有尚未儲存的修改。";
     return "顧客標籤及預約限制已保存";
   });return true;
  }
  if(a==="announcement-edit"){staffState.announcementEditId=id;render();return true;}
  if(a==="announcement-edit-cancel"){staffState.announcementEditId="";render();return true;}
  if(a==="announcement-save"){
    await act(async()=>{
      const shop=routeState.slug,actor=authState.session?.user?.id,editId=staffState.announcementEditId||null;
      const active=!!routeState.$("announcement-active")?.checked;
      const current=()=>shop&&actor&&b.isConnected&&routeState.view==="staff"&&
        routeState.slug===shop&&authState.session?.user?.id===actor&&(staffState.announcementEditId||null)===editId;
      const check=()=>{if(!current())throw Error("門市、登入或公告已切換，已停止儲存；請回原公告確認。");};
      check();
      const title=val("announcement-title"),body=val("announcement-body");
      const images=val("announcement-images").split(/[\r\n]+/).map(x=>x.trim()).filter(Boolean);
      const files=Array.from(routeState.$("announcement-photo-files")?.files||[]);
      if(!title||title.length>80||images.length+files.length>8)throw Error("請輸入公告標題；既有照片與新照片合計最多八張");
      if(files.some(f=>!["image/jpeg","image/png","image/webp"].includes(f.type)||f.size<1||f.size>2097152))
        throw Error("公告照片僅支援 JPG、PNG 或 WebP，每張不超過 2 MB");
      if(files.length){
        const userId=authState.session?.user?.id;
        if(!userId||!globalThis.crypto?.randomUUID)throw Error("上傳公告照片前請先登入店家帳號");
        const bucket=lineState.supa.storage.from(merchantBrandState.MERCHANT_LOGO_BUCKET);
        for(const file of files){
          check();
          const ext={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[file.type];
          const key=userId+"/announcements/"+crypto.randomUUID()+"."+ext;
          const uploaded=await bucket.upload(key,file,{contentType:file.type,upsert:false,cacheControl:"3600"});
          if(uploaded.error)throw Error("照片「"+file.name+"」上傳失敗："+uploaded.error.message);
          check();
          images.push(bucket.getPublicUrl(uploaded.data.path).data.publicUrl);
        }
      }
      check();
      const unconfirmed=()=>Error("無法確認公告已儲存；請先回原門市核對，不要直接重送。");
      let receipt;
      try{receipt=await rpc("so_save_announcement",{p_slug:shop,p_id:editId,
        p_title:title,p_body:body,p_images:images,p_active:active});}catch{throw unconfirmed();}
      check();
      if(typeof receipt?.id!=="string"||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(receipt.id)||
        (editId!==null&&receipt.id!==editId)||receipt.active!==active)throw unconfirmed();
      staffState.announcementEditId="";
      return "公告已成功儲存";
    });return true;
  }
  if(a==="announcement-toggle"){
    const shop=routeState.slug,actor=authState.session?.user?.id,active=b.dataset.active!=="true";
    const current=()=>shop&&actor&&id&&b.isConnected&&routeState.view==="staff"&&routeState.slug===shop&&authState.session?.user?.id===actor;
    if(!current()||!confirm("確定變更這篇公告的公開狀態？"))return true;
    await act(async()=>{
      if(!current())throw Error("門市或登入已切換，未送出公告狀態變更。");
      const receipt=await rpc("so_set_announcement_active",{p_slug:shop,p_id:id,p_active:active});
      if(!current())throw Error("門市或登入已切換，請回原公告核對公開狀態。");
      if(receipt?.id!==id||receipt.active!==active)throw Error("無法確認公告公開狀態已更新，請重新整理本門市後核對。");
      return "公告公開狀態已更新";
    });return true;
  }
  if(a==="save-booking-confirmation"){
   const shop=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role;
   const input=routeState.$("policy-confirm-required"),required=input?.checked;
   const current=()=>shop&&actor&&b?.isConnected&&input?.isConnected&&
     routeState.$("policy-confirm-required")===input&&input.type==="checkbox"&&
     routeState.view==="staff"&&routeState.slug===shop&&authState.session?.user?.id===actor&&
     staffState.staffTab==="settings"&&staffState.settingsSection==="catalog"&&
     staffState.staff?.tenant?.slug===shop&&staffState.staff?.role===role&&
     ["OWNER","MANAGER","PLATFORM"].includes(role)&&
     typeof staffState.staff?.bookingPolicy?.require_confirmation==="boolean"&&typeof required==="boolean"&&input.checked===required;
   await act(async()=>{
     if(!current())throw Error("無法確認目前門市或設定，未送出二次確認變更。");
     const unconfirmed=()=>Error("無法確認原門市的二次確認設定是否已儲存，請重新讀取核對，不要直接重送。");
     input.disabled=true;
     try{
       let receipt;
       try{receipt=await rpc("so_set_booking_confirmation",{p_slug:shop,p_required:required});}
       catch{throw unconfirmed();}
       if(!current()||receipt?.required!==required)throw unconfirmed();
       return "二次確認設定已儲存";
     }finally{input.disabled=false;}
   });return true;
  }
  if(a==="save-booking-policy"){
   const shop=routeState.slug,actor=authState.session?.user?.id;
   const current=()=>shop&&actor&&b.isConnected&&routeState.view==="staff"&&
     routeState.slug===shop&&authState.session?.user?.id===actor&&staffState.staff?.tenant?.slug===shop;
   if(!current())return true;
   await act(async()=>{
     const input=val("schedule-min-notice");
     const minutes=Number(input);
     if(!/^\d+$/.test(input)||!Number.isInteger(minutes)||minutes<0||minutes>10080)
       throw Error("請明確輸入 0～10080 的整數分鐘；只有輸入 0 才會取消限制。");
     const unchanged=()=>current()&&val("schedule-min-notice")===input;
     if(!unchanged())throw Error("畫面或輸入已變更，未儲存提前預約限制。");
     // This RPC replaces the entire policy. Read the current store's closures,
     // rather than writing previously rendered or default-zero settings back.
     const policy=await rpc("so_get_booking_policy",{p_slug:shop});
     if(!unchanged())throw Error("畫面或輸入已變更，未儲存提前預約限制。");
     const days=policy?.closed_weekdays,dates=policy?.closed_dates;
     const validDate=value=>{
       if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
       const utc=new Date(value+"T00:00:00Z");
       return Number.isFinite(utc.getTime())&&utc.toISOString().slice(0,10)===value;
     };
     if(!Array.isArray(days)||days.length>7||!days.every(n=>Number.isInteger(n)&&n>=0&&n<=6)||
       !Array.isArray(dates)||dates.length>64||!dates.every(validDate))
       throw Error("無法讀取目前公休設定，未儲存，請重新整理後再試。");
     const receipt=await rpc("so_set_booking_policy",{
       p_slug:shop,p_closed_weekdays:days,p_closed_dates:dates,
       p_break_start:"",p_break_end:"",p_min_notice_minutes:minutes
     });
     const sameList=(actual,expected)=>Array.isArray(actual)&&
       JSON.stringify(actual.slice().sort())===JSON.stringify(expected.slice().sort());
     if(!unchanged()||receipt?.min_notice_minutes!==minutes||
       !sameList(receipt.closed_weekdays,days)||!sameList(receipt.closed_dates,dates)||
       receipt.break_start!==null||receipt.break_end!==null)
       throw Error("無法確認提前預約限制已儲存，請回原門市核對，不要直接重送。");
     return "提前預約限制已儲存；舊版每日休息時間已清除，請以營業排程管理休息時段";
   });return true;
  }
return false;
}
