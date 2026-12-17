import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';
const root=fileURLToPath(new URL('../../saas/',import.meta.url)),origin='https://merchant-fixture.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[];
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const mode of ['member','owner']){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  try{
  const page=await ctx.newPage(),errors=[];page.setDefaultTimeout(3500);page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'export const createClient=()=>{throw Error("network client not permitted")}'});
   if(u.origin!==origin)return r.abort();
   const file=path.resolve(root,'.'+u.pathname);
   if(!file.startsWith(root))return r.abort();
   if(u.pathname==='/index.html'){
    const html=await readFile(file,'utf8');
    return r.fulfill({contentType:'text/html',body:html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
   }
   const types={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
   try{return await r.fulfill({contentType:types[path.extname(file)]||'application/octet-stream',body:await readFile(file)})}catch{return r.abort()}
  });
  const group='11111111-1111-4111-8111-111111111111';
  const item='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333';
  await page.goto(origin+'/index.html?view=customer&merchant=fixture-shop&tab=order&group='+group);
  await page.evaluate(async({group,item,other,mode})=>{
   const mod=async name=>import('./app/'+name+'.js');
   for(const [file,fn] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents'],['pickup-mode','initializePickupMode']])(await mod(file))[fn]();
   const {authState}=await mod('state/authState'),{customerState}=await mod('state/customerState'),{lineState}=await mod('state/lineState');
   const user={id:'fixture-'+mode,is_anonymous:true},slug='fixture-shop';
   const live={tenant:{slug,name:'QA 團購門市',modules:{pickup:true},onboarding_complete:true},my_reservations:[],my_tickets:[]};
   const product={id:item,name:'蛋餅',price:40,pickup_options:[{name:'加料',multiple:false,choices:[{name:'玉米',price:5},{name:'加蛋',price:10}]}]};
   const pickup={orders:[],items:[product,{id:other,name:'紅茶',price:20}],slots:[],settings:{enabled:true,open_now:true,schedule_mode:'DISABLED'}};
   const qa=window.qa={calls:[],saved:[{id:item,qty:2,options:[{group:0,choice:1}]}],owner:mode==='owner',mineExists:true,fail:false,hold:false,release:null};
   authState.session={user};customerState.publicBrandSlug=slug;
   lineState.lineLinkStatus='linked';lineState.lineConfig={};lineState.lineConfigSlug=slug;
   lineState.supa={auth:{getSession:async()=>({data:{session:{user}}})},rpc:async(name,p={})=>{
    qa.calls.push({name,...p});
    switch(name){
     case 'so_public_state':return {data:live};
     case 'so_get_customer_homepage':return {data:{}};
     case 'so_public_announcements':return {data:[]};
     case 'so_customer_booking_confirmation':return {data:{}};
     case 'so_customer_cross_store_overview':return {data:{reservations:[],tickets:[],orders:[]}};
     case 'so_unit_config':return {data:{multi:false,units:[],sessions:[]}};
     case 'so_pickup_public':return {data:{...pickup,day:p.p_date}};
     case 'so_pickup_my_orders':return {data:{orders:[],total:0}};
     case 'so_pickup_group_create':qa.owner=true;qa.mineExists=false;qa.saved=[];return {data:{id:group,expires_at:new Date(Date.now()+3600000).toISOString()}};
     case 'so_pickup_group_view':
      if(qa.fail)return {error:{message:'fixture 無法讀取團購'}};
      return {data:{id:p.p_group,owner:qa.owner,submitted:false,participants:[
       {mine:false,name:'虛構團員',items:[{id:other,qty:4,options:[]}]},
       ...(qa.mineExists?[{mine:true,name:'虛構本人',items:structuredClone(qa.saved)}]:[])
      ]}};
     case 'so_pickup_group_save':
      if(qa.hold)return new Promise(resolve=>qa.release=()=>resolve({data:{saved:true}}));
      qa.mineExists=true;qa.saved=structuredClone(p.p_items);return {data:{saved:true}};
     default:throw Error('unexpected fixture RPC '+name);
    }
   }};
   await (await mod('data-loading')).load();
  },{item,other,group,mode});
  const main=page.locator('#root'),save=main.getByRole('button',{name:'儲存我的餐點到團購'});
  const decrease=main.getByRole('button',{name:'減少 蛋餅'});
  const waitSaved=n=>page.waitForFunction(count=>window.qa.calls.filter(c=>c.name==='so_pickup_group_save').length===count,n);
  await main.getByText('蛋餅（加蛋） × 2',{exact:true}).waitFor();
  if(await decrease.isDisabled()){
   await save.click();await waitSaved(1);
   const old=await page.evaluate(()=>window.qa.calls.find(c=>c.name==='so_pickup_group_save').p_items);
   assert.fail('reopening a group showed an empty cart and saving sent '+JSON.stringify(old)+' despite 2 saved meals');
  }
  assert.equal(await main.getByText('共 2 份',{exact:true}).count(),1,'reopen restores own quantity only, not the other participant');
  assert.equal(await main.getByRole('button',{name:'減少 紅茶'}).isDisabled(),true);
  await save.click();await waitSaved(1);
  const unchanged=await page.evaluate(()=>window.qa.saved);
  assert.deepEqual(unchanged,[{id:item,qty:2,options:[{group:0,choice:1}]}]);
  const dismiss=page.getByRole('button',{name:'關閉提示'});
  if(await dismiss.isVisible())await dismiss.click();
  await decrease.click();
  await main.getByRole('button',{name:'更新團購名單'}).click();
  await main.getByText('共 1 份',{exact:true}).waitFor();
  await save.click();await waitSaved(2);
  assert.deepEqual(await page.evaluate(()=>window.qa.saved),[{id:item,qty:1,options:[{group:0,choice:1}]}]);
  if(await dismiss.isVisible())await dismiss.click();
  await decrease.click();
  await page.evaluate(()=>{window.qa.fail=true});
  await main.getByRole('button',{name:'更新團購名單'}).click();
  await main.getByText(/團購連結無法使用/).waitFor();
  assert.equal(await save.isDisabled(),true,'cannot overwrite the group while the authoritative cart is unavailable');
  assert.equal(await decrease.isDisabled(),true,'do not permit changes based on an unverified cart');
  await page.evaluate(()=>{window.qa.fail=false});
  await main.getByRole('button',{name:'重新讀取團購'}).click();
  await main.getByText('共 0 份',{exact:true}).waitFor();
  assert.equal(await save.isEnabled(),true,'retried read restores a valid group without overwriting the deliberate zero draft');
  assert.equal(await page.evaluate(()=>window.qa.calls.filter(c=>c.name==='so_pickup_group_save').length),2);
  await main.getByRole('button',{name:'返回個人點餐'}).click();
  await main.getByRole('button',{name:'增加 紅茶'}).click();
  await main.getByRole('button',{name:'建立團體訂餐'}).click();
  await page.locator('#action-feedback').getByText(/團購已建立/).waitFor();
  await main.getByText('共 1 份',{exact:true}).waitFor();
  assert.equal(await main.getByRole('button',{name:'減少 紅茶'}).isEnabled(),true,"an intentional new group retains the host's chosen cart");

  if(await dismiss.isVisible())await dismiss.click();
  await page.evaluate(()=>{window.qa.hold=true});
  await save.click();
  await page.waitForFunction(()=>typeof window.qa.release==='function');
  const otherGroup='44444444-4444-4444-8444-444444444444';
  await page.evaluate(async id=>{
   const next=new URL(location.href);
   next.searchParams.set('group',id);
   history.replaceState(null,'',next);
   await (await import('./app/data-loading.js')).load();
  },otherGroup);
  await page.evaluate(()=>window.qa.release());
  await page.waitForFunction(()=>!document.documentElement.dataset.lineSaasActionPending);
  assert.match(await page.locator('#action-feedback').innerText(),/畫面已切換，請回原團購確認/);
  assert.equal(await page.locator('#action-feedback').getByText('你的團購餐點已儲存').count(),0);
  const groupWrites=await page.evaluate(()=>window.qa.calls.filter(c=>c.name==='so_pickup_group_save'));
  assert.equal(groupWrites.length,3);
  assert.equal(groupWrites[2].p_group,group);
  assert.ok(new URL(page.url()).searchParams.get('group')===otherGroup);
  if(process.env.EVIDENCE_PREFIX&&mode==='owner')await page.screenshot({path:process.env.EVIDENCE_PREFIX+width+'.png',fullPage:true});
  assert.equal(errors.length,0,errors.join('; '));
  console.log(width+'x'+height+' '+mode+' PASS: reopens only own saved options; a local draft survives refresh; failed read cannot overwrite; stale save stays tied to original group');
  }catch(e){failures.push(e);console.error(width+'x'+height+' '+mode+' FAIL:',e.message)}
  finally{await ctx.close()}
 }
}finally{await browser.close()}
if(failures.length)process.exitCode=1;
