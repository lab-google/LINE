import {formatAuthError} from "./auth-errors.js";
import {trialBookingEstimateLabel} from "./booking-estimate.js";
import {authState} from "./state/authState.js";
import {feedbackState} from "./state/feedbackState.js";
import {lineState} from "./state/lineState.js";
import {routeState} from "./state/routeState.js";
import {sharedUiState} from "./state/sharedUiState.js";
import {staffState} from "./state/staffState.js";
import {staffLayoutState} from "./state/staffLayoutState.js";
import {customerState} from "./state/customerState.js";



import {customerUrl} from "./line-session.js";

export function customerFacingError(error,operation="general"){return formatAuthError(error,operation);}

export function lineIndicator(tenant){
 const shared=!!(lineState.lineConfig?.loginReady&&lineState.lineConfig?.messagingReady);
 const own=tenant.line_status==="UNBOUND"?"尚未連接店家官方帳號":String(tenant.line_status||"未設定");
 return (shared?"平台共用 OA 已配置":"平台共用 OA 尚未就緒")+"；"+own;
}

export function taipei(){return new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}

export function esc(x){return String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}

export function queueSessionName(code){return ({MORNING:"早場",AFTERNOON:"午場",EVENING:"晚場",REST:"休場"})[code]||"早場"}

export function queueSessionChangePrompt(code){return "切換至「"+queueSessionName(code)+"」？只影響新取號，不會重設既有號碼。"}

export function jsStatus(s){return ({CONFIRMED:"已預約",CHECKED_IN:"已報到",COMPLETED:"已完成",CANCELLED:"已取消",NO_SHOW:"未到",WAITING:"等候中",CALLED:"已叫號",ARRIVED:"已到場",ADMITTED:"已進場",SERVING:"服務中",HOLD:"保留候位",PASSED:"已過號",ACTIVE:"啟用中",SUSPENDED:"已停用"})[s]||s}

export function tag(s){return '<span class="tag '+(["ACTIVE","COMPLETED","CONFIRMED","CONNECTED"].includes(s)?"ok":(["SUSPENDED","PASSED","CANCELLED","HOLD"].includes(s)?"warn":""))+'">'+esc(jsStatus(s))+'</span>'}

export function btn(label,action,style="",extra=""){return '<button class="btn '+style+'" data-act="'+action+'" '+extra+'>'+label+'</button>'}

export function stat(label,n){return '<div class="stat"><span>'+esc(label)+'</span><strong>'+esc(n)+'</strong></div>'}

export function field(label,id,val="",type="text",attrs=""){return '<label for="'+id+'">'+esc(label)+'</label><input class="field" id="'+id+'" type="'+type+'" '+attrs+' value="'+esc(val)+'">'}

export function box(title,inner){
 const label=String(title);
 const fold=routeState.view==="staff"&&staffState.staff&&(staffLayoutState.staffSecondaryByTab?.[staffState.staffTab]||[]).some(prefix=>label.startsWith(prefix));
 if(!fold)return '<section class="card"><h2>'+title+'</h2>'+inner+'</section>';
 const key=staffState.staffTab+":panel:"+label.replace(/（.*$/,"");
 return '<section class="card staff-fold-card"><details class="staff-fold" data-staff-ui-key="'+esc(key)+'"'+(staffLayoutState.staffUiExpanded?.get(key)===true?' open':'')+'><summary>'+esc(label)+'</summary><div class="staff-fold-body">'+inner+'</div></details></section>';
}

export function formatTaipeiCreated(x){
 if(!x)return "時間未記錄";
 const d=new Date(x);
 return Number.isFinite(d.getTime())
  ?new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(d)
  :"時間未記錄";
}

export function selectedItemNames(items){
 if(!Array.isArray(items))return [];
 return items.flatMap(item=>{
  const name=[item?.name,item?.title].find(value=>typeof value==="string"&&value.trim());
  return name?[name.trim()]:[];
 });
}

export function selectedItemsHtml(items){
 const names=selectedItemNames(items);
 if(!names.length)return "";
 return '<div class="small" style="margin-top:6px">已選餐點／服務：'+
  names.map(esc).join("、")+'</div>';
}

export function trialBookingEstimateHtml(record){
 const amount=trialBookingEstimateLabel(record);
 return amount?'<div class="small" data-trial-booking-estimate style="margin-top:6px"><strong>預約估計價格：'+esc(amount)+
  '</strong><p class="muted" style="margin:2px 0 0">僅供參考，非付款紀錄。</p></div>':"";
}

