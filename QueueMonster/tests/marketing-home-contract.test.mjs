import test from "node:test";
import {readFileSync as rawReadFileSync} from "node:fs";
import assert from "node:assert/strict";
import {readFileSync} from "./helpers/source-fs.mjs";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {runInNewContext} from "node:vm";
import {spawnSync} from "node:child_process";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=(relative)=>readFileSync(path.join(root,relative),"utf8");
const landing=read("saas/home.html");
const app=read("saas/index.html");
const directory=read("saas/directory.html");
const build=read("../.github/scripts/build-line-saas.mjs");
const publish=read("../.github/workflows/line-saas-pages.yml");

test("merchant homepage is versioned and published only through the test Pages workflow",()=>{
 const css=read("saas/assets/marketing/dual-portals.css");
 assert.match(landing,/<meta name="line-saas-build" content="__LINE_SAAS_BUILD__">/);
 assert.match(landing,/version-watch\.js\?build=__LINE_SAAS_BUILD__/);
 assert.match(rawReadFileSync(path.join(root,"saas/home.html"),"utf8"),/dual-portals\.css\?build=__LINE_SAAS_BUILD__/);
 assert.match(build,/"home\.html"/);
 assert.match(publish,/branches: \[main\]/);
 assert.match(publish,/for product in booking saas/);
 assert.match(publish,/git -C "\$pubdir" add -- booking\/ saas\//);
 assert.match(landing,/<meta name="viewport"/);
 assert.match(css,/@media\(max-width:700px\)/);
 assert.match(read("saas/assets/home/page.css"),/prefers-reduced-motion/);
});

test("store-first homepage offers signup and demo while retaining a secondary customer entrance",()=>{
 for(const href of ["./merchant-register.html?mode=signup","#features","./customer.html","./privacy.html","./terms.html"]){
  assert.ok(landing.includes('href="'+href+'"'),"Missing homepage link: "+href);
 }
 assert.match(landing,/把時間留給生意，<br><em>把雜事留給候位怪獸。<\/em>/);
 assert.match(landing,/現場與線上即時同步叫號/);
 assert.match(landing,/店員一鍵叫號/);
 assert.doesNotMatch(landing,/href="[^"]*(?:platform-login|view=staff|view=platform)/);
 assert.doesNotMatch(rawReadFileSync(path.join(root,"saas/directory.html"),"utf8"),/href="[^"]*(?:merchant-register|platform-login|view=staff|view=platform)/);
 assert.match(landing,/非 LINE 官方產品/);
});

test("bare booking or legacy SaaS roots open the dedicated booking homepage without touching LIFF routes",()=>{
 const m=app.match(/<!-- Preserve existing view\/merchant\/LIFF callbacks; only bare legacy\/booking roots enter marketing home\. -->\s*<script>([\s\S]*?)<\/script>/);
 assert.ok(m,"missing isolated safe entry route");
 const syntax=spawnSync(process.execPath,["--check"],{input:m[1],encoding:"utf8"});
 assert.equal(syntax.status,0,syntax.stderr);
 function redirected(url){
  const original=new URL(url);
  let destination=null;
  const location={
   search:original.search,pathname:original.pathname,hash:original.hash,
   href:original.href,
   replace(next){destination=next;}
  };
  runInNewContext(m[1],{location,URL,URLSearchParams,Set});
  return destination;
 }
 const base="https://lab-google.github.io/LINE/booking/";
 const legacy="https://lab-google.github.io/LINE/saas/";
 assert.equal(redirected(base),base+"home.html");
 assert.equal(redirected(base+"index.html"),base+"home.html");
 assert.equal(redirected(base+"?utm_source=LINE"),base+"home.html?utm_source=LINE");
 assert.equal(redirected(legacy),base+"home.html");
 assert.equal(redirected(legacy+"index.html"),base+"home.html");
 assert.equal(redirected(legacy+"?utm_source=LINE"),base+"home.html?utm_source=LINE");
 for(const suffix of [
  "?view=customer&merchant=greenfield-salon",
  "?view=staff&merchant=qa-test",
  "?view=platform","?merchant=greenfield-salon",
  "?tab=progress","?liff.state=abc&code=xyz",
  "?code=test&state=test","?ticket=deadbeef",
  "#state"
 ]){
  assert.equal(redirected(base+suffix),null,"unexpected redirect for "+suffix);
  assert.equal(redirected(legacy+suffix),null,"unexpected legacy redirect for "+suffix);
 }
});

