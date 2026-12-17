import {authState} from "../state/authState.js";
import {feedbackState} from "../state/feedbackState.js";
import {lineState} from "../state/lineState.js";
import {routeState} from "../state/routeState.js";
import {staffHistoryState} from "../state/staffHistoryState.js";
import {staffState} from "../state/staffState.js";


import {render} from "./../staff-layout.js";
import {showActionFeedback} from "./../shared-ui.js";
import {loadCustomerHistory} from "./../staff-history.js";
import {act,checked,rpc,urlFor,val} from "./../data-loading.js";
import {merchantLogoSaved,merchantProfilePatch,merchantUploadLogo} from "./../merchant-brand.js";

let serviceQrRequest=0,serviceQrModule=null;
function loadServiceQrModule(){
 if(window.QRCode)return Promise.resolve();
 if(serviceQrModule)return serviceQrModule;
 serviceQrModule=new Promise((resolve,reject)=>{
  const script=document.createElement("script");
  script.src="./vendor/qrcode.min.js";script.async=true;
  script.onload=()=>window.QRCode?resolve():reject(Error("QR Code 模組載入失敗"));
  script.onerror=()=>{script.remove();reject(Error("QR Code 模組載入失敗"));};
  document.head.append(script);
 }).finally(()=>{serviceQrModule=null;});
 return serviceQrModule;
}