export function menuModeLabel(mode){return ({REQUIRED:"必填",OPTIONAL:"選填",DISABLED:"不開放填寫"})[mode]||mode}

export function menuModeSelect(id,value){
 return '<select class="field" id="'+id+'">'+
  [["REQUIRED","必填｜選完才能送出"],["OPTIONAL","選填｜可直接略過"],["DISABLED","不開放填寫"]]
    .map(([v,t])=>'<option value="'+v+'" '+(v===value?'selected':'')+'>'+t+'</option>').join("")+'</select>';
}

export function menuPrice(x){
 return x.price===null||x.price===undefined||x.price===""?"":"NT$ "+Number(x.price).toLocaleString("zh-TW",{maximumFractionDigits:2});
}

export function menuSelectSection(mode,items,chosen,flow){
 if(mode==="DISABLED")return "";
 const active=Array.isArray(items)?items.filter(x=>x.active!==false):[];
 const allService=active.length>0&&active.every(x=>x.kind==="SERVICE");
 const allMenu=active.length>0&&active.every(x=>x.kind==="MENU");
 const heading=allService?"選擇服務項目":allMenu?"選擇餐點":"選擇餐點／服務";
 return '<section class="staff-record" style="margin:12px 0">'+
  '<h3 style="margin:0 0 7px">'+heading+' '+(mode==="REQUIRED"?"（必填）":"（選填）")+'</h3>'+
  (active.length?'<div class="menu-choices">'+active.map(item=>
   '<label class="menu-choice"><input type="checkbox" data-menu-choice="'+flow+'" value="'+esc(item.id)+'" '+
    (chosen.includes(item.id)?"checked ":"")+'><span><strong>'+esc(item.name)+'</strong>'+
    '<span class="small">'+(item.kind==="MENU"?"餐點":item.kind==="SERVICE"?"服務":item.kind)+(menuPrice(item)?" ・ "+esc(menuPrice(item)):"")+'</span>'+
    (item.description?'<span class="small">'+esc(item.description)+'</span>':"")+'</span></label>').join("")+'</div>':
   '<p class="staff-help">店家尚未上架任何餐點或服務，請先聯絡店家。</p>')+
  (mode==="REQUIRED"?'<p class="staff-help">請至少選擇一項，才能完成送出。</p>':'<p class="staff-help">不需要預選服務，也可以直接送出。</p>')+
 '</section>';
}

export function menuChoiceReady(mode,ids,items){
 return mode!=="REQUIRED"||(ids.length>0&&ids.some(id=>items?.some(item=>item.id===id&&item.active!==false)));
}

export function staffStatusPicker(kind,item,editable){
 const choices=kind==="reservation"?
  [["CONFIRMED","已預約"],["CHECKED_IN","已報到"],["COMPLETED","已完成"],["NO_SHOW","未到"],["CANCELLED","已取消"]]:
  [["WAITING","候位中"],["HOLD","保留中"],["CALLED","已叫號"],["PASSED","已過號"],["COMPLETED","已完成"]];
 const option=([value,title])=>'<label class="staff-choice"><input type="radio" name="'+kind+'-'+esc(item.id)+'" data-status-kind="'+kind+'" data-id="'+esc(item.id)+'" data-previous="'+esc(item.status)+'" value="'+value+'" '+(value===item.status?'checked ':'')+((Array.isArray(editable)?editable.includes(value):editable)?'':'disabled ')+'><span>'+title+'</span></label>';
 // Historical ARRIVED/ADMITTED/SERVING records can still be moved into a primary status.
 // Cancellation is reversible, but kept apart from the five primary choices.
 const extra=kind==="ticket"?'<details class="ticket-secondary-status"><summary>其他操作</summary>'+
   '<div class="staff-picker-secondary">'+option(["CANCELLED","取消號碼牌"])+'</div></details>':"";
 return '<fieldset class="staff-picker'+(kind==="ticket"?" ticket-primary-status":"")+'"><legend>點選狀態即儲存（可重新選擇修正）</legend>'+
  choices.map(option).join("")+'</fieldset>'+extra;
}

