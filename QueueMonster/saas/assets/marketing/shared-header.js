import {renderPublicHeader} from './header-template.mjs';
/* Role-aware header for QueueMonster public pages; merchant and customer share one platform. */
(()=>{
 const mount=document.getElementById("marketing-header");if(!mount)return;
 const page=location.pathname.split("/").pop()==="pro"?"pro.html":location.pathname.split("/").pop();
 const params=new URLSearchParams(location.search);
 const merchantPages=new Set(["pro.html","home.html","for-merchants.html","merchant.html","merchant-center.html","merchant-register.html","platform-login.html"]);
 const merchant=merchantPages.has(page)||
   (page==="demo.html"&&params.get("role")!=="customer")||
   ((page===""||page==="index.html")&&(["staff","platform"].includes(params.getAll("view").at(-1))||(location.hostname==="queue.monsterport.com"&&!params.has("view")&&!params.has("merchant"))));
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
 const link=arr=>arr.map(([label,url,active])=>'<a href="'+url+'"'+(active&&active===page?' aria-current="page"':'')+'>'+label+'</a>').join("");
 // Fixed public pages already contain their complete header in the delivered HTML.
 if(!mount.querySelector(".qm-public-header"))mount.innerHTML=renderPublicHeader(page,merchant);
 const menu=mount.querySelector(".qm-public-mobile");
 menu.querySelector(".qm-public-close").addEventListener("click",()=>{menu.open=false;menu.querySelector("summary").focus()});
 menu.addEventListener("click",event=>{if(event.target.closest("a"))menu.open=false});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&menu.open){menu.open=false;menu.querySelector("summary").focus()}});
 document.addEventListener("pointerdown",e=>{if(menu.open&&!menu.contains(e.target))menu.open=false});
 // DEMO role changes must update this shared navigation without remounting
 // the auth node or clearing the user's existing login state.
 window.addEventListener("qm:demo-mode-change",event=>{
  if(page!=="demo.html")return;
  const asMerchant=event.detail?.role!=="customer";
  const header=mount.querySelector(".qm-public-header");
  const currentItems=asMerchant?merchantItems:customerItems;
  const currentMenu=asMerchant?[...currentItems,["免費建立店家","./merchant-register.html?mode=signup","merchant-register.html"]]:currentItems;
  const currentQuick=asMerchant?
   [["免費體驗","./home.html#features",""],["建立店家","./merchant-register.html?mode=signup",""]]:
   [["搜尋店家","./directory.html?mode=search",""],["我的紀錄","./my-records.html",""]];
  const roleText=asMerchant?"店家版":"顧客版";
  header.dataset.headerRole=asMerchant?"merchant":"customer";
  const brand=header.querySelector(".qm-public-logo");
  brand.href="./home.html";
  brand.setAttribute("aria-label","候位怪獸"+roleText+"首頁");
  brand.querySelector(".qm-public-role").textContent=roleText;
  const nav=header.querySelector(".qm-public-nav");
  nav.setAttribute("aria-label",roleText+"導覽");
  nav.innerHTML='<span>'+link(currentItems.slice(0,4))+'</span><span class="qm-public-extra">'+link(currentItems.slice(4))+'</span>';
  header.querySelector(".qm-public-quicklinks").innerHTML=link(currentQuick);
  header.querySelector(".qm-public-menu nav").innerHTML=link(currentMenu);
  let cta=header.querySelector(".qm-header-cta");
  if(asMerchant&&!cta){
   cta=document.createElement("a");
   cta.href="./merchant-register.html?mode=signup";
   cta.className="qm-header-cta";
   cta.textContent="免費建立店家";
   header.querySelector(".qm-public-mobile").before(cta);
  }else if(!asMerchant&&cta)cta.remove();
 });

})();