export async function handleAccountPlatform(ev,b,a,id){
if(a==="customer-history-close"){
   staffHistoryState.customerHistorySeq++;staffHistoryState.customerHistoryUserId="";staffHistoryState.customerHistoryData=null;staffHistoryState.customerHistoryError="";
   render();return true;
 }
 if(a==="customer-history-retry"){
   if(!staffHistoryState.customerHistoryLoading&&staffHistoryState.customerHistoryError)
     void loadCustomerHistory(staffHistoryState.customerHistoryPage);
   return true;
 }
 if(a==="customer-history-prev"||a==="customer-history-next"){
   if(staffHistoryState.customerHistoryLoading||!staffHistoryState.customerHistoryData)return true;
   const next=staffHistoryState.customerHistoryPage+(a==="customer-history-next"?1:-1);
   const last=Math.max(1,Math.ceil(Number(staffHistoryState.customerHistoryData.total||0)/25));
   if(next<1||next>last)return true;
   void loadCustomerHistory(next);return true;
 }


  if(a==="login"||a==="signup"){const email=val("auth-email"),password=val("auth-pass");if(!email||password.length<8){feedbackState.err="請輸入 Email 與至少 8 字元的密碼";render();return true;}
 await act(async()=>{if(authState.session?.user?.is_anonymous){await lineState.supa.auth.signOut();authState.session=null}
 const r=a==="login"?await lineState.supa.auth.signInWithPassword({email,password}):await lineState.supa.auth.signUp({email,password});
 if(r.error)throw Error(r.error.message);
 const session=r.data?.session??null;
 if(a==="login"&&(!session?.user||session.user.is_anonymous===true||
   typeof session.user.id!=="string"||!session.user.id.trim()))
   throw Error("無法確認登入成功，請重新開啟登入頁再試。");
 authState.session=session;return a==="signup"?"帳號已送出註冊；如需確認信，請先驗證後登入。":"登入成功";});return true;}


  if(a==="logout"){await act(async()=>{const r=await lineState.supa.auth.signOut();if(r.error)throw Error(r.error.message);authState.session=null;authState.context=null;staffState.staff=null;return "已登出";});return true;}
 if(a==="accept-invite"){await act(async()=>{await rpc("so_accept_invite",{p_invite_id:id});return "已接受企業邀請";});return true;}
 if(a==="claim-admin"){await act(async()=>{await rpc("so_claim_platform_admin",{p_token:val("bootstrap-token")});return "已取得平台管理員權限";});return true;}
 if(a==="new-tenant"){routeState.platformTab="create";render();return true;}
 if(a==="create-tenant"){await act(async()=>{
  const patch=merchantProfilePatch("create");
  const code=val("create-slug");
  if(!/^[a-z0-9][a-z0-9-]{2,39}$/.test(code))throw Error("網址英文代碼需為 3～40 個小寫字母、數字或連字號");
  const email=val("create-owner");
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error("企業管理者 Email 格式不正確");
  patch.logo_url=await merchantUploadLogo("create",patch.logo_url);
  const serviceChoices=checked("create-feature");
  // Calling is part of queue management, never an independent merchant switch.
  // New shops without queue service must not get a stale calling=true flag.
  const result=await rpc("so_create_tenant",{p_name:patch.name,
   p_slug:code,
   p_modules:{...serviceChoices,calling:serviceChoices.queue===true},p_owner_email:email||null});
  try{
     await rpc("so_update_tenant",{p_slug:result.slug,p_patch:patch});
     if(document.getElementById("create-pickup-enabled")?.checked){
       await rpc("so_pickup_save_settings",{p_slug:result.slug,p_enabled:true,p_mode:"OPTIONAL",
         p_start:"05:30",p_end:"20:00",p_interval:15,p_capacity:5,p_notice:20,p_days:7,p_prep:20});
     }
   }
  catch(error){routeState.platformTab="list";throw Error("企業已建立，但部分設定未儲存（"+result.slug+"）："+error.message);}
  merchantLogoSaved("create");
  routeState.platformTab="list";
  return "企業已建立，LOGO 與品牌設定已儲存";
 });return true;}
 if(a==="toggle-company"){await act(async()=>{const target=b.dataset.slug;const t=routeState.overview.find(x=>x.slug===target);if(!t)throw Error("找不到企業，請重新整理清單");await rpc("so_update_tenant",{p_slug:target,p_patch:{status:t.status==="ACTIVE"?"SUSPENDED":"ACTIVE"}});return "已更新企業啟用狀態";});return true;}
 if(a==="copy-customer"||a==="copy-staff"){await act(async()=>{
  const s=routeState.slug,v=a==="copy-customer"?"customer":"staff";
  const u=await urlFor(v,s);
  try{await navigator.clipboard.writeText(u);return "已複製網址："+u;}
  catch(e){window.prompt("複製網址",u);return "請複製顯示的網址";}
 });return true;}
 if(a==="show-service-qr"){
  const link=b.dataset.url||"";
  let url;
  try{url=new URL(link);if(url.protocol!=="https:"||url.href.length>2000)throw Error("網址格式不正確");}
  catch(e){showActionFeedback("無法建立 QR Code，網址無效","error");return true;}
  const request=++serviceQrRequest, merchant=routeState.slug, view=routeState.view, actor=authState.session?.user?.id;
  const isCurrent=()=>request===serviceQrRequest&&b.isConnected&&
    routeState.slug===merchant&&routeState.view===view&&authState.session?.user?.id===actor;
  try{await loadServiceQrModule();}
  catch(error){if(isCurrent())showActionFeedback(error.message,"error");return true;}
  if(!isCurrent())return true;
  document.getElementById("pickup-share-qr-overlay")?.remove();
  const overlay=document.createElement("div");overlay.id="pickup-share-qr-overlay";
  overlay.style.cssText="position:fixed;inset:0;z-index:9999;background:rgba(24,14,31,.68);display:grid;place-items:center;padding:20px;";
  const panel=document.createElement("section");panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-label","店家專屬 QR Code");
  panel.style.cssText="background:#fff;padding:22px;border-radius:20px;width:min(100%,380px);box-shadow:0 15px 50px #0005;text-align:center;";
  const title=document.createElement("h2");title.textContent="店家服務 QR Code";
  const qr=document.createElement("div");qr.style.cssText="display:inline-block;margin:10px auto 18px;padding:14px;border:1px solid #ddd;background:#fff;";
  const note=document.createElement("p");note.textContent=url.href;note.style.cssText="overflow-wrap:anywhere;font-size:12px;text-align:left;";
  const close=document.createElement("button");close.textContent="關閉";close.className="btn outline";close.type="button";
  const dismiss=()=>{
    overlay.remove();
    if(isCurrent())b.focus();
  };
  close.addEventListener("click",dismiss);
  overlay.addEventListener("click",event=>{if(event.target===overlay)dismiss();});
  panel.addEventListener("keydown",event=>{
    if(event.key==="Escape"){
      event.preventDefault();event.stopPropagation();dismiss();
    }else if(event.key==="Tab"){
      // Close is the single interactive element in this modal.
      event.preventDefault();close.focus();
    }
  });
  panel.append(title,qr,note,close);overlay.append(panel);document.body.append(overlay);
  new window.QRCode(qr,{text:url.href,width:256,height:256,correctLevel:window.QRCode.CorrectLevel.M});
  close.focus();return true;
 }
 if(a==="copy-service-link"){
   const link=b.dataset.url||"";
   const kind=b.dataset.serviceKind;
   if(!link||!["board","pickup-board","queue","reserve","order"].includes(kind))return true;
   let url;
   try{
     url=new URL(link);
     if(url.protocol!=="https:"&&url.origin!==location.origin)throw Error("網址格式不正確");
   }catch(_error){showActionFeedback("顧客網址無效，請重新整理","error");return true;}
   const label=kind==="board"?"叫號看板":kind==="pickup-board"?"取餐看板":kind==="queue"?"抽號":kind==="order"?"點餐":"預約";
   try{
     await navigator.clipboard.writeText(url.href);
     showActionFeedback("已複製"+label+"網址","success");
   }catch(_error){window.prompt("請複製"+label+"網址",url.href);}
   return true;
 }
 if(a==="create-business-group"){
   await act(async()=>{
     await rpc("so_create_business_group",{p_name:val("group-name")});
     return "已建立總店群組";
   });return true;
 }
 if(a==="attach-business-branch"){
   const group=b.dataset.group;
   await act(async()=>{
     await rpc("so_attach_business_branch",{p_group_id:group,p_slug:val("branch-slug-"+group)});
     return "分店已加入總店";
   });return true;
 }
 if(a==="detach-business-branch"){
   const groupId=b?.dataset.group, branchSlug=b?.dataset.slug;
   const group=(staffState.businessGroups||[]).find(g=>g.id===groupId);
   const branch=group?.branches?.find(item=>item.slug===branchSlug);
   const merchant=routeState.slug,actor=authState.session?.user?.id;
   const sameContext=()=>!!actor&&routeState.view==="staff"&&routeState.slug===merchant&&authState.session?.user?.id===actor;
   const stillListed=()=>staffState.businessGroups?.find(g=>g.id===groupId)?.branches?.some(item=>item.slug===branchSlug);
   if(!sameContext()||!branch){
     showActionFeedback("找不到目前的分店關聯，請重新整理總店清單。","error");return true;
   }
   if(!confirm("確定從「"+(group.name||groupId)+"」移出「"+(branch.name||branchSlug)+"」（"+branchSlug+"）？不會刪除門市、預約或叫號資料。"))return true;
   await act(async()=>{
     if(!sameContext()||!b.isConnected||!stillListed())throw Error("畫面或分店清單已變更；未送出移除。");
     const removed=await rpc("so_detach_business_branch",{p_group_id:groupId,p_slug:branchSlug});
     if(!sameContext())throw Error("畫面已切換，請回原總店確認分店清單。");
     if(removed===false)throw Error("這間分店已不在此總店（可能已由同事移出）；請重新整理清單。");
     if(removed!==true)throw Error("無法確認分店移除結果，請重新整理清單核對。");
     return "已從「"+(group.name||groupId)+"」移出「"+(branch.name||branchSlug)+"」。";
   });return true;
 }
return false;
}