export function staffDeletePicker(kind,item,parentHidden=false){
 const checked=!!item.deleted_at;
 return '<label class="staff-delete"><input type="checkbox" data-delete-kind="'+kind+
   '" data-id="'+esc(item.id)+'" '+(checked?'checked ':'')+(parentHidden?'disabled ':'')+
   '><span>刪除（顧客端不顯示、不會發送 LINE 通知）'+
   (parentHidden?'；請先恢復原預約':'')+'</span></label>';
}

export function dismissActionFeedback(){
 clearTimeout(sharedUiState.actionFeedbackTimer);
 sharedUiState.actionFeedbackTimer=null;
 document.getElementById("action-feedback")?.remove();
}

export function showActionFeedback(message,kind="success"){
 clearTimeout(sharedUiState.actionFeedbackTimer);
 sharedUiState.actionFeedbackTimer=null;
 let node=document.getElementById("action-feedback");
 if(!node){node=document.createElement("div");node.id="action-feedback";document.body.appendChild(node);}
 node.className="action-feedback "+(kind==="error"?"failure":kind);
 node.setAttribute("role",kind==="error"?"alert":"status");
 node.setAttribute("aria-live",kind==="error"?"assertive":"polite");
 node.innerHTML='<div><strong>'+esc(kind==="pending"?"處理中":kind==="error"?"操作失敗":kind==="warning"?"操作已儲存，但通知待確認":"操作成功")+'</strong><div>'+esc(message)+'</div></div><button type="button" data-act="dismiss-feedback" aria-label="關閉提示">×</button>';
 // Do not hide an operation while it is still pending.
 if(kind!=="pending")sharedUiState.actionFeedbackTimer=setTimeout(dismissActionFeedback,5000);
}

export function requireAuth(){
 // Never reuse the merchant login CTA for headquarters or customer routes.
 if(routeState.view==="platform")return box("總部管理員登入",'<p class="muted">請由總部專屬入口驗證身分。</p><a class="btn primary" href="./platform-login.html">總部登入</a>');
 if(routeState.view==="staff")return '<div class="card auth"><h1>店家登入</h1><p class="muted">使用店家帳號管理預約及叫號。</p>'+
  '<div class="flex" style="margin-top:17px"><a class="btn primary" href="./merchant-register.html?mode=login">店家登入</a>'+
  '<a class="btn outline" href="./merchant-register.html?mode=signup">註冊店家</a></div></div>';
 return box("搜尋店家",'<p class="muted">請先選擇提供預約或取號服務的店家。</p><a class="btn primary" href="./directory.html?mode=search">搜尋店家</a>');
}

export function authReady(){return !!(authState.session?.user&&!authState.session.user.is_anonymous)}

export function platformReady(){return !!authState.context?.platform_admin}

export function nav(label,tab,current,which){return '<button class="side-item '+(tab===current?"active":"")+'" data-nav="'+which+'" data-tab="'+tab+'">'+label+'</button>'}

