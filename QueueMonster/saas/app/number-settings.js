
import {box,btn,esc,field} from "./shared-ui.js";

export function numberSettingsPanel(kind,t,isManager){
 const booking=kind==="booking",label=booking?"預約":"叫號";
 const prefix=booking?(t.booking_prefix||""):(t.queue_prefix||"");
 const raw=booking?t.booking_last_number:t.queue_last_number;
 const last=typeof raw==="number"?raw:typeof raw==="string"&&/^\d+$/.test(raw)?Number(raw):null;
 const limit=9999999,known=Number.isSafeInteger(last)&&last>=0&&last<=limit;
 const trial=!booking&&!!t.preview_queue_round,format=n=>prefix+(trial?String(n).padStart(3,"0"):n);
 const current=known&&last>0?format(last):"—";
 const next=!known?"目前無法確認流水號，請重新讀取設定。":last===limit?
  "流水號已達上限，請由管理員重置後再發號。":last===0?
  "尚未發號，第一筆為 "+format(1)+"。":"下一筆號碼："+format(last+1)+"。";
 return box(label+"編號設定",
  '<p class="muted">預約與叫號各自獨立編號，流水號 1～9999999。'+(trial?"試用顯示至少三位數。":"不補零。")+'僅管理員手動重置後從 1 開始。</p>'+
  '<div class="grid"><div>'+field("編號前綴（最多 3 字，可留空）","prefix-"+kind,prefix,"text",'autocomplete="off"'+(isManager?"":' readonly'))+
  '</div><div><label>目前流水號</label><div class="serial-value">'+esc(current)+'</div><p class="small">'+esc(next)+'重置後新資料從 '+esc(format(1))+' 開始，歷史紀錄與原號碼不變。</p></div></div>'+
  (isManager?'<div class="staff-actionbar">'+btn("儲存"+label+"前綴","save-number-prefix","primary",'data-kind="'+kind+'"')+
   btn("重置"+label+"編號","reset-serial","outline",'data-kind="'+kind+'"')+'</div>':
   '<p class="small">僅企業管理員可修改編號設定。</p>'));
}
