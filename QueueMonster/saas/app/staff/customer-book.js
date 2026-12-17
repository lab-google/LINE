import {authState} from "../state/authState.js";
import {routeState} from "../state/routeState.js";
import {staffState} from "../state/staffState.js";
import {authReady,btn,esc,field} from "../shared-ui.js";

const customerBookPageSize=40;
const customerBookManagerRoles=["OWNER","MANAGER","PLATFORM"];
let customerBookPageScope="",customerBookPage=1;
let customerBookRead=null;
let draftScope="",customerFlagDrafts=new Map();

function customerBookScope(){
 const slug=routeState.slug,role=staffState.staff?.role;
 if(routeState.view!=="staff"||staffState.staffTab!=="customers"||!authReady()||
    !slug||staffState.staff?.tenant?.slug!==slug||!customerBookManagerRoles.includes(role))return "";
 return JSON.stringify([slug,authState.session.user.id,role]);
}

export function currentStaffCustomerBookRows(){
 const scope=customerBookScope();
 return scope&&customerBookRead?.scope===scope&&customerBookRead.status==="ready"?customerBookRead.rows:[];
}

export function invalidateStaffCustomerBookRead(){
 customerBookRead=null;draftScope="";customerFlagDrafts.clear();
}

function staffCustomerFlagDrafts(){
 const scope=customerBookScope();
 if(draftScope!==scope){draftScope=scope;customerFlagDrafts.clear();}
 return scope?customerFlagDrafts:null;
}

export function rememberStaffCustomerFlagDraft(){
 const drafts=staffCustomerFlagDrafts();
 const id=staffState.customerFlagSelected;
 if(!drafts||!currentStaffCustomerBookRows().some(row=>row.id===id))return null;
 const notes=routeState.$("customer-flag-notes"),tags=routeState.$("customer-flag-tags");
 const blacklisted=routeState.$("customer-flag-blacklisted"),block=routeState.$("customer-flag-block");
 if(!notes||!tags||!blacklisted||!block)return null;
 const draft={scope:draftScope,read:customerBookRead,id,notes:notes.value,tags:tags.value,blacklisted:blacklisted.checked,block:block.checked};
 drafts.set(id,draft);return draft;
}

export function acknowledgeStaffCustomerFlagDraft(draft){
 const drafts=staffCustomerFlagDrafts();
 if(!drafts||draftScope!==draft.scope||customerBookRead!==draft.read)return "stale";
 if(drafts.get(draft.id)!==draft)return "newer-draft";
 drafts.delete(draft.id);
 return staffState.customerFlagSelected===draft.id?"saved":"stale";
}

export async function refreshStaffCustomerBook(read,paint){
 const scope=customerBookScope();
 if(!scope)return;
 const request=customerBookRead={scope,status:"loading",rows:[]};
 const current=()=>customerBookRead===request&&customerBookScope()===scope;
 paint();
 try{
  const rows=await read("so_staff_customer_book",{p_slug:routeState.slug});
  if(!Array.isArray(rows))throw Error("Invalid customer book receipt");
  if(!current())return;
  const ids=new Set();
  for(const row of rows){
   if(typeof row?.id!=="string"||!row.id.trim()||ids.has(row.id)||
      (row.tags!=null&&!Array.isArray(row.tags)))
    throw Error("Invalid customer book row");
   ids.add(row.id);
  }
  request.rows=rows;request.status="ready";
 }catch{
  if(!current())return;
  request.status="error";
 }
 paint();
}

function currentCustomerBookPage(rows){
 const merchant=customerBookScope();
 if(customerBookPageScope!==merchant){customerBookPageScope=merchant;customerBookPage=1;}
 const pages=Math.max(1,Math.ceil(rows.length/customerBookPageSize));
 customerBookPage=Math.min(customerBookPage,pages);
 return pages;
}

