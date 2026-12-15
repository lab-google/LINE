import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';
const root=fileURLToPath(new URL('../../saas/',import.meta.url)),origin='https://merchant-fixture.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[],red=process.env.QA_BASELINE==='1';
const evidence=process.env.QA_EVIDENCE_DIR;
const baseline=red?execFileSync('git',['show','HEAD:QueueMonster/saas/app/pickup-mode.js']):null;
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const mode of ['order','detail']){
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
   try{return await r.fulfill({contentType:types[path.extname(file)]||'application/octet-stream',body:baseline&&u.pathname==='/app/pickup-mode.js'?baseline:await readFile(file)})}catch{return r.abort()}
  });
  const at='2026-12-07T03:45:00Z',id='11111111-1111-4111-8111-111111111111';
  await page.clock.install({time:new Date(at)});
  await page.goto(origin+'/index.html?view=customer&merchant=fixture-shop&tab='+mode+(mode==='detail'?'&kind=order&item='+id:''));
  await page.evaluate(async({id,at})=>{
   const mod=async name=>import('./app/'+name+'.js');
   for(const [file,fn] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents'],['pickup-mode','initializePickupMode']])(await mod(file))[fn]();
   const {authState}=await mod('state/authState'),{customerState}=await mod('state/customerState'),{lineState}=await mod('state/lineState');
   const {pickupState}=await mod('pickup-mode'),{render}=await mod('staff-layout'),{routeState}=await mod('state/routeState');
   const user={id:'fixture-buyer',is_anonymous:true},slug='fixture-shop';
   const order={id,number:'P-019',status:'NEW',created_at:at,pickup_at:'2026-12-07 16:00',total:80,items:[{name:'蛋餅',qty:2}]};
   const live={tenant:{slug,name:'QA 點餐門市',modules:{pickup:true},onboarding_complete:true},my_reservations:[],my_tickets:[]};
   const product={id:'item-19',name:'蛋餅',price:40,pickup_options:[{name:'加料',multiple:false,choices:[{name:'玉米',price:5}]}]};
   const pickup={orders:[order],items:[product],slots:[],settings:{enabled:true,open_now:true,schedule_mode:'DISABLED'}};
   const qa=window.qa={calls:[],cancelResult:{changed:true},switchStore:()=>{routeState.slug='other-fixture-shop';},seed:()=>{
    order.created_at=new Date().toISOString();order.status='NEW';render();
   }};
   authState.session={user};customerState.customer=live;customerState.publicBrandSlug=slug;
   lineState.lineLinkStatus='linked';lineState.lineConfig={};lineState.lineConfigSlug=slug;
   pickupState.customerSlug=slug;pickupState.customerHistory={orders:[order],total:1};
   pickupState.method='immediate';
   lineState.supa={auth:{getSession:async()=>({data:{session:{user}}})},rpc:async(name,p={})=>{
    qa.calls.push({name,...p});
    switch(name){
     case 'so_public_state':return {data:live};
     case 'so_get_customer_homepage':return {data:{}};
     case 'so_public_announcements':return {data:[]};
     case 'so_customer_booking_confirmation':return {data:{}};
     case 'so_customer_cross_store_overview':return {data:{reservations:[],tickets:[],orders:[]}};
     case 'so_unit_config':return {data:{multi:false,units:[],sessions:[]}};
     case 'so_pickup_public':return {data:pickup};
     case 'so_pickup_my_orders':return {data:{orders:[order],total:1}};
     case 'so_pickup_cancel':
      if(qa.deferCancel)return new Promise(resolve=>{qa.finish=()=>resolve({data:{changed:true}});});
      if(qa.cancelResult?.changed===true)order.status='CANCELLED';return {data:qa.cancelResult};
     default:throw Error('unexpected fixture RPC '+name);
    }
   }};
   await (await mod("pickup-catalog")).readPickupCatalog(pickupState,(await mod("data-loading")).rpc);
   render();
  },{id,at});
  const main=page.locator('#root'),cancel=main.getByRole('button',{name:'取消訂單',exact:true});
  const stale=main.getByText(mode==='detail'?/顧客可於下單後 15 秒內取消，倒數結束才會交給店家。/:/可取消・倒數中/);
  await cancel.waitFor();assert.equal(await cancel.isEnabled(),true);assert.equal(await stale.count(),1);
  const itemChoice=main.locator('[data-pickup-single="0"]');
  if(mode==='order'){
   await main.locator('[data-act="pickup-option-open"]').click();
   await itemChoice.selectOption('0');
  }
  const setupReads=await page.evaluate(()=>window.qa.calls);
  assert.deepEqual(setupReads,[{name:"so_pickup_public",p_slug:"fixture-shop",p_date:"2026-12-07"}]);
  await page.clock.runFor(16000);
  assert.equal(await stale.count(),0,'after timeout the screen still says the order can be cancelled');
  await main.getByText(/取消期限已結束/).waitFor();
  assert.equal(await cancel.count(),0,'expired control must not remain advertised as a button');
  assert.deepEqual(await page.evaluate(()=>window.qa.calls),setupReads,'display timer makes no RPCs');
  if(mode==='order'){
   assert.equal(await itemChoice.inputValue(),'0','updating an old order cannot clear a new item draft');
   await main.locator('[data-act="pickup-option-close"]').click();
  }
  await page.evaluate(()=>window.qa.seed());await cancel.waitFor();
  const now=await page.evaluate(()=>Date.now());
  await page.clock.setSystemTime(new Date(now+15001));
  await cancel.click();
  await main.getByText(/取消期限已結束/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.qa.calls),setupReads,'a stale button cannot attempt a cancellation after the deadline');
  await page.evaluate(()=>{window.qa.cancelResult={changed:false};window.qa.seed();});await cancel.waitFor();
  await cancel.click();
  const feedback=page.locator('#action-feedback');
  if(red)await feedback.getByText('訂單已取消',{exact:true}).waitFor();
  else{
   await feedback.getByText(/無法確認訂單已取消/).waitFor();
   assert.equal(await feedback.getByText('訂單已取消',{exact:true}).count(),0);
   assert.equal(await cancel.count(),1);
  }
  if(evidence)await page.screenshot({path:path.join(evidence,'queue-pickup-cancel-0740-'+(red?'red':'green')+'-'+mode+'-'+width+'.png')});
  await page.evaluate(()=>{window.qa.cancelResult={changed:true};window.qa.seed();});await cancel.waitFor();
  await cancel.click();await feedback.getByText('訂單已取消',{exact:true}).waitFor();
  if(!red){
   await page.evaluate(()=>{window.qa.deferCancel=true;window.qa.seed();});await cancel.waitFor();await cancel.click();
   await page.waitForFunction(()=>!!window.qa.finish);
   await page.evaluate(()=>{window.qa.switchStore();window.qa.finish();});
   await feedback.getByText(/畫面已切換，請回原門市/).waitFor();
   assert.equal(await feedback.getByText('訂單已取消',{exact:true}).count(),0);
  }
  const cancelled=await page.evaluate(()=>window.qa.calls.filter(c=>c.name==='so_pickup_cancel'));
  assert.equal(cancelled.length,red?2:3);
  assert(cancelled.every(call=>call.p_order_id===id&&call.p_slug==='fixture-shop'));
  assert.equal(errors.length,0,errors.join('; '));
  console.log(width+'x'+height+' '+mode+(red?' reproduced false success':' PASS: deadline, negative receipt, valid cancellation and switched store'));
  }catch(e){failures.push(e);console.error(width+'x'+height+' '+mode+' FAIL:',e.message)}
  finally{await ctx.close()}
 }
}finally{await browser.close()}
if(failures.length)process.exitCode=1;
