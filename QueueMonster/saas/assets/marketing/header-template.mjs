// Shared template, used at build time and for genuinely dynamic portal roles.
export function renderPublicHeader(page,merchant){
 const merchantItems=[
   ["功能體驗","./home.html#features",""],
   ["進階功能","./pro.html","pro.html"],
   ["操作教學","./merchant-center.html","merchant-center.html"],
   ["找店家","./customer.html","customer.html"]
 ];
 const customerItems=[
   ["找店家","./customer.html","customer.html"],
   ["我的紀錄","./my-records.html","my-records.html"],
   ["店家版","./home.html",""]
 ];
 const items=merchant?merchantItems:customerItems;
 const menuItems=merchant?[...items,["免費建立店家","./merchant-register.html?mode=signup","merchant-register.html"]]:items;
 const quick=merchant?[]:[["找店家","./customer.html",""],["我的紀錄","./my-records.html",""]];
 const link=arr=>arr.map(([label,url,active])=>'<a href="'+url+'"'+(active&&active===page?' aria-current="page"':'')+'>'+label+'</a>').join("");
 const headerRole=merchant?"店家版":"顧客版";
 return '<header class="qm-public-header'+(page==="home.html"?' site-head':'')+'" data-header-role="'+(merchant?"merchant":"customer")+'"><div class="qm-public-inner">'+
  '<a href="'+"./home.html"+'" class="qm-public-logo" aria-label="候位怪獸'+headerRole+'首頁"><img src="./monster-mascot.svg" alt="" width="60" height="60"><b>候位怪獸</b><small class="qm-public-role" aria-hidden="true">'+headerRole+'</small></a>'+
  '<nav class="qm-public-nav" aria-label="'+headerRole+'導覽"><span>'+link(items.slice(0,4))+'</span><span class="qm-public-extra">'+link(items.slice(4))+'</span></nav>'+
  '<nav class="qm-public-quicklinks" aria-label="快速操作">'+link(quick)+'</nav>'+
  '<div id="site-auth-root" class="site-auth-slot qm-public-auth" aria-label="使用者登入狀態"><span class="site-auth-name" role="status">正在確認登入狀態</span></div>'+
  (merchant&&page!=="home.html"&&page!=="merchant-register.html"?'<a href="./merchant-register.html?mode=signup" class="qm-header-cta">免費建立店家</a>':'')+
  '<details class="qm-public-mobile"><summary>選單 <span aria-hidden="true">⌄</span></summary><div class="qm-public-menu"><button type="button" class="qm-public-close">關閉 ×</button><nav aria-label="'+headerRole+'手機選單">'+link(menuItems)+'</nav></div></details>'+
 '</div></header>';
}
