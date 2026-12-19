export function trialContactBooking(bookings,{customerTab,detailKind,detailId},id){
 if(!id||customerTab!=="detail"||detailKind!=="reservation"||detailId!==id)return null;
 return bookings.find(b=>b.id===id&&b.own&&!b.deleted_at&&b.status==="CONFIRMED")||null;
}
export function trialContactFields(rawName,rawPhone,normalize){
 const name=typeof rawName==="string"?rawName.trim():"";
 const phone=typeof rawPhone==="string"?normalize(rawPhone):"";
 return name&&name.length<=80&&!/[\r\n\u0000-\u001f]/.test(name)&&/^09\d{8}$/.test(phone)?{name,phone}:null;
}
export function trialContactChanged(booking,fields){
 return !!booking&&!!fields&&(booking.name!==fields.name||booking.phone!==fields.phone);
}
export function createTrialContactEditor(send){
 const dialog=document.createElement("dialog");
 dialog.className="trial-contact-dialog receipt-card";dialog.setAttribute("aria-labelledby","trial-contact-title");
 dialog.innerHTML='<h2 id="trial-contact-title">修改預約聯絡資料</h2><p data-reference></p>'+
  '<form autocomplete="off"><label for="trial-contact-name">預約姓名</label><input class="field" id="trial-contact-name" maxlength="80">'+
  '<label for="trial-contact-phone">聯絡手機</label><input class="field" id="trial-contact-phone" type="tel">'+
  '<p class="small">只更新試用預約的聯絡資料，不會發送 LINE。</p>'+
  '<p data-error class="alert" role="alert" hidden></p><p data-status class="notice" role="status" hidden></p><div class="receipt-actions">'+
  '<button class="btn primary" type="submit">儲存修改</button><button class="btn outline" type="button">取消</button></div></form>';
 document.body.append(dialog);
 const name=dialog.querySelector("#trial-contact-name"),phone=dialog.querySelector("#trial-contact-phone"),
  save=dialog.querySelector('[type="submit"]'),cancel=dialog.querySelector('[type="button"]'),error=dialog.querySelector("[data-error]"),status=dialog.querySelector("[data-status]");
 let target="",request="";
 const busy=value=>{save.disabled=cancel.disabled=name.readOnly=phone.readOnly=value};
 const showMessage=(node,message)=>{node.hidden=!message;node.textContent=message};
 const clearMessages=()=>{showMessage(error,"");showMessage(status,"")};
 dialog.querySelector("form").addEventListener("input",()=>showMessage(status,""));
 const close=()=>{
  if(!dialog.open)return;
  const opener=target;dialog.close();request=target="";busy(false);clearMessages();
  if(opener)document.querySelector('[data-act="edit-book-contact"][data-id="'+CSS.escape(opener)+'"]:not(:disabled)')?.focus();
 };
 cancel.addEventListener("click",close);
 dialog.addEventListener("cancel",ev=>{ev.preventDefault();if(!request)close()});
 dialog.querySelector("form").addEventListener("submit",ev=>{
  ev.preventDefault();if(request||!target)return;
  request=crypto.randomUUID();busy(true);clearMessages();
  send({act:"edit-booking-contact",request,id:target,name:name.value,phone:phone.value});
 });
 return {
  open(booking){
   if(dialog.open)return;
   target=booking.id;
   dialog.querySelector("[data-reference]").textContent="預約 "+booking.number;
   name.value=booking.name||"";phone.value=booking.phone||"";
   dialog.showModal();name.focus();
  },
  close,
  reconcile(isEligible,result){
   if(!dialog.open)return;
   if(!isEligible(target)){close();return}
   if(!request||result?.request!==request||result?.id!==target)return;
   if(!result.error&&!result.unchanged){close();return}
   request="";busy(false);
   if(result.unchanged)showMessage(status,"姓名與手機和原資料相同，沒有儲存變更。");
   else{showMessage(error,result.error);phone.focus()}
  }
 };
}