test("directory preserves platform OA LIFF context while opening store services",()=>{
 assert.match(directory,/function customerUrl\(slug,tab,oaMode="PLATFORM"\)/);
 assert.match(directory,/customerEntryUrl\(slug,\{surface:"directory",tab,oaMode,liffId,platformChatEntry\}\)/);
 assert.match(directory,/selected\?\.oa_mode==="PLATFORM"/);
 assert.match(directory,/customerUrl\(t\.slug,"reserve",t\.oa_mode\)/);
 assert.match(directory,/customerUrl\(t\.slug,"queue",t\.oa_mode\)/);
});

test("merchant hero embeds the actual queue management, live board and customer progress",()=>{
 const preview=read("saas/queue-preview.html");
 const logic=read("saas/assets/queue-preview/main.js");
 assert.match(landing,/id="features" class="qm-section/);
 assert.match(landing,/id="qm-real-queue" data-experience="repair" data-src="\.\/queue-preview\.html/);
 assert.match(landing,/正式叫號操作體驗/);
 assert.match(landing,/現場與線上同步叫號/);
 assert.match(preview,/id="staff-root"/);
 assert.match(preview,/id="board-preview"/);
 assert.match(preview,/id="customer-root"/);
 assert.match(logic,/renderStaffWorkspace/);
 assert.match(logic,/customerRender/);
 assert.match(logic,/qm-preview-state/);
 assert.match(logic,/qm-preview-intent/);
 assert.match(preview,/id="staff-panel" class="preview-panel" open/);
 assert.match(preview,/id="board-panel" class="preview-panel" open/);
 assert.match(preview,/id="customer-panel" class="preview-panel" open/);
 assert.match(logic,/function call\(ticket\)/);
 assert.match(logic,/sendBoard\(\)/);
 assert.match(preview,/id="reset-preview"/);
 const parsed=spawnSync(process.execPath,["--input-type=module","--check"],{input:logic,encoding:"utf8"});
 assert.equal(parsed.status,0,parsed.stderr);
});

test("merchant homepage stays concise while embedding genuine product UI",()=>{
 for(const section of ["benefits","features","how-it-works","faq"])
  assert.match(landing,new RegExp('id="'+section+'"'),"Missing "+section);
 for(const old of ["sync","demo","customer-experience","industries"])
  assert.doesNotMatch(landing,new RegExp('id="'+old+'"'),"Repeated section "+old+" must be removed");
 const main=landing.match(/<main id="main">([\s\S]*?)<\/main>/)?.[1];
 assert.ok(main,"Missing main");
 assert.equal((main.match(/<section\b/g)||[]).length,4,
   "Hero, unified experience, setup and FAQ only");
 assert.equal((main.match(/class="qm-home-benefit"/g)||[]).length,3);
 assert.equal((main.match(/id="qm-real-queue"/g)||[]).length,1,"One genuine embedded queue experience");
 assert.doesNotMatch(main,/href="\.\/demo\.html/);
 assert.equal((main.match(/href="\.\/merchant-register\.html\?mode=signup"/g)||[]).length,2);
 for(const value of ["預約、提前點餐","現場與線上即時同步叫號",
  "全螢幕叫號看板","店內電視／投影","少點等待與催促","顧客更願意再來","免費建立店家"])
  assert.ok(main.includes(value),"Missing merchant value: "+value);
 const css=read("saas/assets/marketing/home-compact.css");
 for(const cls of [".qm-home-hero-grid",".qm-home-industry",".qm-home-start",".qm-home-faq"])
  assert.ok(css.includes(cls),"Missing layout "+cls);
 assert.match(landing,/qm-home-hero-grid/);
 assert.match(landing,/queue-preview\.html\?scene=repair&amp;build=__LINE_SAAS_BUILD__/);
});

test("homepage board claim is grounded in the actual dedicated fullscreen store board",()=>{
 const board=rawReadFileSync(path.join(root,"saas/board.html"),"utf8");
 const boardScript=rawReadFileSync(path.join(root,"saas/assets/board/main.js"),"utf8");
 assert.match(board,/id="fullscreen"/);
 assert.match(board,/全螢幕/);
 assert.match(boardScript,/requestFullscreen/);
 assert.match(boardScript,/params\.get\("merchant"\)/);
 assert.match(landing,/全螢幕叫號看板網頁/);
 assert.match(landing,/店內電視／投影/);
 assert.match(landing,/預約、提前點餐/);
});

test("merchant SEO remains machine-readable and the test site keeps its own canonical URL",()=>{
 const description=landing.match(/<meta name="description" content="([^"]+)">/);
 for(const word of ["線上預約","同步叫號","線上點餐","早餐店","診所","美髮","維修"])assert.ok(description?.[1].includes(word),word);
 assert.match(landing,/rel="canonical" href="https:\/\/lab-google\.github\.io\/LINE\/booking\/home\.html"/);
 const script=landing.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
 const json=JSON.parse(script[1]);assert.equal(json["@context"],"https://schema.org");
 assert.ok(json["@graph"].some(x=>x["@type"]==="WebApplication"));
 assert.doesNotMatch(landing,/<meta name="keywords"/);
 const sitemap=read("saas/sitemap.xml");
 for(const page of ["home.html","customer.html","directory.html","my-records.html","merchant-center.html","merchant-register.html"]){
  assert.ok(sitemap.includes("https://lab-google.github.io/LINE/booking/"+page),"missing sitemap "+page);
 }
 assert.match(build,/copyFile\(path\.join\(src, "sitemap\.xml"\)/);
});

test("legacy demo redirects to one homepage, preserving valid industry",()=>{
 const html=rawReadFileSync(path.join(root,"saas/demo.html"),"utf8");
 assert.match(html,/line-saas-build/);assert.match(html,/version-watch\.js/);
 assert.doesNotMatch(html,/assets\/demo\/real-flow\.js/);
 const js=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 for(const scene of ["repair","breakfast","salon","clinic","unknown"]){
  const u=new URL("https://example.test/booking/demo.html?scene="+scene);
  let result;runInNewContext(js,{URL,URLSearchParams,location:{href:u.href,search:u.search,replace(v){result=v}}});
  assert.equal(result,"https://example.test/booking/home.html?scene="+(scene==="unknown"?"repair":scene)+"#features");
 }
});
test("all trial scenes reuse production renderers with isolated fixture inputs",()=>{
 const logic=read("saas/assets/queue-preview/main.js"),fixtures=read("saas/assets/queue-preview/scene-data.js");
 const switcher=read("saas/assets/marketing/industry-switcher.js"),preview=rawReadFileSync(path.join(root,"saas/queue-preview.html"),"utf8");
 for(const scene of ["repair","breakfast","salon","clinic"])assert.match(landing,new RegExp('data-industry="'+scene+'"'));
 for(const name of ["renderStaffWorkspace","customerRender","create-booking","pickup-order","unit-call","qm-preview-intent","qm-preview-state"])assert.ok(logic.includes(name),name);
 for(const name of ["localStorage","sessionStorage","XMLHttpRequest","createClient(","fetch(","rpc("])assert.ok(!logic.includes(name)&&!fixtures.includes(name),name);
 for(const name of ["booking-theme.css","monster-world.css","assets/index/page.css"])assert.ok(preview.includes(name),name);
 assert.match(switcher,/el\.hidden=el!==frame/);
 assert.match(read("saas/assets/board/main.js"),/renderUnits\(data\.sessions\)/);
 assert.match(read("saas/assets/pickup-board/main.js"),/qm-pickup-preview/);
});
test("merchant detail and customer app keep direct action paths with legacy redirects",()=>{
 const merchant=read("saas/merchant.html");
 const customer=read("saas/customer.html");
 const redirectCustomer=rawReadFileSync(path.join(root,"saas/for-customers.html"),"utf8");
 const redirectMerchant=rawReadFileSync(path.join(root,"saas/for-merchants.html"),"utf8");
 for(const [name,html] of [["merchant.html",merchant],["customer.html",customer]]){
  assert.match(html,/line-saas-build" content="__LINE_SAAS_BUILD__"/);
  assert.match(html,/version-watch\.js\?build=__LINE_SAAS_BUILD__/);
  assert.match(build,new RegExp('"'+name.replaceAll(".","\\.")+'"'));
  assert.ok(publish.includes('cp -R "$RUNNER_TEMP/line-saas-dist/." "$pubdir/$product/"'),"Publish copies all built pages");
  assert.match(html,/<title>/);
  assert.match(html,/rel="canonical"/);
  assert.ok(read("saas/sitemap.xml").includes("https://lab-google.github.io/LINE/booking/"+name));
 }
 assert.match(merchant,/現場與線上即時同步叫號/);
 assert.match(merchant,/href="\.\/home\.html#features"/);
 assert.match(customer,/id="keyword"/);
 assert.match(customer,/id="results"/);
 assert.match(customer,/data-customer-service="預約"/);
 assert.match(read("saas/assets/marketing/shared-header.js"),/\["我的紀錄","\.\/my-records\.html","my-records\.html"\]/);
 assert.match(rawReadFileSync(path.join(root,"saas/customer.html"),"utf8"),/assets\/directory\/main\.js/);
 assert.doesNotMatch(rawReadFileSync(path.join(root,"saas/customer.html"),"utf8"),/class="qm-role-hero"|簡單三步驟/);
 assert.match(redirectCustomer,/\.\/customer\.html/);
 assert.match(redirectMerchant,/\.\/merchant\.html/);
});

test("shared navigation switches by role without creating two login systems",()=>{
 const js=read("saas/assets/marketing/shared-header.js");
 const css=read("saas/assets/marketing/shared-header.css");
 for(const p of ["home.html","merchant.html","customer.html","merchant-center.html","directory.html","my-records.html"]){
  const html=rawReadFileSync(path.join(root,"saas",p),"utf8");
  assert.match(html,/id="marketing-header"/);
  assert.match(html,/assets\/marketing\/shared-header\.js/);
  assert.match(html,/assets\/marketing\/shared-header\.css/);
 }
 for(const name of ["功能體驗","操作教學","找店家","我的紀錄","店家版"]){
  assert.ok(js.includes(name),"Missing role navigation "+name);
 }
 assert.match(js,/merchantPages/);
 assert.match(js,/data-header-role/);
 assert.match(js,/site-auth-root/);
 assert.match(js,/qm-public-mobile/);
 assert.match(css,/@media\(max-width:620px\)/);
 const syntax=spawnSync(process.execPath,["--check"],{input:js,encoding:"utf8"});
 assert.equal(syntax.status,0,syntax.stderr);
});

test("directory merchant cards expose enabled actions without duplicate labels or activity counts",()=>{
 const script=read("saas/assets/directory/main.js");
 const style=read("saas/assets/directory/page.css");
 assert.match(script,/function categoryBadge\(t\)/);
 assert.match(script,/const category=categoryBadge\(t\)/);
 for(const label of ["線上預約","現場取號","線上點餐","平台 LINE 服務"]){
  assert.ok(!script.includes('<span class="badge">'+label+'</span>'),"duplicate status badge: "+label);
 }
 assert.doesNotMatch(script,/popularity-metrics|近30天 · 預約/);
 assert.match(script,/"預約":services\.reservation\?reserveHref:""/);
 assert.match(script,/"取號":services\.queue\?queueHref:""/);
 assert.match(script,/"點餐":services\.pickup\?orderHref:""/);
 assert.match(script,/"看板":services\.queue&&services\.calling\?boardHref:""/);
 for(const service of ["預約","取號","點餐","看板"]){
  assert.ok(script.includes('serviceUrls["'+service+'"]?\'<a class='));
 }
 assert.match(style,/\.merchant-card\{[^}]*min-height:180px/);
 const check=spawnSync(process.execPath,["--input-type=module","--check"],{input:script,encoding:"utf8"});
 assert.equal(check.status,0,check.stderr);
});


test("homepage removes duplicated demo copy and preserves the original mascot",()=>{
 assert.match(landing,/monster-mascot\.svg/);
 assert.match(landing,/href="#features">免註冊體驗/);
 assert.doesNotMatch(landing,/class="qm-home-eyebrow"|class="qm-live-synced"|class="qm-industry-points"/);
 const header=read("saas/assets/marketing/shared-header.js");
 assert.match(header,/page!=="home\.html"/);
});
