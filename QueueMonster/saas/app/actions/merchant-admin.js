import {routeState} from "../state/routeState.js";
import {authState} from "../state/authState.js";
import {lineState} from "../state/lineState.js";
import {showActionFeedback} from "../shared-ui.js";
import {staffState} from "../state/staffState.js";

import {act,load,rpc,val} from "./../data-loading.js";
import {currentStaffPickupEnabled} from "../pickup-mode.js";
import {merchantLogoSaved,merchantProfilePatch,merchantUploadLogo} from "./../merchant-brand.js";

export async function handleMerchantAdmin(ev,b,a,id){
if(a==="reload-service-modes"){
 if(routeState.view==="staff"&&staffState.staffTab==="settings"&&staffState.settingsSection==="catalog"&&
    ["OWNER","MANAGER","PLATFORM"].includes(staffState.staff?.role)){
  b.disabled=true;
  await load();
 }
 return true;
}
if(a==="save-service-modes"){
 const slug=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role;
 const current=()=>slug&&actor&&routeState.slug===slug&&routeState.view==="staff"&&
   staffState.staffTab==="settings"&&staffState.settingsSection==="catalog"&&
   ["OWNER","MANAGER","PLATFORM"].includes(role)&&staffState.staff?.role===role&&authState.session?.user?.id===actor;
 const switches=["reservation","queue","pickup"].map(key=>document.getElementById("set-service-"+key));
 const [reservation,queue,pickup]=switches.map(input=>input?.checked);
 if(!current()||[reservation,queue,pickup].some(flag=>typeof flag!=="boolean")){
   showActionFeedback("請回目前門市的企業設定，確認三項服務開關。","error");
   return true;
 }
 await act(async()=>{
   if(!current()||switches.some((input,i)=>!input.isConnected||input.checked!==[reservation,queue,pickup][i]))
     throw Error("服務設定畫面已變更，未送出儲存。");
   if(currentStaffPickupEnabled()===null)throw Error("暫時無法確認線上點餐狀態，請重新讀取服務狀態再儲存。");
   const uncertain=()=>Error("無法確認原門市的服務設定已儲存，請重新讀取核對，不要直接重送。");
   let result;
   try{result=await rpc("so_set_all_merchant_services",{p_slug:slug,p_reservation:reservation,p_queue:queue,p_pickup:pickup});}
   catch{throw uncertain();}
   if(!current()||result?.slug!==slug||result.modules?.reservation!==reservation||
     result.modules?.queue!==queue||result.pickup_enabled!==pickup)throw uncertain();
   return "預約、取號、訂餐三項服務開關已同步儲存，既有紀錄不受影響";
 });return true;
}
 if(a==="save-default-operating-hours"){
   const slug=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role;
   const current=()=>slug&&actor&&routeState.slug===slug&&routeState.view==="staff"&&
     authState.session?.user?.id===actor&&staffState.staff?.role===role&&
     ["OWNER","MANAGER","PLATFORM"].includes(role)&&b?.isConnected;
   const open=val("legacy-open"),close=val("legacy-close");
   const capacityInput=val("legacy-capacity"),minutesInput=val("legacy-minutes");
   if(!current()){showActionFeedback("營業時段畫面已切換，請回原門市確認。","error");return true;}
   await act(async()=>{
   if(!current()||val("legacy-open")!==open||val("legacy-close")!==close||
     val("legacy-capacity")!==capacityInput||val("legacy-minutes")!==minutesInput)
     throw Error("營業時段畫面或欄位已變更，未送出更新。");
   const capacity=Number(capacityInput),minutes=Number(minutesInput);
   if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(open)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(close)||close<=open)
     throw Error("請確認營業時間，結束時間必須晚於開始時間");
   if(!Number.isInteger(capacity)||capacity<1||capacity>100)throw Error("每時段人數必須介於 1～100");
   if(![15,30,60].includes(minutes))throw Error("請選擇預約時段間隔");
   const uncertain=()=>Error("無法確認原門市的營業時段已更新，請先回原門市核對，不要直接重送。");
   try{await rpc("so_update_tenant",{p_slug:slug,
     p_patch:{open_time:open,close_time:close,slot_capacity:capacity,slot_minutes:minutes}});}
   catch{throw uncertain();}
   if(!current())throw uncertain();
   return "預設營業時段已更新";
 });return true;}
 if(a==="update-settings"){await act(async()=>{
 const initial=staffState.staff?.tenant?.onboarding_complete===false;
 // Keep an incomplete merchant unlisted until all settings are successfully saved.
 const patch=merchantProfilePatch("set");
 patch.logo_url=await merchantUploadLogo("set",patch.logo_url);
 await rpc("so_update_tenant",{p_slug:routeState.slug,p_patch:patch});
 if(initial){
   await rpc("so_complete_merchant_onboarding",{p_slug:routeState.slug,p_name:patch.name,
     p_phone:patch.phone,p_address:patch.address,p_category:patch.directory_category});
 }
 merchantLogoSaved("set");
 return initial?"店家資料已建立並公開搜尋":"企業設定與品牌 LOGO 已儲存";
 });return true;}
 if(a==="promote-staff-manager"){
   const shop=routeState.slug,actor=authState.session?.user?.id,role=staffState.staff?.role;
   const target=(staffState.staff?.members||[]).find(m=>m.user_id===id&&m.role==="STAFF");
   const email=target?.email;
   const sameView=()=>shop&&actor&&b?.isConnected&&routeState.slug===shop&&routeState.view==="staff"&&
     staffState.staffTab==="members"&&staffState.staff?.tenant?.slug===shop&&
     authState.session?.user?.id===actor&&staffState.staff?.role===role&&["OWNER","MANAGER"].includes(role);
   const sameEmployee=()=>target&&id&&id!==actor&&(staffState.staff?.members||[])
     .some(m=>m.user_id===id&&m.role==="STAFF"&&m.email===email);
   if(!sameView()||!sameEmployee()){showActionFeedback("員工或門市已切換，請回原門市重新確認。","error");return true;}
   if(!window.confirm("確定將 "+(email||"這位員工")+" 設為管理者？對方將取得店家管理權限。"))return true;
   await act(async()=>{
     if(!sameView()||!sameEmployee())throw Error("員工或門市已切換，未送出權限變更。");
     const uncertain=()=>Error("無法確認員工角色已變更；請回原門市核對，不要直接重送。");
     let result;
     try{result=await rpc("so_promote_tenant_manager",{p_slug:shop,p_user_id:id});}
     catch{throw uncertain();}
     if(!sameView()||result?.promoted!==true)throw uncertain();
     return "已新增一位管理者。若你是原本唯一管理者，現在可以退出店家。";
   });return true;
 }
 if(a==="copy-staff-invite"){
   const shop=routeState.slug,actor=authState.session?.user?.id;
   const invite=(staffState.staff?.invites||[]).find(item=>item.id===id);
   const current=()=>shop&&actor&&routeState.slug===shop&&routeState.view==="staff"&&
     staffState.staffTab==="members"&&authState.session?.user?.id===actor&&
     ["OWNER","MANAGER","PLATFORM"].includes(staffState.staff?.role)&&
     (staffState.staff.invites||[]).some(row=>row.id===id&&row.email===invite?.email&&row.role===invite?.role);
   if(!invite||!b.isConnected||!current()){showActionFeedback("邀請已不存在或員工管理頁面已切換，請重新確認。","error");return true;}
   const link=new URL("./merchant-register.html",location.href);
   link.searchParams.set("mode","login");link.searchParams.set("staff_invite",invite.id);
   try{
     await navigator.clipboard.writeText(link.href);
     if(current())showActionFeedback("已複製邀請連結；請傳給 "+invite.email+"，對方須用此 Email 登入才能接受。","success");
   }catch(_error){
     if(current())window.prompt("請複製員工邀請連結",link.href);
   }
   return true;
 }
 if(a==="resend-staff-invite"){
   const invite=(staffState.staff?.invites||[]).find(item=>item.id===id);
   if(!invite){showActionFeedback("此筆邀請不存在，請重新整理。","error");return true;}
   await act(async()=>{
     const {data,error}=await lineState.supa.functions.invoke("staff-invite",{body:{slug:routeState.slug,email:invite.email,role:invite.role}});
     if(error||!data?.saved)throw Error("重新寄送失敗，請改用複製邀請連結。");
     return data.email_sent?"邀請郵件已重新提交寄送，請對方查看收件匣與垃圾郵件。":"邀請信未能寄出，請改用複製邀請連結。";
   });return true;
 }
 if(a==="invite-staff"){await act(async()=>{
   const email=val("invite-email").toLowerCase(),role=val("invite-role");
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error("請輸入有效的員工電子信箱");
   if(!["STAFF","MANAGER","OWNER"].includes(role))throw Error("員工角色不正確");
   if(!authState.session?.access_token)throw Error("請先登入管理者帳號");
   const {data,error}=await lineState.supa.functions.invoke("staff-invite",{body:{slug:routeState.slug,email,role}});
   if(error)throw Error("邀請寄送服務無法完成，請稍後重試；沒有顯示寄送成功就不代表已寄出。");
   if(!data?.saved)throw Error(data?.error||"無法建立員工邀請");
   return data.email_sent
     ?"員工邀請已建立，郵件已提交寄送；請提醒員工檢查收件匣及垃圾郵件。"
     :"員工邀請已建立，但邀請信未能寄出。請到「待接受邀請」複製連結交給員工。";
 });return true;}
return false;
}