export function layout(title,subtitle,menu,body){
 const staffQuickNav=routeState.view==="staff"?'<nav class="staff-mobile-nav" aria-label="門市功能快速導覽">'+nav("工作台","dashboard",staffState.staffTab,"staff")+
  nav("預約","bookings",staffState.staffTab,"staff")+
  nav("叫號","queue",staffState.staffTab,"staff")+
   nav("訂餐","orders",staffState.staffTab,"staff")+
  '<details class="staff-mobile-more"><summary aria-label="開啟更多管理功能">更多</summary><div class="staff-mobile-popup">'+nav("設定","settings",staffState.staffTab,"staff")+
  nav("顧客管理","customers",staffState.staffTab,"staff")+
  nav("預約日曆","calendar",staffState.staffTab,"staff")+nav("營運分析","analytics",staffState.staffTab,"staff")+
  nav("員工管理","members",staffState.staffTab,"staff")+
  
  '<a class="side-item guide-link" href="./merchant-center.html#guide">操作說明 ↗</a></div></details></nav>':"";

 const merchant=routeState.view==="customer"?customerState.customer?.tenant:null;
 const logo=String(merchant?.logo_url||"").trim();
 const safeLogo=/^https:\/\/[^\s<>"']{1,490}$/i.test(logo)?logo:"";
 const customerHeading=merchant?
  '<div class="customer-shop-identity">'+
   '<a class="customer-shop-avatar" href="'+esc(sharedUiState.route("customer",routeState.slug,"home"))+'" aria-label="返回此店家首頁">'+(safeLogo?
    '<img src="'+esc(safeLogo)+'" alt="'+esc(title)+' 店家 LOGO" loading="eager" referrerpolicy="no-referrer">':
    '<span class="customer-shop-avatar-fallback" aria-hidden="true">'+esc(String(title||"店家").slice(0,2))+'</span>')+'</a>'+
   '<div class="customer-shop-title"><h1>'+esc(title)+'</h1></div></div>':
  '<div><h1>'+esc(title)+'</h1></div>';
 const poweredBy=merchant?'<div class="customer-platform-credit">預約及取號服務由 <a href="./home.html" aria-label="前往候位怪獸平台首頁"><span class="customer-platform-icon" aria-hidden="true"></span>候位怪獸</a> 提供</div>':"";
 return '<div class="toolbar'+(merchant?' customer-shop-toolbar':'')+'">'+customerHeading+'</div><div class="layout'+(routeState.view==="customer"?" customer-layout":"")+'"><aside>'+menu+'</aside><section class="content">'+body+poweredBy+'</section></div>'+staffQuickNav;
}

export function head(){
 // Each audience owns its own navigation. Do not mix headquarters, merchants and customers.
 const view=routeState.view;
 const links=view==="platform"?
  [["headquarters","總部管理"]]:
  view==="staff"?
   [["merchant","店家工作台"],["guide","操作說明"]]:
   [["browse","搜尋店家"],...(view==="customer"&&routeState.slug?[["customer","預約與取號"]]:[])];
 const destinations={
  headquarters:sharedUiState.route("platform",""),
  merchant:sharedUiState.route("staff",routeState.slug),
  guide:"./merchant-center.html",
  browse:"./directory.html?mode=search",
  customer:customerUrl(routeState.slug)||sharedUiState.route("customer",routeState.slug)
 };
 routeState.$("headlinks").innerHTML=links.map(([key,label])=>
  '<a href="'+esc(destinations[key])+'" class="'+((view==="platform"&&key==="headquarters")||(view==="staff"&&key==="merchant")||(view==="customer"&&key==="customer")?"active":"")+'">'+label+'</a>').join("");
 const brand=document.querySelector("header .brand");
 if(brand)brand.setAttribute("href","./home.html");
}

export function message(){return (feedbackState.err?'<div class="error" role="alert">'+esc(feedbackState.err)+'</div>':"")+(feedbackState.flash?'<div class="notice" role="status">'+esc(feedbackState.flash)+'</div>':"")}

export function renderHome(){
 return '<div class="hero"><h1>預約、取號、叫號一次完成</h1><p class="muted">從公開店家名單選擇服務，不需要另外建立店家帳號。</p></div>'+
 '<div class="grid3">'+
 '<a class="routecard" href="./directory.html?mode=search"><h2>搜尋店家</h2><p>尋找提供預約與取號的合作店家。</p><strong>開始搜尋 →</strong></a>'+
 '<a class="routecard" href="./directory.html?mode=queue"><h2>查看叫號</h2><p>掌握公開候位進度。</p><strong>查看候位 →</strong></a>'+
 '<a class="routecard" href="./my-records.html"><h2>我的跨店紀錄</h2><p>用同一個 LINE 帳號查看各店的預約、取號與訂餐紀錄。</p><strong>查看紀錄 →</strong></a></div>';
}

export function featureChecks(data={},prefix="feature"){
 return '<div class="grid">'+sharedUiState.features.map(f=>'<label class="checklist"><input type="checkbox" class="'+prefix+'" data-feature="'+f[0]+'" '+(data[f[0]]?"checked":"")+'> '+f[1]+'</label>').join("")+'</div>';
}

export function initializeSharedUi(){
sharedUiState.features=[["reservation","線上預約"],["queue","線上取號"]];
sharedUiState.bookingPath=new URL("./",location.href).pathname.replace(/\/saas\/$/,"/booking/");
sharedUiState.route=(v,s=routeState.slug,tab="")=>sharedUiState.bookingPath+"?view="+encodeURIComponent(v)+(s?"&merchant="+encodeURIComponent(s):"")+(v==="customer"&&tab?"&tab="+encodeURIComponent(tab):"");
sharedUiState.lastStaffChange=null;
sharedUiState.actionFeedbackTimer=null;
}