function renderCustomerBookRows(rows){
 const pages=currentCustomerBookPage(rows),start=(customerBookPage-1)*customerBookPageSize;
 const table=rows.slice(start,start+customerBookPageSize).map(x=>{
   const name=esc(x.name||"LINE 顧客");
   return '<tr><td>'+name+'</td><td><a class="customer-history-link" href="#customer-history" data-customer-history-id="'+
     esc(x.id)+'" aria-label="查看 '+name+' 的所有歷史預約">'+esc(x.bookings)+' 筆</a></td><td>'+
     esc(x.orders||0)+'</td><td>NT$ '+esc(Number(x.order_amount||0).toLocaleString("zh-TW"))+
     '</td><td>'+esc(x.no_shows)+'</td><td>'+esc(x.block_new_bookings?"禁止新預約":x.blacklisted?"觀察名單":"正常")+'</td></tr>';
 }).join("");
 return '<p class="small" id="customer-book-range" tabindex="-1">已載入 '+esc(rows.length)+' 位顧客，目前顯示第 '+
  esc(start+1)+'～'+esc(Math.min(start+customerBookPageSize,rows.length))+' 位（'+esc(customerBookPage)+' / '+esc(pages)+' 頁）。</p>'+
  (pages>1?'<div class="staff-actionbar" role="group" aria-label="顧客簿分頁">'+
   btn("上一頁顧客","customer-book-prev","outline",customerBookPage<=1?"disabled":"")+
   btn("下一頁顧客","customer-book-next","outline",customerBookPage>=pages?"disabled":"")+'</div>':"")+
  '<div class="scroll"><table class="rows"><tr><th>顧客</th><th>歷史預約</th><th>有效訂單</th><th>訂餐金額</th><th>未到店</th><th>狀態</th></tr>'+table+'</table></div>';
}

export function renderStaffCustomerBook(){
 const receipt=customerBookRead?.scope===customerBookScope()?customerBookRead:null;
 if(receipt?.status==="error")return '<p class="alert" role="alert">暫時無法讀取顧客簿，請重新讀取。</p>'+
   '<div class="staff-actionbar">'+btn("重新讀取顧客簿","reload-staff-customer-book","outline")+'</div>';
 if(receipt?.status!=="ready")return '<p class="muted" role="status">正在讀取顧客簿…</p>';
 const rows=receipt.rows;
 if(!rows.length)return '<p class="muted">本店目前沒有預約或訂餐顧客資料。</p>';
 const selected=rows.find(x=>x.id===staffState.customerFlagSelected)||rows[0];
 staffState.customerFlagSelected=selected.id;
 const draft=staffCustomerFlagDrafts()?.get(selected.id);
 return '<div id="staff-customer-book-table">'+renderCustomerBookRows(rows)+'</div>'+
  '<label for="customer-flag-picker">選擇顧客</label><select id="customer-flag-picker" class="field">'+
   rows.map(x=>'<option value="'+esc(x.id)+'" '+(selected.id===x.id?"selected":"")+'>'+esc(x.name||"LINE 顧客")+' · '+esc(x.bookings)+' 筆預約'+(Number(x.no_shows)>0?" · 未到 "+esc(x.no_shows)+" 次":"")+'</option>').join("")+'</select>'+
  field("顧客標籤（逗號分隔，最多 10 個）","customer-flag-tags",(draft?.tags??(selected.tags||[]).join("、")))+
  '<label for="customer-flag-notes">服務備註（僅店家可看）</label><textarea class="field" id="customer-flag-notes" rows="3" maxlength="2000">'+esc(draft?.notes??selected.notes??"")+'</textarea>'+
  '<label class="checklist"><input id="customer-flag-blacklisted" type="checkbox" '+((draft?.blacklisted??selected.blacklisted)?"checked":"")+'>標記黑名單／未到店警示</label>'+
  '<label class="checklist"><input id="customer-flag-block" type="checkbox" '+((draft?.block??selected.block_new_bookings)?"checked":"")+'>禁止此顧客建立新的預約</label>'+
  '<div class="staff-actionbar">'+btn("儲存顧客標籤與限制","save-customer-flags","primary")+'</div>';
}

export function turnCustomerBookPage(action){
 if(!["customer-book-prev","customer-book-next"].includes(action))return false;
 const panel=document.getElementById("staff-customer-book-table");
 const rows=currentStaffCustomerBookRows();
 if(!panel||!rows.length)return true;
 const pages=currentCustomerBookPage(rows),target=customerBookPage+(action==="customer-book-next"?1:-1);
 if(target<1||target>pages)return true;
 customerBookPage=target;
 // Replace only rows and pagination; pending customer flag and notes inputs stay in place.
 panel.innerHTML=renderCustomerBookRows(rows);
 document.getElementById("customer-book-range")?.focus({preventScroll:true});
 return true;
}
