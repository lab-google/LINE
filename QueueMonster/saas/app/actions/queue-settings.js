import {routeState} from "../state/routeState.js";
import {authState} from "../state/authState.js";
import {lineState} from "../state/lineState.js";
import {merchantBrandState} from "../state/merchantBrandState.js";
import {staffState} from "../state/staffState.js";
import {serviceUnitsState} from "../state/serviceUnitsState.js";

import {queueSessionName} from "./../shared-ui.js";
import {act,rpc,val} from "./../data-loading.js";
import {render} from "./../staff-layout.js";
import {acknowledgeStaffCustomerFlagDraft,currentStaffCustomerBookRows,rememberStaffCustomerFlagDraft} from "../staff/customer-book.js";

export async function handleQueueSettings(ev,b,a,id){
if(a==="noop-queue-session"){return true;}
 if(a==="set-queue-session"){
   const session=b.dataset.sessionCode;
   if(!["MORNING","AFTERNOON","EVENING","REST"].includes(session))return true;
   const shop=routeState.slug,actor=authState.session?.user?.id;
   const current=()=>shop&&actor&&b.isConnected&&routeState.view==="staff"&&routeState.slug===shop&&authState.session?.user?.id===actor;
   if(!current()||!confirm("切換至「"+queueSessionName(session)+"」？只影響新取號，不會重設既有號碼。"))return true;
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
   const shop=routeState.slug,actor=authState.session?.user?.id;
   const current=()=>shop&&actor&&b.isConnected&&routeState.view==="staff"&&routeState.slug===shop&&authState.session?.user?.id===actor;
   if(!current())return true;
   await act(async()=>{
     if(!current())throw Error("門市或登入已切換，未送出保留規則。");
     const rawMinutes=val("hold-minutes"),rawLimit=val("hold-limit"),mode=val("hold-return-mode");
     const minutes=Number(rawMinutes),max=Number(rawLimit);
     if(!rawMinutes||!rawLimit||!Number.isInteger(minutes)||minutes<1||minutes>120||!Number.isInteger(max)||max<0||max>10||!["END","ORIGINAL"].includes(mode))throw Error("請設定有效的保留時間、次數與恢復順位");
     const receipt=await rpc("so_set_queue_hold_policy",{p_slug:shop,p_hold_minutes:minutes,p_max_holds:max,p_return_mode:mode});
     if(!current())throw Error("門市或登入已切換，請回原門市核對保留規則。");
     if(receipt?.hold_minutes!==minutes||receipt.max_holds!==max||receipt.return_mode!==mode)
       throw Error("無法確認保留規則已儲存，請重新整理本門市後核對。");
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
     if(!acknowledgeStaffCustomerFlagDraft(draft))throw Error("顧客畫面已切換，請回原顧客確認儲存結果。");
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
      await rpc("so_save_announcement",{p_slug:shop,p_id:editId,
        p_title:title,p_body:body,p_images:images,p_active:active});
      check();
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
   await act(async()=>{
     await rpc("so_set_booking_confirmation",{p_slug:routeState.slug,p_required:!!routeState.$("policy-confirm-required")?.checked});
     return "二次確認設定已儲存";
   });return true;
  }
  if(a==="save-booking-policy"){
   await act(async()=>{
     const minutes=Number(val("schedule-min-notice"));
     if(!Number.isInteger(minutes)||minutes<0||minutes>10080)throw Error("提前預約分鐘數必須是 0～10080 的整數");
     // Keep historical closures, while retiring the legacy daily break interval.
     const policy=staffState.staff?.bookingPolicy||{};
     await rpc("so_set_booking_policy",{
       p_slug:routeState.slug,p_closed_weekdays:policy.closed_weekdays||[],p_closed_dates:policy.closed_dates||[],
       p_break_start:"",p_break_end:"",p_min_notice_minutes:minutes
     });
     return "提前預約限制已儲存；舊版每日休息時間已清除，請以營業排程管理休息時段";
   });return true;
  }
return false;
}
