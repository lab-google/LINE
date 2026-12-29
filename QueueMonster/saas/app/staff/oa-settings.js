import {lineState} from "../state/lineState.js";
import {routeState} from "../state/routeState.js";
import {box,btn,esc} from "../shared-ui.js";

const eyeIcon='<svg class="oa-eye-open" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>'+
 '<svg class="oa-eye-closed" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><path d="M3 3l18 18M10.6 5.1A11.9 11.9 0 0 1 12 5c6.4 0 10 7 10 7s-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/></svg>';

const developersConsole="https://developers.line.biz/console/";

function developerSettingLink(tab){
 return '<a class="oa-field-console-link" href="'+developersConsole+'" target="_blank" rel="noopener noreferrer">開啟 LINE Developers → '+esc(tab)+' ↗</a>';
}

function newCredentialField(label,id,placeholder,tab){
 return '<div class="oa-credential-field"><label for="'+id+'">'+esc(label)+'</label>'+
  '<div class="oa-credential-input"><input id="'+id+'" class="field" type="password" value=""'+
  ' autocomplete="new-password" placeholder="'+esc(placeholder)+'" spellcheck="false" autocapitalize="off">'+
  '<button type="button" class="oa-eye-btn" data-act="toggle-oa-visibility" data-target="'+id+
  '" aria-label="顯示新輸入的 '+esc(label)+'" aria-pressed="false" title="顯示／隱藏新輸入的憑證">'+eyeIcon+'</button></div>'+developerSettingLink(tab)+'</div>';
}

function textField(label,id,placeholder,value,tab){
 return '<div class="oa-credential-field"><label for="'+id+'">'+esc(label)+'</label>'+
  '<div class="oa-credential-input"><input id="'+id+'" class="field" type="text" value="'+esc(value||"")+'"'+
  ' autocomplete="off" placeholder="'+esc(placeholder)+'" spellcheck="false" autocapitalize="off"></div>'+developerSettingLink(tab)+'</div>';
}

function savedCredential(label,tab){
 // This is a purely decorative, unselectable mask. It is NOT an input and
 // does not contain or fetch the stored secret.
 return '<div class="oa-credential-field"><span class="oa-field-label">'+esc(label)+'</span>'+
   '<div class="oa-saved-credential" aria-label="'+esc(label)+' 已安全儲存，不能檢視或複製">'+
   '<span class="oa-mask-symbol" aria-hidden="true"></span><strong>已安全儲存</strong>'+
   '<span class="oa-mask-lock" aria-hidden="true">🔒</span></div>'+developerSettingLink(tab)+'</div>';
}

export function renderOaSettings({isManager}){
 const connected=!!lineState.lineConfig?.merchantOaConnected;
 const replacing=connected&&lineState.oaReplacing===true;
 const account=lineState.lineConfig?.botBasicId||"";
 const merchantLiffId=lineState.lineConfig?.merchantLiffId||"";
 const status='<div class="oa-status-row"><div><span class="oa-overline">MESSAGING API &amp; LIFF</span>'+
  '<h3>店家 LINE OA</h3><p class="oa-summary">把一次點餐或預約，變成長期顧客關係。顧客透過店家同一個 LINE Developers Provider 下的 LIFF 登入並加入好友後，即可由店家 LINE OA 接收預約、候位叫號與取餐狀態通知，也能直接在聊天室詢問店家。</p><p class="oa-summary">顧客需自行同意加入好友，系統不會強制自動加好友。</p></div>'+
  '<span class="oa-connection-chip '+(connected?'is-connected':'is-unbound')+'">'+
  (connected?'已連接':'尚未連接')+'</span></div>';
 const liffWarning=connected&&!merchantLiffId?
  '<p class="oa-unbound-help" role="alert">⚠️ 尚未設定同 Provider 的 LIFF ID：顧客登入與店家 OA 若屬不同 Provider，LINE 推播將無法送達。請點下方「更換憑證」補填 LIFF ID。</p>':'';
 const accountInfo=connected?
  '<div class="oa-account-info"><span>已綁定帳號</span><strong>'+esc(account||"LINE 官方帳號")+'</strong></div>'+
  (merchantLiffId?'<div class="oa-account-info"><span>已綁定 LIFF ID</span><strong>'+esc(merchantLiffId)+'</strong></div>':'')+liffWarning:
  '<p class="oa-unbound-help">請填寫兩項 LINE Messaging API 憑證，以及<strong>同一 LINE Developers Provider</strong> 下建立的 LIFF ID，完成綁定。</p>';
 let setup='';
 if(isManager){
  const showForm=!connected||replacing;
  setup='<div class="oa-step-title"><strong>Messaging API 憑證與 LIFF ID</strong>'+
   '<span>'+(showForm?(replacing?'輸入新憑證以覆蓋現有設定':'從 LINE Developers 同一個 Provider 取得'):'已儲存，可隨時更換或解除綁定')+'</span></div>'+
   '<p class="oa-console-hint">請到 <a href="'+developersConsole+'" target="_blank" rel="noopener noreferrer">LINE Developers Console ↗</a>，確認 Messaging API 與 LINE Login（LIFF）頻道位於<strong>同一個 Provider</strong> 下，再取得下列三項設定。</p>'+ 
   '<div class="oa-credential-grid">'+
    (showForm?
      newCredentialField("Channel access token (long-lived)","own-oa-token","Messaging API → Issue","Messaging API → Channel access token")+
      newCredentialField("Channel secret","own-oa-secret","Basic settings → Channel secret","Basic settings → Channel secret")+
      textField("LIFF ID（同 Provider 的 LINE Login 頻道）","own-oa-liff","例如：2001234567-AbCdEfGh",merchantLiffId,"LINE Login → LIFF"):
      savedCredential("Channel access token (long-lived)","Messaging API → Channel access token")+
      savedCredential("Channel secret","Basic settings → Channel secret"))+
   '</div>'+
   (!showForm?'<p class="oa-safety-note">基於安全考量，已儲存的 Token 與 Secret 不會載入網頁，也無法檢視或複製。</p>':'')+
   '<div class="oa-settings-actions">'+
    (showForm?
      btn(replacing?"儲存新憑證並重新驗證":"驗證並連接 LINE OA","connect-own-oa","primary")+
      (replacing?btn("取消更換","cancel-replace-own-oa","outline"):""):
      btn("更換憑證","replace-own-oa","outline")+
      btn("解除綁定 LINE OA","disconnect-own-oa","danger"))+
   '</div>';
 }else{
  setup='<p class="oa-read-only">僅店家管理者可管理 LINE OA 憑證。</p>';
 }
 const footer='<div class="oa-guide-link"><a href="./merchant-center.html#mode-own" target="_blank" rel="noopener noreferrer">查看 LINE OA 串接教學 ↗</a>'+
  '<span>已儲存的 Token 與 Secret 不會在網頁上顯示或提供複製。</span></div>';
 return box("LINE 官方帳號串接",'<div class="oa-settings">'+status+accountInfo+setup+footer+'</div>');
}
