import {authState} from "../state/authState.js";
import {routeState} from "../state/routeState.js";
import {bookingState} from "../state/bookingState.js";
import {pickupOptionsText} from "../pickup-upgrades.js";

import {serviceUnitsState} from "../state/serviceUnitsState.js";

import {staffState} from "../state/staffState.js";

import {box,btn,esc,field,menuModeSelect,menuPrice} from "../shared-ui.js";

export function serviceRuleResourceOptions(assignedId){
 const defaultIds=new Set((serviceUnitsState.unitConfig?.units||[]).filter(u=>u.is_default).map(u=>u.id));
 const options=(staffState.staff?.resourceContext?.resources||[])
   .filter(x=>x.id===assignedId||(!defaultIds.has(x.id)&&x.active));
 return '<option value="">不指定</option>'+options.map(x=>'<option value="'+esc(x.id)+'" '+
   (x.id===assignedId?'selected ':'')+(x.active?'':'disabled')+'>'+esc(x.name)+(x.active?'':'（已停用）')+'</option>').join('')+
   (assignedId&&!options.some(x=>x.id===assignedId)?
    '<option value="'+esc(assignedId)+'" selected disabled>目前資源資料未載入</option>':'');
}

export function renderStaffMenu({t,isManager,html}){
  const items=staffState.staff.menu_items||[],selected=items.find(x=>x.id===bookingState.editingMenuItemId)||null;
  const saved=bookingState.menuEditDraft;
  const draft=saved&&saved.actor===authState.session?.user?.id&&saved.merchant===routeState.slug&&saved.itemId===(selected?.id||null)?saved:null;
  const kind=draft?.kind||selected?.kind||"MENU",isCustomKind=!["MENU","SERVICE"].includes(kind);
  html+=box("預約／抽號選擇規則",
   '<p class="muted">預約與現場取號可分別設定；必填時顧客要先選好至少一項餐點或服務，才可以送出。</p>'+
   '<div class="grid"><div><label for="menu-book-mode">線上預約</label>'+menuModeSelect("menu-book-mode",t.menu_booking_mode||"DISABLED")+
   '</div><div><label for="menu-queue-mode">現場取號</label>'+menuModeSelect("menu-queue-mode",t.menu_queue_mode||"DISABLED")+'</div></div>'+
   (isManager?'<div class="staff-actionbar">'+btn("儲存選擇規則","save-menu-modes","primary")+'</div>':'<p class="small">僅管理員可修改設定。</p>'))+
   box("菜單／服務項目（"+items.length+" 項）",
    '<p class="muted">可設定共用餐點／服務、價格與排序；線上點餐可獨立設定開放或暫時售完，不影響預約／取號選擇規則，舊訂單保留當時價格。</p>'+
    (items.length?'<div class="scroll"><table class="rows"><thead><tr><th>類型</th><th>名稱與說明</th><th>價格</th><th>上架狀態</th><th>線上點餐</th><th>操作</th></tr></thead><tbody>'+
      items.map(item=>'<tr><td>'+esc(item.kind==="MENU"?"餐點":item.kind==="SERVICE"?"服務":item.kind)+'</td><td><strong>'+esc(item.name)+'</strong>'+
       (item.description?'<div class="small">'+esc(item.description)+'</div>':'')+'</td>'+
       '<td>'+esc(menuPrice(item)||"未設定")+'</td><td>'+esc(item.active?"上架中":"已下架")+'</td><td>'+
  (item.kind==="SERVICE"?"非餐點":!item.pickup_enabled?"未開放訂餐":item.pickup_sold_out?"暫時售完":"可訂餐")+'</td><td>'+
       (isManager?btn(selected?.id===item.id?"編輯中":"編輯","menu-edit",selected?.id===item.id?"primary":"outline",'data-id="'+esc(item.id)+'"')+' '+
        btn(item.active?"下架":"重新上架","menu-toggle","secondary",'data-id="'+esc(item.id)+'"')+
 (item.kind!=="SERVICE"?'<div class="staff-actionbar">'+
 btn(item.pickup_enabled?"關閉訂餐":"開放訂餐","pickup-menu-enabled","outline",'data-id="'+esc(item.id)+'"')+
 btn(item.pickup_sold_out?"恢復供應":"暫時售完","pickup-menu-sold-out","outline",'data-id="'+esc(item.id)+'"')+'</div>':""):'—')+
       '</td></tr>').join("")+'</tbody></table></div>':'<p class="muted">尚未建立餐點或服務。</p>'))+
   (isManager?'<div id="menu-edit-panel" tabindex="-1" aria-label="餐點與服務編輯表單">'+box(selected?"修改餐點／服務："+esc(selected.name):"新增餐點／服務",
    '<div class="grid"><div><label for="menu-kind">類型</label><select class="field" id="menu-kind">'+
    [["MENU","餐點"],["SERVICE","服務"],["__CUSTOM__","自行輸入"]].map(([v,label])=>'<option value="'+v+'" '+((isCustomKind?"__CUSTOM__":kind)===v?"selected":"")+'>'+label+'</option>').join("")+
    '</select><div id="menu-custom-kind-wrap" '+(isCustomKind?'':'hidden')+'>'+field("自行輸入類型","menu-custom-kind",isCustomKind?(draft?.customKind??kind):"","text",'maxlength="30" placeholder="例如：課程、活動、商品"'+(isCustomKind?'':' disabled'))+'</div>'+field("名稱","menu-name",(draft?.name??selected?.name??""))+
    field("價格（NT$，可留空）","menu-price",draft?.price??selected?.price??"","number",'min="0" step="0.01"')+'</div>'+
    '<div>'+field("說明（選填）","menu-description",draft?.description??selected?.description??"")+
    field("排序（數字越小越前面）","menu-order",draft?.order??selected?.sort_order??0,"number",'min="-9999" max="9999"')+
    '<label class="checklist"><input type="checkbox" id="menu-active" '+((draft?.active??selected?.active)===false?"":"checked")+'> 開放顧客選擇</label></div></div>'+
    (draft?.uncertain?'<p class="alert" role="alert">無法確認是否已儲存。請先重新整理並查看菜單，避免新增重複項目。</p>':"")+
    '<div class="staff-actionbar">'+btn(selected?"儲存修改":"新增項目","menu-save","primary",draft?.uncertain?"disabled":"")+
     (selected?btn("取消編輯","menu-edit-clear","outline"):"")+'</div>')+'</div>':"");
   if(isManager&&selected&&selected.kind!=="SERVICE"){
     html+=box("此餐點的規格與每日限量",
       '<p class="small">每行一組規格，選項用「、」分開。名稱後加 * 表示必選，+ 表示可複選。例：甜度*：正常=0、半糖=0；加料+：珍珠=10、椰果=10。送出訂單時會重新確認加價金額。</p>'+
       '<label for="pickup-extras-text">商品規格設定（可留空）</label>'+
       '<textarea id="pickup-extras-text" class="field" rows="5" placeholder="甜度*：正常=0、半糖=0、無糖=0&#10;加料+：珍珠=10、布丁=15">'+
       esc(pickupOptionsText(selected.pickup_options||[]))+'</textarea>'+
       field("每日可販售份數（留空不限量，0 為售完）","pickup-extras-stock",
         selected.pickup_daily_limit??"","number",'min="0" max="100000" placeholder="不限量"')+
       '<p class="small">每日限量依台灣時間的「取餐日期」計算，取消訂單會釋放名額；同時下單也會檢查剩餘數量。</p>'+
       '<div class="staff-actionbar">'+btn("儲存規格與庫存","pickup-extras-save","primary",'data-id="'+esc(selected.id)+'"')+'</div>');
   }
   const defaultUnitIds=new Set((serviceUnitsState.unitConfig?.units||[]).filter(u=>u.is_default).map(u=>u.id));
   const resources=(staffState.staff.resourceContext?.resources||[]).filter(u=>!defaultUnitIds.has(u.id)),rules=staffState.staff.resourceContext?.service_rules||[];
  const services=items.filter(x=>x.kind!=="MENU");
  const firstService=services[0],firstRule=rules.find(x=>x.item_id===firstService?.id);
  html+=(serviceUnitsState.unitEnabled()?"":box("預約資源（員工／房間／設備）",
   '<p class="small">同一資源在服務時長＋緩衝時間內不可重複預約；停用資源不會改變既有預約。</p>'+
   (resources.length?'<div class="scroll"><table class="rows"><thead><tr><th>類型</th><th>名稱</th><th>狀態</th><th>操作</th></tr></thead><tbody>'+
     resources.map(x=>'<tr><td>'+esc(({STAFF:"員工",ROOM:"房間",EQUIPMENT:"設備"})[x.kind]||x.kind)+'</td><td>'+esc(x.name)+'</td><td>'+esc(x.active?"啟用":"停用")+'</td><td>'+
        (isManager?btn(x.active?"停用":"啟用","resource-toggle","outline",'data-id="'+esc(x.id)+'" data-resource-active="'+esc(x.active)+'"'):"—")+'</td></tr>').join("")+
     '</tbody></table></div>':'<p class="small">尚未建立資源；可以先建立服務項目，之後再指派員工或房間。</p>')+
   (isManager?'<div class="grid"><div>'+field("資源名稱","resource-name","")+'</div><div><label for="resource-kind">類型</label><select class="field" id="resource-kind">'+
      [["STAFF","員工"],["ROOM","房間"],["EQUIPMENT","設備"]].map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join("")+
      '</select></div></div>'+btn("新增資源","resource-save","primary"):"")))+
    (services.length?box("服務時長與緩衝（預約資源排程）",
     '<p class="small">'+(serviceUnitsState.unitEnabled()?'服務窗口與場次請到「設定 → 營業排程」管理。':'可指定每項服務的時間及一個員工／房間／設備。')+'服務時間與緩衝仍沿用既有預約資源排程。</p>'+
     (services.length?'<div class="scroll"><table class="rows"><thead><tr><th>服務</th><th>分鐘＋緩衝</th><th>指定資源</th></tr></thead><tbody>'+
       services.map(x=>{const rule=rules.find(z=>z.item_id===x.id);const res=(staffState.staff.resourceContext?.resources||[]).find(z=>z.id===rule?.resource_id);
         return '<tr><td>'+esc(x.name)+'</td><td>'+esc(rule?rule.duration_minutes+" + "+rule.buffer_minutes:"預設時段 "+t.slot_minutes+" + 0")+'</td><td>'+esc(res?(res.name+(res.active?"":"（已停用）")):rule?.resource_id?"目前資源資料未載入":"未指派")+'</td></tr>'}).join("")+
       '</tbody></table></div>':'<p class="small">請先在上方新增「服務」項目，再設定專屬時長。</p>')+
     (isManager&&services.length?
       '<div class="grid"><div><label for="rule-service">選擇服務</label><select id="rule-service" class="field">'+
        services.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join("")+'</select>'+
        field("服務時間（分鐘）","rule-duration",firstRule?.duration_minutes??t.slot_minutes,"number",'min="5" max="480"')+
        field("緩衝時間（分鐘）","rule-buffer",firstRule?.buffer_minutes??0,"number",'min="0" max="120"')+
        '</div><div><label for="rule-resource">指定服務資源</label><select id="rule-resource" class="field">'+serviceRuleResourceOptions(firstRule?.resource_id)+
        '</select><label class="checklist"><input type="checkbox" id="rule-show-duration" '+(firstRule?.show_duration_to_customer===false?"":"checked")+'>可向顧客顯示服務時長</label></div></div>'+
        '<div class="staff-actionbar">'+btn("儲存服務排程","service-rule-save","primary")+'</div>':"")):"");

return html;
}
