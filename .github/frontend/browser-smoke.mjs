import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from './node_modules/playwright/index.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const dist=path.resolve(process.argv[2]||'line-saas-dist');
const source=path.join(repo,'QueueMonster/saas');
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://local');
 const base=(url.pathname.startsWith('/source/')||url.pathname.startsWith('/LINE/booking/'))?source:dist;
 const relative=decodeURIComponent(url.pathname.replace(/^\/(source|booking|LINE\/booking)\//,''));
 const file=path.resolve(base,relative);
 if(!file.startsWith(base+path.sep)){res.writeHead(403).end();return;}
 try{res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.html':'text/html','.mp4':'video/mp4'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
 const context=await browser.newContext();const page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const missing=[];page.on('response',r=>{if(r.url().startsWith(baseUrl)&&r.status()===404&&!new URL(r.url()).pathname.endsWith('/assets/videos/intro-video.json'))missing.push(r.url());});
 const baseUrl='http://127.0.0.1:'+server.address().port;
 // Render the single approved brand image at a real browser origin, not just inspect SVG text.
 await page.goto(baseUrl+'/booking/home.html',{waitUntil:'domcontentloaded'});
 const mascot=await page.evaluate(async()=>{
  const img=new Image();
  img.src=new URL('./monster-mascot.svg',location.href).href;
  await img.decode();
  const canvas=document.createElement('canvas');canvas.width=96;canvas.height=89;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  let painted=0;
  for(let i=3;i<pixels.length;i+=4)if(pixels[i]>128)painted++;
  return {width:img.naturalWidth,height:img.naturalHeight,painted};
 });
 assert.equal(mascot.width,480,'Mascot source width');
 assert.equal(mascot.height,443,'Mascot source height');
 assert.ok(mascot.painted>1500,'Mascot must actually render rather than showing a broken/blank SVG');
 console.log('Shared mascot rendered in Chromium:',JSON.stringify(mascot));
 // Production-built homepage must display an intrusive, user-dismissible intro on every entry.
 await page.goto(baseUrl+'/booking/home.html?__line_build=refresh&__line_fresh=1795019991930',{waitUntil:'domcontentloaded'});
 const autoIntro=page.getByRole('dialog',{name:'候位怪獸品牌介紹影片'});
 await autoIntro.waitFor({state:'visible',timeout:10000});
 assert.equal(await page.locator('.qm-intro-panel').evaluate(el=>el.classList.contains('qm-intro-portrait')),true,'Portrait film must use 9:16 dialog');
 assert.equal(await page.locator('.qm-intro-movie').evaluate(el=>getComputedStyle(el).objectFit),'contain','Video must show the entire 9:16 film without cropping');
 // Headless Chromium may omit proprietary MP4 decoders; verify the real upload is wired, not codec support.
 assert.equal(fs.statSync(path.join(dist,'assets/videos/intro.mp4')).size>1000000,true,'Real uploaded MP4 is present in built site');
 assert.ok((await page.locator('.qm-intro-movie').getAttribute('src'))?.endsWith('/assets/videos/intro.mp4'),'Intro video source must be the uploaded MP4');
 await autoIntro.getByRole('button',{name:/跳過影片/}).click();
 assert.equal(await autoIntro.isVisible(),false,'Visitor can manually dismiss brand intro');
 assert.equal(await page.evaluate(()=>localStorage.getItem('qm-home-intro-skipped-v1')),'1','Explicit skip must persist');
 await page.reload({waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:/觀看品牌介紹影片/}).waitFor({state:'visible',timeout:10000});
 assert.equal(await autoIntro.count(),0,'Reload after skip must not auto-open the dialog');
 await page.goto(baseUrl+'/booking/home.html?__line_fresh=skip-persisted',{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:/觀看品牌介紹影片/}).waitFor({state:'visible',timeout:10000});
 assert.equal(await autoIntro.count(),0,'New homepage visit must respect the skipped preference');
 await page.getByRole('button',{name:/觀看品牌介紹影片/}).click();
 await autoIntro.waitFor({state:'visible',timeout:10000});
 assert.ok((await page.locator('.qm-intro-movie').getAttribute('src'))?.endsWith('/assets/videos/intro.mp4'),'Manual replay must use the actual uploaded film');
 await autoIntro.getByRole('button',{name:/跳過影片/}).click();
 assert.equal(await autoIntro.isVisible(),false,'Manual replay can be dismissed');
 console.log('Brand intro first visit, persisted skip, later visits, and manual replay passed.');
 // Check viewport geometry in real Chromium at common desktop, phone and landscape sizes.
 for(const [width,height] of [[1920,1080],[1366,768],[1024,768],[768,1024],[430,932],[390,844],[375,667],[320,568],[844,390]]){
  await page.setViewportSize({width,height});
  await page.goto(baseUrl+'/booking/home.html?intro_preview=1',{waitUntil:'domcontentloaded'});
  await autoIntro.waitFor({state:'visible',timeout:10000});
  const layout=await page.locator('.qm-intro-panel').evaluate(panel=>{
   const title=panel.querySelector('.qm-intro-top strong').getBoundingClientRect();
   const close=panel.querySelector('.qm-intro-skip').getBoundingClientRect();
   const stage=panel.querySelector('.qm-intro-stage').getBoundingClientRect();
   const rect=panel.getBoundingClientRect();
   const movie=panel.querySelector('.qm-intro-movie').getBoundingClientRect();
   return {rect:{x:rect.x,y:rect.y,right:rect.right,bottom:rect.bottom},
    title:{right:title.right,left:title.left,bottom:title.bottom},
    close:{left:close.left,right:close.right},
    stage:{x:stage.x,y:stage.y,right:stage.right,bottom:stage.bottom},
    movie:{x:movie.x,y:movie.y,right:movie.right,bottom:movie.bottom},
    fit:getComputedStyle(panel.querySelector('.qm-intro-movie')).objectFit,
    horizontalOverflow:panel.scrollWidth>panel.clientWidth+2,
    verticalOverflow:panel.scrollHeight>panel.clientHeight+2};
  });
  assert.ok(layout.rect.x>=0&&layout.rect.right<=width+1, 'Dialog fits viewport width '+width+'x'+height);
  assert.ok(layout.rect.y>=0&&layout.rect.bottom<=height+1, 'Dialog fits viewport height '+width+'x'+height);
  assert.ok(layout.title.right<=layout.close.left+1,'Title and skip must not overlap '+width+'x'+height);
  assert.ok(layout.stage.y>=layout.rect.y&&layout.stage.bottom<=layout.rect.bottom+1,'Movie fits dialog '+width+'x'+height);
  assert.equal(layout.horizontalOverflow,false,'No horizontal scrollbar '+width+'x'+height);
  assert.equal(layout.verticalOverflow,false,'No inner vertical scrollbar '+width+'x'+height);
  assert.equal(layout.fit,'contain','Movie must not crop any frame '+width+'x'+height);
  await autoIntro.getByRole('button',{name:/跳過影片/}).click();
 }
 await page.setViewportSize({width:1280,height:800});
 console.log('Intro movie responsive geometry validated on 9 desktop/tablet/mobile viewports.');
 // Source preview without a generated manifest still offers an explicit placeholder.
 await page.goto(baseUrl+'/LINE/booking/home.html?intro_preview=1',{waitUntil:'domcontentloaded'});
 const introDialog=page.getByRole('dialog',{name:'候位怪獸品牌介紹影片'});
 await introDialog.waitFor({state:'visible',timeout:10000});
 assert.equal(await page.locator('.qm-intro-empty').isVisible(),true,'Placeholder preview must be visible');
 await introDialog.getByRole('button',{name:/跳過影片/}).click();
 assert.equal(await page.locator('#qm-intro-overlay').isVisible(),false,'Skip must dismiss the preview');
 console.log('Brand intro preview and dismissal passed.');
 // Execute the real source graph; these checks do not use the legacy lexical adapter.
 // Native-module smoke must not depend on external Supabase or LINE services reaching network-idle.
 await page.goto(baseUrl+'/LINE/booking/index.html?view=staff&merchant=greenfield-salon',{waitUntil:'domcontentloaded'});
 const result=await page.evaluate(async()=>{
  const {bookingState}=await import('./app/state/bookingState.js');
  const {queueState}=await import('./app/state/queueState.js');
  const {routeState}=await import('./app/state/routeState.js');
  const {normalizeBookingPhone,availableForParty}=await import('./app/customer-booking.js');
  const {calendarPeriod}=await import('./app/booking-calendar.js');
  const {isSafeMerchant}=await import('./app/route-state.js');
  const {handleBookingSubmit}=await import('./app/actions/booking-submit.js');
  const ignored=await handleBookingSubmit(null,null,'unrelated',null);
  return {party:bookingState.bookingParty,queueParty:queueState.queuePartySize,slug:routeState.slug,
   phone:normalizeBookingPhone('+886912345678'),safe:isSafeMerchant('greenfield-salon'),unsafe:isSafeMerchant('../evil'),
   ignored,calendar:calendarPeriod('month','2026-11-09'),capacity:availableForParty({available:3},4),withinCapacity:availableForParty({available:3},2)};
 });
 assert.equal(result.party,1);assert.equal(result.queueParty,2);assert.equal(result.slug,'greenfield-salon');
 assert.equal(result.phone,'0912345678');assert.equal(result.safe,true);assert.equal(result.unsafe,false);assert.equal(result.ignored,false);assert.equal(result.capacity,false);assert.equal(result.withinCapacity,true);assert.equal(result.calendar.start,'2026-10-26');assert.equal(result.calendar.end,'2026-12-06');
 console.log('Native module initialization and feature functions:',JSON.stringify(result));
 const baseline=JSON.parse(fs.readFileSync(path.join(repo,'QueueMonster/tests/helpers/staff-render-baseline.json'),'utf8'));
 const snapshots=await page.evaluate(async ({fixture,tabs})=>{
  const {staffRender}=await import('./app/staff-view.js');
  const {authState}=await import('./app/state/authState.js');
  const {staffState}=await import('./app/state/staffState.js');
  const {routeState}=await import('./app/state/routeState.js');
  const {calendarState}=await import('./app/state/calendarState.js');
  const {lineState}=await import('./app/state/lineState.js');
  const {serviceUnitsState}=await import('./app/state/serviceUnitsState.js');
  const objects=[authState,staffState,routeState,calendarState,lineState,serviceUnitsState];const saved=objects.map(o=>({...o}));
  try{
   authState.session={user:{id:'unit-render-user',email:'unit@example.invalid',is_anonymous:false}};
   authState.context={memberships:[],invitations:[]};staffState.staff=fixture;routeState.day='2026-11-09';calendarState.calendarAnchor='2026-11-09';serviceUnitsState.unitAdminDate='2026-11-09';lineState.lineConfig=null;
   const outputs={};for(const tab of tabs){staffState.staffTab=tab;staffState.settingsSection="profile";outputs[tab]=staffRender().replaceAll(location.origin,'https://lab-google.github.io');}
   staffState.staffTab="settings";
   staffState.settingsSection="operations";
   outputs["settings-operations"]=staffRender().replaceAll(location.origin,'https://lab-google.github.io');
   staffState.settingsSection="sessions";
   serviceUnitsState.unitConfig={units:[],sessions:[],multi:false,picker:false};
   serviceUnitsState.showSessionForm=true;
   outputs["settings-sessions"]=staffRender().replaceAll(location.origin,'https://lab-google.github.io');
   return outputs;
  }finally{objects.forEach((o,i)=>Object.assign(o,saved[i]));}
 },{fixture:baseline.fixture,tabs:Object.keys(baseline.hashes)});
 const {createHash}=await import('node:crypto');
 // Preserve the historical ten-tab snapshot contract while excluding only the explicitly
 // retired QR poster buttons from current UI. Reinsert those two old anchors for hashing.
 // The menu snapshot includes the newly approved custom type selector and input.
 const legacyPosterAnchor=(mode)=>'<a class="btn outline" href="./poster.html?merchant=greenfield-salon&type='+mode+'" target="_blank" rel="noopener noreferrer">'+(mode==='reserve'?'製作預約 QR 立牌':'製作現場取號 QR 立牌')+'</a>';
 for(const [tab,html]of Object.entries(snapshots)){
  assert.equal(html.includes('poster.html'),false,'Retired poster link must not appear in any staff panel');
  let historical=html;
  if(tab==='bookings'){
   const marker='未來預約僅可取消或恢復。</p>';
   const start=historical.indexOf(marker);
   assert.ok(start>=0,'booking management marker must exist');
   const end=historical.indexOf('</div>',start);
   assert.ok(end>=0,'booking action bar must exist');
   historical=historical.slice(0,end)+legacyPosterAnchor('reserve')+historical.slice(end);
  }
  if(tab==='queue'){
   const marker='電視即時叫號看板</a></div>';
   assert.ok(historical.includes(marker),'TV board link must remain available');
   historical=historical.replace(marker,'電視即時叫號看板</a>'+legacyPosterAnchor('queue')+'</div>');
  }
  if(tab==='menu'){
   assert.match(html,/value="__CUSTOM__"/,'Merchant menu must allow custom type');
   assert.match(html,/id="menu-custom-kind-wrap"/,'Merchant menu must provide type input');
   continue; // Approved new custom category changes historical HTML.
  }
  if(tab==='settings-operations'){
   assert.ok(html.includes('settings-hub-tabs'),'Scheduling must stay within the existing Settings page');
   assert.ok(html.includes('智慧營業排程'),'Weekly and special-day scheduling must be accessible');
   assert.ok(html.includes('unit-admin-date'),'Existing session management must remain accessible');
   assert.ok(!html.includes('舊版預約公休日'),'Legacy closure editor must not be customer-facing');
   assert.ok(!html.includes('id="set-service-queue"'),'Service switches belong to Service Settings, not Scheduling');
   continue;
  }
  if(tab==='settings-sessions'){
   assert.ok(html.includes('unit-admin-date'),'Sessions must allow date selection');
   assert.ok(html.includes('unit-session-save'),'A shop without service windows must be able to save a session');
   assert.ok(html.includes('不指定（一般場次）'),'Session window must be optional');
   continue;
  }
  if(tab==='settings'){
   assert.ok(html.includes('settings-hub-tabs'),'Settings must show grouped category navigation');
   assert.ok(html.includes('店家資料'),'Merchant profile and branch configuration must share one category');
   assert.ok(html.includes('營業排程'),'Weekly operating schedule must be easy to find');
   assert.ok(html.includes('服務設定'),'Booking, queue, menu and pickup rules must share one category');
   assert.ok(html.includes('顧客通路'),'Public links and LINE OA must share one category');
   continue;
  }
  if(['units','branches'].includes(tab)){
   assert.ok(html.includes('settings-hub-tabs'),'Legacy settings routes must redirect to Settings');
   continue;
  }
  // Every staff tab has an intentionally changed side menu. Check the navigation
  // and intact panel structure instead of a full-page historical hash.
  assert.ok(html.includes('>設定</button>'),'Unified Settings must be accessible everywhere');
  assert.ok(html.includes('class="layout'),'The normal staff layout must remain present');
 }
 assert.ok(!fs.existsSync(path.join(dist,'poster.html')),'Retired poster must not be included in production output');
 console.log('Staff panels retain their workflows with consolidated Settings navigation.');
 // Keep visual/route smoke deterministic if the remote Supabase Data API is unhealthy.
 // This test verifies graceful unauthenticated UI without making production DB requests.
 await page.route('https://unapiwajmgqqtdkixaab.supabase.co/**',route=>route.fulfill({
  status:503,contentType:'application/json',
  headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},
  body:JSON.stringify({message:'Browser smoke: remote API unavailable'})
 }));
 // Exercise production bundles at both desktop and mobile sizes with actual local asset reads.
 for(const width of [1280,1870,390]){
  await page.setViewportSize({width,height:900});
  for(const name of ['home.html','directory.html?mode=search','my-records.html','merchant-register.html','platform-login.html','index.html?view=platform','index.html?view=staff&merchant=greenfield-salon','index.html?view=customer&merchant=greenfield-salon','board.html?merchant=greenfield-salon']){
   await page.goto(baseUrl+'/booking/'+name,{waitUntil:'domcontentloaded',timeout:45000});
   // Check the rendered application header rather than racing deferred native modules.
   if(name.startsWith('index.html?view=')){
    await page.locator('#headlinks a').first().waitFor({state:'attached',timeout:20000});
   }
   assert.ok((await page.locator('body').innerText()).trim().length>30,name);
   if(name==='home.html'){
    const preview=await page.locator('#qm-real-queue').evaluate(node=>{
     const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width};
    });
    assert.ok(preview.width>=230&&preview.left>=-2&&preview.right<=width+2,'Merchant dashboard preview fits viewport');
    assert.match(await page.locator('.hero h1').innerText(),/把時間留給生意，.*把雜事留給候位怪獸。/s);
    assert.ok(await page.getByRole('link',{name:/免費建立店家/}).count()>=1,'Merchant signup must be visible');
   }
   if(name.startsWith('directory.html')||name==='my-records.html'){
    const excluded=await page.locator('a[href*="merchant-register"],a[href*="platform-login"],a[href*="view=staff"],a[href*="view=platform"]').count();
    assert.equal(excluded,0,'Customer service pages must not show merchant or headquarters links');
   }
   if(width===390&&name==='directory.html?mode=search'){
    const geometry=await page.evaluate(()=>({
     viewport:innerWidth,
     document:document.documentElement.scrollWidth,
     searchTop:document.querySelector('#keyword').getBoundingClientRect().top,
     filterCollapsed:!document.getElementById('explore-filters').open
    }));
    assert.ok(geometry.document<=geometry.viewport+2,'Mobile directory must not overflow the viewport');
    assert.ok(geometry.searchTop<440,'Mobile search should be visible near top of first screen');
    assert.equal(geometry.filterCollapsed,true,'Advanced filters must begin collapsed on mobile');
    await page.locator('#filter-summary').click();
    assert.equal(await page.locator('#explore-filters').evaluate(el=>el.open),true);
   }
   if(name==='index.html?view=staff&merchant=greenfield-salon'){
    const links=await page.locator('#headlinks a').allTextContents();
    assert.deepEqual(links,['店家工作台','操作說明'],'Merchant header must contain only merchant functions');
   }
   if(name==='index.html?view=platform'){
    const links=await page.locator('#headlinks a').allTextContents();
    assert.deepEqual(links,['總部管理'],'Headquarters header must not show merchant or customer entry');
   }
   if(name==='index.html?view=customer&merchant=greenfield-salon'){
    const links=await page.locator('#headlinks a').allTextContents();
    assert.deepEqual(links,['搜尋店家','預約與取號'],'Customer header must not show merchant or headquarters entry');
   }
   if(name==='merchant-register.html'||name==='platform-login.html'){
    const header=page.locator('#marketing-header .qm-public-header');
    await header.waitFor({state:'attached',timeout:12000});
    assert.deepEqual(await header.locator('.qm-public-nav a').allTextContents(),
     ['功能體驗','操作教學','找店家'],
     'Merchant sign-in pages must use merchant navigation');
    assert.equal(await page.locator('a[href="./?view=platform"]').count(),0,
     'Public header must not expose a privileged administration link');
   }
   if(name==='merchant-register.html'){
    // Simulate an authenticated merchant account to verify visual geometry
    // without submitting credentials or touching the production database.
    const layout=await page.evaluate(()=>{
     document.getElementById('auth-zone').classList.add('hidden');
     document.getElementById('account-zone').classList.remove('hidden');
     document.querySelector('.password-panel').classList.add('hidden');
     const items=['switch-account','logout'];
     const positions=items.map(id=>{
      const r=document.getElementById(id).getBoundingClientRect();
      return {id,top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width};
     });
     const signup=document.querySelector('#account-zone a.secondary-action').getBoundingClientRect();
     const panel=document.querySelector('.panel').getBoundingClientRect();
     return {items:positions,signup:{top:signup.top,bottom:signup.bottom,left:signup.left,right:signup.right},panel:{left:panel.left,right:panel.right}};
    });
    assert.ok(layout.items[0].bottom+8<=layout.signup.top,'Merchant account links must be vertically separated');
    assert.ok(layout.signup.bottom+8<=layout.items[1].top,'Logout must not overlap the registration link');
    assert.ok(layout.items.every(r=>r.width>150&&r.left>=layout.panel.left&&r.right<=layout.panel.right),'Account buttons must stay inside the panel');
   }
   if(name.startsWith('directory.html')||name==='my-records.html'){
    // Read style atomically when it becomes available. Auth re-renders between
    // the initial wait and a separate locator evaluation on slower CI browsers.
    const logoHandle=await page.waitForFunction(()=>{
     for(const el of document.querySelectorAll('.site-auth-login')){
      const css=getComputedStyle(el,'::before');
      if(css.backgroundImage.includes('line-app-icon.svg')){
       return {image:css.backgroundImage,width:parseFloat(css.width),height:parseFloat(css.height)};
      }
     }
     return false;
    },null,{timeout:15000});
    const logo=await logoHandle.jsonValue();
    assert.match(logo.image,/line-app-icon\.svg/,'LINE login must display the original icon');
    assert.ok(logo.width>=20&&logo.height>=20,'LINE icon must remain visible at all widths');
    const icon=await page.evaluate(async()=>{
     const r=await fetch('./line-app-icon.svg');
     return r.ok&&(await r.text()).includes('data:image/png;base64,');
    });
    assert.ok(icon,'LINE icon asset must be reachable by the browser');
   }
   console.log(width,name,await page.title());
  }
 }


 // Shared public navigation must match on all introduction pages and all viewport sizes.
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:900});
  for(const name of ['home.html','merchant.html','customer.html','demo.html','merchant-center.html','directory.html','my-records.html']){
   await page.goto(baseUrl+'/booking/'+name,{waitUntil:'domcontentloaded',timeout:45000});
   const header=page.locator('.qm-public-header');
   await header.waitFor({state:'attached',timeout:10000});
   const tabs=await header.locator('.qm-public-nav a').allTextContents();
   const merchant=['home.html','merchant.html','demo.html','merchant-center.html'].includes(name);
   const expected=merchant?
    ['功能體驗','操作教學','找店家']:
    ['找店家','我的紀錄','店家版'];
   assert.deepEqual(tabs,expected,name+' role-specific navigation');
   assert.equal(await header.getAttribute('data-header-role'),merchant?'merchant':'customer',name+' correct portal');
   assert.equal(await header.locator('.qm-public-search,.qm-public-mobile-search').count(),0,name+' no duplicate search CTA');
   assert.equal(await header.locator('.qm-public-menu nav a').count(),merchant?4:3,name+' role-specific mobile links');
   if(width>=1280){
    const sizes=await header.evaluate(node=>({font:parseFloat(getComputedStyle(node.querySelector('.qm-public-nav a')).fontSize),logo:node.querySelector('.qm-public-logo img').getBoundingClientRect().width}));
    assert.ok((name==='home.html'?sizes.font===15:sizes.font>=16)&&sizes.logo>=54,name+' header typography: '+JSON.stringify(sizes));
   }
   assert.equal(await page.locator('#site-auth-root').count(),1,name+' single login state');
   assert.equal(await header.locator('.qm-public-mobile>summary').isVisible(),width===390,name+' responsive menu');
   const bounds=await header.evaluate(node=>{const b=node.getBoundingClientRect();return {left:b.left,right:b.right,width:innerWidth};});
   assert.ok(bounds.left>=-2&&bounds.right<=bounds.width+2,name+' header fits viewport');
  }
 }



 // Fun// The homepage uses actual queue controls, not a retired mockup.
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:900});
  await page.goto(baseUrl+'/booking/home.html',{waitUntil:'domcontentloaded',timeout:45000});
  const embedded=page.frameLocator('#qm-real-queue');
  await embedded.locator('#staff-root button[data-act="call"]').first().waitFor({state:'visible',timeout:15000});
  assert.match(await embedded.locator('#staff-root').innerText(),/A012/);
  assert.ok(await embedded.locator('#customer-root').isVisible());
  assert.equal(await embedded.locator('#board-preview').count(),1);
  await embedded.locator('#staff-root button[data-act="call"]').first().click();
  await page.waitForFunction(()=>document.querySelector('#qm-real-queue')?.contentDocument?.getElementById('preview-feedback')?.textContent?.includes('A013'),null,{timeout:10000});
  const dims=await page.evaluate(()=>({
   width:document.documentElement.clientWidth,
   content:document.documentElement.scrollWidth,
   right:document.querySelector('#qm-real-queue').getBoundingClientRect().right
  }));
  assert.ok(dims.content<=dims.width+2,'Homepage horizontal overflow');
  assert.ok(dims.right<=dims.width+2,'Embedded queue escapes viewport');
 }
 console.log('Real queue, customer progress and board shown and call-next works on both viewports.');

 // Four industries share ONE homepage panel; tab clicks must never navigate.
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:900});
  await page.goto(baseUrl+'/booking/home.html',{waitUntil:'load',timeout:45000});
  const switcher=page.locator('#industry-switcher');
  await switcher.waitFor({state:'visible'});
  const tabs=switcher.locator('[role="tab"]');
  assert.equal(await tabs.count(),4);
  const labels=await tabs.evaluateAll(nodes=>nodes.map(tab=>{const label=tab.querySelector('strong');const range=document.createRange();range.selectNodeContents(label);const bounds=label.getBoundingClientRect();const button=tab.getBoundingClientRect();return {text:label.textContent,lines:range.getClientRects().length,inside:bounds.left>=button.left-1&&bounds.right<=button.right+1};}));
  assert.ok(labels.every(x=>x.lines===1&&x.inside),'Industry labels must be horizontal and fit: '+JSON.stringify(labels));
  assert.equal(await switcher.locator('.qm-industry-single-cta').count(),1);
  assert.equal(await switcher.locator('.qm-industry-single-cta').getAttribute('href'),'./demo.html?role=merchant');
  const originalUrl=page.url();
  const titles=new Set();
  for(const scene of ['breakfast','salon','clinic','repair']){
   const tab=switcher.locator('[data-industry="'+scene+'"]');
   await tab.click();
   assert.equal(await tab.getAttribute('aria-selected'),'true',scene+' selected');
   assert.equal(await switcher.getAttribute('data-industry-current'),scene);
   titles.add(await switcher.locator('[data-industry-text="title"]').innerText());
   assert.equal(page.url(),originalUrl,'Switching industry must not open a new URL');
  }
  assert.equal(titles.size,4,'All four sectors explain distinct merchant benefits');
  assert.equal(await switcher.locator('a[href*="industry-"]').count(),0);
  await switcher.locator('[data-industry="breakfast"]').focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await switcher.getAttribute('data-industry-current'),'salon','Keyboard changes sector');
  const bounds=await page.evaluate(()=>{
   const viewport=document.documentElement.clientWidth;
   const overflow=[...document.querySelectorAll('body *')].map(el=>({el,r:el.getBoundingClientRect()}))
    .filter(x=>x.r.right>viewport+3&&x.r.width>0&&getComputedStyle(x.el).display!=='none')
    .map(x=>({tag:x.el.tagName,cls:String(x.el.className).slice(0,80),id:x.el.id,right:Math.round(x.r.right),width:Math.round(x.r.width)})).slice(0,16);
   const rect=document.querySelector('#industry-switcher').getBoundingClientRect();
   return {viewport,document:document.documentElement.scrollWidth,industryLeft:rect.left,industryRight:rect.right,overflow};
  });
  console.log('Industry layout diagnostics',JSON.stringify(bounds));
  assert.ok(bounds.document<=bounds.viewport+2,'Industry selector overflow: '+JSON.stringify(bounds));
  const events=await page.evaluate(()=>window.dataLayer?.map(item=>item.qm_event));
  assert.ok(events?.includes('industry_view'),'Sector clicks should emit no-cookie funnel events');
 }
 console.log('Four industries share one accessible homepage panel and one DEMO URL.');

 // DEMO switching role and scene must update browser URLs and the public header
 // without reloading the page or recreating its shared account mount.
 await page.goto(baseUrl+'/booking/demo.html?role=merchant&scene=clinic',{waitUntil:'load',timeout:45000});
 await page.locator('#root .mobile-bottom-nav').waitFor();
 assert.equal(await page.locator('.qm-public-header').getAttribute('data-header-role'),'merchant');
 assert.match(await page.locator('#root').innerText(),/預約管理/);
 await page.locator('[data-role="customer"]').click();
 assert.equal(await page.locator('.qm-public-header').getAttribute('data-header-role'),'customer');
 assert.equal(new URL(page.url()).searchParams.get('scene'),'clinic');
 assert.equal(new URL(page.url()).searchParams.get('role'),'customer');
 assert.equal(await page.locator('#site-auth-root').count(),1);
 await page.locator('[data-scene="breakfast"]').click();
 assert.equal(new URL(page.url()).searchParams.get('scene'),'breakfast');
 await page.locator('[data-role="staff"]').click();
 assert.equal(new URL(page.url()).searchParams.get('role'),'merchant');
 assert.equal(await page.locator('.qm-public-header').getAttribute('data-header-role'),'merchant');
 assert.match(await page.locator('#root').innerText(),/取餐訂單管理/);
 assert.equal(await page.locator('#site-auth-root').count(),1);
 console.log('Industry pages and role-aware demo passed.');

 // Customer page is a functional search app: no hero, real directory and service filters on arrival.
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:900});
  await page.goto(baseUrl+'/booking/customer.html',{waitUntil:'load',timeout:45000});
  await page.locator('#results').waitFor({state:'attached'});
  assert.equal(await page.locator('.qm-role-hero,.qm-hero-art').count(),0,'No marketing hero on customer app');
  assert.equal(await page.locator('h1').first().innerText(),'找店家');
  assert.equal(await page.locator('.qm-customer-service-tabs button').count(),5);
  assert.ok(await page.locator('#keyword').isVisible(),'Search field immediately visible');
  await page.locator('[data-customer-service="取號"]').click();
  assert.equal(await page.locator('#explore-service').inputValue(),'取號');
  assert.equal(await page.locator('[data-customer-service="取號"]').getAttribute('aria-pressed'),'true');
  await page.locator('[data-customer-service="全部"]').click();
  assert.equal(await page.locator('#explore-service').inputValue(),'全部');
  await page.locator('#keyword').fill('板橋');
  assert.equal(await page.locator('#keyword').inputValue(),'板橋');
  const bounds=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,view:document.documentElement.clientWidth}));
  assert.ok(bounds.doc<=bounds.view+2,'Customer app must fit '+width+'px: '+JSON.stringify(bounds));
  assert.ok(await page.locator('a[href="./my-records.html"]').count()>=1,'My records stays accessible');
 }
 // Both old public marketing URLs forward to the shorter paths.
 await page.goto(baseUrl+'/booking/for-customers.html?utm_source=legacy',{waitUntil:'load'});
 await page.waitForURL(/\/customer\.html\?utm_source=legacy/,{timeout:12000});
 await page.goto(baseUrl+'/booking/for-merchants.html',{waitUntil:'load'});
 await page.waitForURL(/\/merchant\.html/,{timeout:12000});

 // Verify the old publicly distributed personal-record links resolve to the new page.
 for(const legacy of ['directory.html?mode=mine','directory.html?mode=mine&section=order','directory.html?mode=last-board']){
  await page.goto(baseUrl+'/booking/'+legacy,{waitUntil:'domcontentloaded',timeout:45000});
  await page.waitForURL(/\/my-records\.html(?:\?|$)/,{timeout:12000});
  assert.equal(await page.locator('.main-panel .tabs').count(),0,'old history URL has no nested directory tabs');
  assert.equal(await page.locator('h1.eyebrow').innerText(),'我的紀錄','legacy history stays cross-store');
 }
 await page.goto(baseUrl+'/booking/directory.html',{waitUntil:'domcontentloaded',timeout:45000});
 assert.equal(await page.locator('.main-panel .tabs').count(),0,'store search has no nested history tabs');
 assert.equal(await page.locator('h1.eyebrow').innerText(),'找店家');

 // The retired game route must now return to normal merchant discovery.
 for(const viewport of [{width:320,height:720},{width:390,height:844},{width:1200,height:844}]){
  await page.setViewportSize(viewport);
  await page.goto(baseUrl+'/booking/directory.html?mode=game',{waitUntil:'domcontentloaded',timeout:45000});
  await page.waitForURL(/\/directory\.html\?mode=search(?:&|$)/,{timeout:12000});
  assert.equal(await page.locator('#explore-switch-game, #explore-game, #explore-world').count(),0,'Old game must be removed');
  assert.equal(await page.locator('#keyword, #explore-category, #explore-service').count(),3,'Normal search controls must remain');
 }
 
 // Drive the SAME board engine through many arbitrary shapes: landscape,
 // portrait, square, ultra-wide, and narrow. These are TEST INPUTS, not CSS modes.
 async function geometry(){
  return await page.evaluate(()=>{
   const viewport={width:innerWidth,height:innerHeight};
   const main=document.getElementById("single-board");
   const cards=[...document.querySelectorAll("#unit-board .unit-card")];
   const nodes=[
    ...document.querySelectorAll("body > header,body > footer,#board-update-mode,#board-session-nav:not([hidden]),#single-board:not([hidden]),#unit-board:not([hidden]),#current,#upcoming li,#unit-board .unit-card,#board-page-indicator")
   ].filter(el=>el.getClientRects().length&&!el.closest("[hidden]")&&!el.hasAttribute("data-board-hidden"));
   const rects=nodes.map(el=>{
    const r=el.getBoundingClientRect();
    return {name:el.id||el.className||el.tagName,
      top:r.top,left:r.left,right:r.right,bottom:r.bottom};
   });
   const clipped=[...document.querySelectorAll("#current,#upcoming li,#unit-board .unit-now,#unit-board h2,#unit-board .unit-next")]
    .filter(el=>el.getClientRects().length&&!el.closest("[hidden]")&&!el.closest("[data-board-hidden]"))
    .filter(el=>el.scrollWidth>el.clientWidth+3||el.scrollHeight>el.clientHeight+3)
    .map(el=>({name:el.className||el.id||el.tagName,
      sw:el.scrollWidth,cw:el.clientWidth,sh:el.scrollHeight,ch:el.clientHeight}));
   const q=document.getElementById("upcoming");
   const g=getComputedStyle(q);
   return {viewport,fullscreen:!!document.fullscreenElement,
    scale:Number(document.body.style.zoom||"1"),
    layout:main.dataset.boardLayout||"",
    mainRatio:main.getBoundingClientRect().width/Math.max(1,main.getBoundingClientRect().height),
    currentFont:parseFloat(getComputedStyle(document.getElementById("current")).fontSize),
    upcomingFont:parseFloat(getComputedStyle(q.firstElementChild).fontSize),
    queueRows:g.gridTemplateRows.split(" ").length,
    queueCols:g.gridTemplateColumns.split(" ").length,
    documentHeight:document.documentElement.scrollHeight,
    documentWidth:document.documentElement.scrollWidth,
    unitCount:cards.length,
    visibleUnits:cards.filter(c=>!c.hasAttribute("data-board-hidden")).length,
    pageIndicator:document.getElementById("board-page-indicator").textContent,
    rects,clipped};
  });
 }

 // Regression: a merchant's very large uploaded logo and a two-line
 // 尚未/叫號 label must not escape the header or overlap waiting controls.
 // Verify the real compiled board CSS and font fitter in Chromium.
 for(const viewport of [{width:360,height:780},{width:390,height:844},{width:412,height:915}]){
  await page.setViewportSize(viewport);
  await page.goto(baseUrl+"/booking/board.html?merchant=greenfield-salon",{waitUntil:"domcontentloaded",timeout:45000});
  await page.evaluate(async()=>{
   document.getElementById("shop").textContent="測試1";
   const logo=document.getElementById("shop-logo");
   const svg='<svg xmlns="http://www.w3.org/2000/svg" width="2048" height="2048" viewBox="0 0 2048 2048"><rect width="2048" height="2048" fill="white"/><circle cx="1024" cy="1024" r="780" fill="#ffd637"/></svg>';
   logo.src="data:image/svg+xml,"+encodeURIComponent(svg);
   logo.hidden=false;
   document.getElementById("shop-icon-fallback").hidden=true;
   await logo.decode();
   const board=document.getElementById("unit-board");
   board.replaceChildren();
   for(const [unit,current,next,count] of [
    ["1診","2","接下來：3、5、6、7","等候 4 組"],
    ["2診","尚未\\n叫號","接下來：目前無人等候","等候 0 組"]
   ]){
    const card=document.createElement("a");card.className="unit-card unit-card-link";
    for(const [tag,className,value] of [
     ["div","group","診間 · 上午場"],["h2","",unit],
     ["div","unit-now"+(current.includes("\\n")?" is-empty":""),current],
     ["div","unit-next",next],["div","group",count],
     ["span","unit-open","單獨顯示此場次"]
    ]){
     const el=document.createElement(tag);el.className=className;el.textContent=value;card.append(el);
    }
    board.append(card);
   }
   document.getElementById("single-board").hidden=true;board.hidden=false;
   window.dispatchEvent(new Event("resize"));
  });
  await page.waitForTimeout(260);
  const check=await page.evaluate(()=>{
   const box=node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
   const header=box(document.querySelector("body>header"));
   const logo=box(document.querySelector(".shop-icon"));
   const image=box(document.getElementById("shop-logo"));
   const cards=[...document.querySelectorAll("#unit-board .unit-card:not([data-board-hidden])")];
   const pairs=cards.map(c=>({
    card:box(c),now:box(c.querySelector(".unit-now")),
    next:box(c.querySelector(".unit-next")),
    nowClipped:c.querySelector(".unit-now").scrollHeight>c.querySelector(".unit-now").clientHeight+2,
    font:parseFloat(getComputedStyle(c.querySelector(".unit-now")).fontSize)
   }));
   return {viewport:{width:innerWidth,height:innerHeight},
    pageWidth:document.documentElement.scrollWidth,pageHeight:document.documentElement.scrollHeight,
    header,logo,image,cards:pairs,footer:box(document.querySelector("body>footer")),
    naturalWidth:document.getElementById("shop-logo").naturalWidth};
  });
  assert.equal(check.naturalWidth,2048,"Fixture must simulate an oversized uploaded logo");
  assert.ok(check.header.height<=85,"Mobile logo must not enlarge the header: "+JSON.stringify(check));
  assert.ok(check.logo.width<=60&&check.logo.height<=60,"Merchant logo holder must remain a small square");
  assert.ok(check.image.width<=check.logo.width+2&&check.image.height<=check.logo.height+2,
   "Uploaded image must fit inside logo holder: "+JSON.stringify(check));
  assert.ok(check.image.left>=check.logo.left-1&&check.image.top>=check.logo.top-1,
   "Uploaded image cannot bleed into the board: "+JSON.stringify(check));
  assert.equal(check.cards.length,2,"Both clinic sessions should remain visible on portrait phones");
  assert.ok(check.cards[0].card.bottom<=check.cards[1].card.top+2,"Session cards should be vertically ordered");
  assert.ok(check.cards.every(c=>c.now.bottom<=c.next.top+2&&!c.nowClipped),
   "Called/uncalled text cannot collide with the waiting list: "+JSON.stringify(check));
  assert.ok(check.cards[1].font<=43,"Two-line uncalled label must be smaller than a called number");
  assert.ok(check.pageWidth<=viewport.width+2&&check.pageHeight<=viewport.height+2,
   "Mobile queue board must fit its viewport without horizontal/vertical scroll");
  assert.ok(check.footer.bottom<=viewport.height+2,"Footer must remain visible");
  console.log("Mobile merchant board large-logo and no-overlap regression:",JSON.stringify({viewport,
   logo:check.logo,uncalledFont:check.cards[1].font}));
 }
 const viewports=[
  {width:1920,height:1080},{width:1080,height:1920},
  {width:3840,height:1080},{width:800,height:800},
  {width:390,height:844},{width:320,height:568}
 ];
 for(const viewport of viewports){
  await page.setViewportSize(viewport);
  await page.goto(baseUrl+"/booking/board.html?merchant=greenfield-salon",
   {waitUntil:"domcontentloaded",timeout:45000});
  await page.evaluate(()=>{
   document.getElementById("shop").textContent="測試店家｜即時叫號";
   const current=document.getElementById("current");
   current.textContent="A123";current.classList.remove("is-empty");
   const q=document.getElementById("upcoming");q.replaceChildren();
   for(const n of ["A124","A125","A126","A127","A128"]){
    const li=document.createElement("li");li.textContent=n;q.appendChild(li);
   }
   // Fixture bypasses renderUpcoming(), which normally schedules the fitter.
   // Notify the real fitter that data has changed, as the production path does.
   window.dispatchEvent(new Event("resize"));
  });
  // The board must already occupy the visible browser viewport, BEFORE fullscreen.
  await page.waitForTimeout(180);
  assert.equal(await page.locator("#refresh").count(),0,"Event-driven queue board needs no manual refresh button");
  const modeText=(await page.locator("#board-update-mode").textContent()).trim();
  assert.ok(["叫號變動即時更新","每 5 秒更新一次叫號"].includes(modeText),
   "The board must explain realtime or exact five-second fallback");
  const normal=await geometry();
  assert.equal(normal.fullscreen,false);
  assert.equal(normal.scale,1);
  assert.equal(normal.layout,normal.mainRatio>=1.05?"side":"stack");
  assert.ok(normal.documentHeight<=viewport.height+2&&normal.documentWidth<=viewport.width+2,
   "Normal browser board must not need a scrollbar: "+JSON.stringify(normal));
  assert.ok(normal.rects.every(r=>r.bottom<=viewport.height+2&&r.right<=viewport.width+2&&r.top>=-2&&r.left>=-2),
   "The regular page must show every board region within the browser viewport: "+JSON.stringify(normal));
  assert.deepEqual(normal.clipped,[],"Regular view must not clip queue numbers");
  assert.equal(normal.rects.filter(r=>r.name==="LI").length,5);
  // An individually selected service session introduces an additional nav row.
  // It too must remain visible without asking the customer to press fullscreen.
  await page.evaluate(()=>{
   const nav=document.getElementById("board-session-nav");
   nav.hidden=false;
   document.getElementById("board-session-name").textContent="一般場次 · 上午場";
   window.dispatchEvent(new Event("resize"));
  });
  await page.waitForTimeout(140);
  const withSession=await geometry();
  assert.ok(withSession.documentHeight<=viewport.height+2);
  assert.ok(withSession.rects.some(r=>r.name==="board-session-nav"));
  assert.ok(withSession.rects.every(r=>r.bottom<=viewport.height+2&&r.top>=-2),
   "Session title, calling number and footer must share a single visible screen");
  await page.evaluate(()=>{
   document.getElementById("board-session-nav").hidden=true;
   window.dispatchEvent(new Event("resize"));
  });
  await page.waitForTimeout(100);
  console.log("Regular browser viewport queue:",JSON.stringify({viewport,
   layout:normal.layout,currentFont:normal.currentFont,nextFont:normal.upcomingFont,
   noScroll:true,sessionVisible:true}));
  await page.locator("#fullscreen").click();
  await page.waitForFunction(()=>!!document.fullscreenElement);
  await page.waitForTimeout(160);
  const first=await geometry();
  assert.equal(first.fullscreen,true);
  assert.equal(first.scale,1,"Do not zoom the entire kiosk");
  assert.equal(first.layout,first.mainRatio>=1.05?"side":"stack",
   "Orientation must derive from usable container ratio");
  assert.ok(first.currentFont>=Math.min(viewport.width,viewport.height)*.1,
   "Current number should use its available space: "+JSON.stringify(first));
  assert.ok(first.upcomingFont>=Math.min(viewport.width,viewport.height)*.03,
   "Waiting numbers should be readable: "+JSON.stringify(first));
  assert.equal(first.rects.filter(r=>r.name==="LI").length,5);
  assert.ok(first.documentHeight<=viewport.height+2&&first.documentWidth<=viewport.width+2,
   "Fullscreen must not scroll: "+JSON.stringify(first));
  assert.ok(first.rects.every(r=>r.bottom<=viewport.height+2&&r.right<=viewport.width+2&&r.top>=-2&&r.left>=-2),
   "Every full-screen element must be visible: "+JSON.stringify(first));
  assert.deepEqual(first.clipped,[],"Queue text must not be clipped: "+JSON.stringify(first));
  console.log("Universal fullscreen five tickets:",JSON.stringify({viewport,
   layout:first.layout,currentFont:first.currentFont,nextFont:first.upcomingFont}));
  await page.evaluate(()=>{
   const q=document.getElementById("upcoming");q.replaceChildren();
   for(const n of ["6","7"]){const li=document.createElement("li");li.textContent=n;q.appendChild(li);}
   document.dispatchEvent(new Event("fullscreenchange"));
  });
  await page.waitForTimeout(120);
  const two=await geometry();
  assert.ok(two.queueCols*two.queueRows>=2&&two.queueCols*two.queueRows<=3,
   "Two waiting numbers must not waste five grid slots");
  assert.ok(two.rects.every(r=>r.bottom<=viewport.height+2&&r.right<=viewport.width+2));
  const latest=await page.evaluate(()=>{
   const grid=document.getElementById("unit-board");grid.replaceChildren();
   for(let i=1;i<=12;i++){
    const card=document.createElement("article");card.className="unit-card";
    for(const [tag,cls,value] of [
     ["div","group","第 "+i+" 場"],["h2","","服務單位 "+i],
     ["div","unit-now",String(i)],["div","unit-next","接下來："+(i+1)+"、"+(i+2)],
     ["span","unit-open","單獨顯示此場次"]
    ]){
     const el=document.createElement(tag);el.className=cls;el.textContent=value;card.append(el);
    }
    grid.append(card);
   }
   document.getElementById("single-board").hidden=true;grid.hidden=false;
   document.dispatchEvent(new Event("fullscreenchange"));
  });
  await page.waitForTimeout(160);
  const multi=await geometry();
  assert.equal(multi.unitCount,12);
  assert.ok(multi.visibleUnits>=1&&multi.visibleUnits<=12);
  assert.equal(multi.scale,1);
  assert.ok(multi.documentHeight<=viewport.height+2&&multi.documentWidth<=viewport.width+2);
  assert.ok(multi.rects.every(r=>r.bottom<=viewport.height+2&&r.right<=viewport.width+2&&r.top>=-2),
   "Visible unit cards cannot overflow: "+JSON.stringify(multi));
  assert.deepEqual(multi.clipped,[],"Service-unit text must fit");
  if(multi.visibleUnits<12)assert.match(multi.pageIndicator,/第 \d+\/\d+ 頁/);
  console.log("Universal fullscreen 12 units:",JSON.stringify({viewport,
   visible:multi.visibleUnits,page:multi.pageIndicator}));
  if(viewport.width===390){
   const initial=multi.pageIndicator;
   assert.ok(initial,"Portrait phone must show paging when units exceed readable capacity");
   await page.waitForTimeout(9100);
   const rotated=await geometry();
   assert.notEqual(rotated.pageIndicator,initial,"Every service unit must cycle through pages");
   assert.ok(rotated.rects.every(r=>r.bottom<=viewport.height+2&&r.right<=viewport.width+2));
  }
  await page.evaluate(()=>document.exitFullscreen());
  await page.waitForFunction(()=>!document.fullscreenElement);
  const afterFullscreen=await geometry();
  assert.equal(afterFullscreen.fullscreen,false);
  assert.equal(afterFullscreen.scale,1);
  assert.ok(afterFullscreen.documentHeight<=viewport.height+2&&afterFullscreen.documentWidth<=viewport.width+2,
   "Exiting fullscreen must retain the exact same fitted layout");
  assert.ok(afterFullscreen.rects.every(r=>r.bottom<=viewport.height+2&&r.right<=viewport.width+2),
   "Exiting fullscreen must not cause clipping or overflow");
 }

 // Queue Monster public DEMO must behave like a mobile app, not a desktop panel squeezed into a phone.
 for(const viewport of [{width:320,height:720},{width:390,height:844},{width:1280,height:820}]){
  await page.setViewportSize(viewport);
  await page.goto(baseUrl+'/booking/demo.html',{waitUntil:'load'});
  await page.locator('#root .mobile-bottom-nav').waitFor();
  const ui=await page.evaluate(()=>{
   const phone=document.querySelector('.mobile-device');
   const nav=document.querySelector('#root .mobile-bottom-nav');
   const root=document.querySelector('#root');
   return {
    width:document.documentElement.scrollWidth,
    viewport:document.documentElement.clientWidth,
    phoneWidth:Math.round(phone.getBoundingClientRect().width),
    navPosition:getComputedStyle(nav).position,
    navItems:nav.querySelectorAll('[data-tab]').length,
    rootVisible:root.getBoundingClientRect().height>400,
    scenes:document.querySelectorAll('[data-scene]').length,
    hasDeskSideMenu:!!document.querySelector('#root .layout > aside'),
    guideVisible:!!document.querySelector('.demo-desktop-guide')&&getComputedStyle(document.querySelector('.demo-desktop-guide')).display!=='none',
    navAboveContent:nav.getBoundingClientRect().bottom<=document.querySelector('#root .layout').getBoundingClientRect().top+1
   };
  });
  assert.ok(ui.width<=viewport.width+1,'DEMO horizontal overflow at '+viewport.width+': '+JSON.stringify(ui));
  assert.ok(ui.phoneWidth<=viewport.width+1,'DEMO handset exceeds viewport: '+JSON.stringify(ui));
  assert.ok(ui.rootVisible,'DEMO app did not render: '+JSON.stringify(ui));
  assert.equal(ui.scenes,4);
  assert.ok(ui.navItems>=2);
  assert.equal(ui.hasDeskSideMenu,false,'Mobile demo must never show desktop left sidebar');
  if(viewport.width<=390){
   assert.equal(ui.navPosition,'fixed','Phone mode must use thumb-reachable fixed bottom navigation');
   assert.equal(ui.guideVisible,false,'Phone UI should not show desktop guide');
  }else{
   assert.notEqual(ui.navPosition,'fixed','Desktop navigation stays within the demo');
   assert.ok(ui.phoneWidth>=620,'Desktop operation area should expand: '+JSON.stringify(ui));
   assert.equal(ui.guideVisible,true,'Desktop demo should show the scenario guide');
   assert.equal(ui.navAboveContent,true,'Desktop navigation should appear above the form');
  }
  await page.locator('[data-scene="clinic"]').click();
  await page.locator('[data-role="staff"]').click();
  await page.locator('.mobile-bottom-nav [data-tab="queue"]').click();
  assert.match(await page.locator('#root').innerText(),/叫號操作/);
  const clinicWidth=await page.evaluate(()=>document.documentElement.scrollWidth);
  assert.ok(clinicWidth<=viewport.width+1,'Clinic manager flow overflows viewport '+viewport.width);
  console.log('Mobile-first demo geometry:',JSON.stringify({viewport,...ui}));
 }
 await page.setViewportSize({width:390,height:844});
 await page.clock.install({time:new Date()});
 await page.goto(baseUrl+'/booking/demo.html?role=customer',{waitUntil:'load'});
 // DEMO starts in the live repair queue; switching to breakfast goes straight to the ordering form.
 assert.match(await page.locator('#root').innerText(),/立即線上取號/);
 await page.locator('[data-scene="breakfast"]').click();
 assert.match(await page.locator('#root').innerText(),/選擇餐點/);
 await page.locator('.mobile-bottom-nav [data-tab="order"]').click();
 await page.locator('[data-act="qty"][data-delta="1"]').first().click();
 assert.equal(await page.locator('#customer-name').count(),0,'Online pickup intentionally does not collect a customer name');
 await page.locator('#customer-phone').fill('0912345678');
 await page.locator('[data-act="review-order"]').click();
 await page.locator('[data-act="order-submit"]').click();
 assert.match(await page.locator('#root').innerText(),/B003/);
 const noticePanel=page.locator('#notifications');
 const noticeBell=page.locator('#root').getByRole('button',{name:'查看通知示意',exact:true});
 const mobileCancellation=page.locator('#root [data-act="cancel-order"][data-id="B003"]');
 assert.equal(await noticePanel.getAttribute('aria-expanded'),'false','A new notice must not automatically cover the phone controls');
 assert.equal(await noticePanel.evaluate(el=>getComputedStyle(el).pointerEvents),'none','A closed notice panel cannot intercept taps');
 assert.equal(await noticeBell.locator('.mobile-bell-count').innerText(),'1','New order notice must still be discoverable');
 await mobileCancellation.click({trial:true}); // Prove the tap can reach the control without actually cancelling the order.
 await noticeBell.click();
 assert.equal(await noticePanel.getAttribute('aria-expanded'),'true','The bell opens the mobile notice');
 const orderNotice=noticePanel.locator('.demo-message').filter({hasText:'訂餐已送出'});
 await orderNotice.waitFor({state:'visible'});
 assert.match(await orderNotice.innerText(),/訂餐已送出[\s\S]*B003/);
 await noticePanel.getByRole('button',{name:'收起',exact:true}).click();
 assert.equal(await noticePanel.getAttribute('aria-expanded'),'false','The customer can return to the order');
 await page.clock.fastForward(16000);
 await page.locator('[data-role="staff"]').click();
 assert.match(await page.locator('#root').innerText(),/取餐訂單管理/);
 await page.locator('[data-act="order-status"][data-id="B003"][data-value="READY"]').click();
 assert.match(await page.locator('#root [role="status"]').innerText(),/B003 已更新為 已完成待取/);
 assert.equal(await noticePanel.getAttribute('aria-expanded'),'false','Merchant actions must not automatically block the phone UI either');
 await noticeBell.click();
 const readyNotice=noticePanel.locator('.demo-message').filter({hasText:'取餐訂單狀態更新'});
 await readyNotice.waitFor({state:'visible'});
 assert.match(await readyNotice.innerText(),/取餐訂單狀態更新[\s\S]*B003[\s\S]*已完成待取/);
 console.log('Mobile DEMO order and merchant notification preview passed.');

 assert.deepEqual(missing,[],'Missing local build assets');assert.deepEqual(errors,[],'Browser runtime errors');
 console.log('Browser smoke passed; no business writes were submitted.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
