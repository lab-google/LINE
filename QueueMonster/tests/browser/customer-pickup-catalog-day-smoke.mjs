import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_PATH||'../../../.github/frontend/node_modules/playwright/index.mjs');
const root=fileURLToPath(new URL('../../saas/',import.meta.url)),origin='https://merchant-fixture.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[],red=process.env.QA_BASELINE==='1';
const evidence=process.env.QA_EVIDENCE_DIR;
const baseline=red?execFileSync('git',['show','HEAD:QueueMonster/saas/app/pickup-catalog.js']):null;
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const mode of ['wrong-date','missing-slots']){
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
   try{return await r.fulfill({contentType:types[path.extname(file)]||'application/octet-stream',body:baseline&&u.pathname==='/app/pickup-catalog.js'?baseline:await readFile(file)})}catch{return r.abort()}
  });

  const at='2026-12-07T03:45:00Z';
  await page.clock.install({time:new Date(at)});
  await page.goto(origin+'/index.html?view=customer&merchant=fixture-shop&tab=order');
  await page.evaluate(async({mode})=>{
   const mod=async name=>import('./app/'+name+'.js');
   for(const [file,fn] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents'],['pickup-mode','initializePickupMode']])(await mod(file))[fn]();
   const {authState}=await mod('state/authState'),{customerState}=await mod('state/customerState'),{lineState}=await mod('state/lineState');
   const {pickupState}=await mod('pickup-mode'),{render}=await mod('staff-layout'),{routeState}=await mod('state/routeState');
   const user={id:'fixture-buyer',is_anonymous:true},slug='fixture-shop';
   const live={tenant:{slug,name:'QA 點餐門市',modules:{pickup:true},onboarding_complete:true},my_reservations:[],my_tickets:[]};
   const product={id:'item-19',name:'隔離測試餐點',price:40};
   const qa=window.qa={calls:[]};
   authState.session={user};customerState.customer=live;customerState.publicBrandSlug=slug;
   lineState.lineLinkStatus='linked';lineState.lineConfig={};lineState.lineConfigSlug=slug;
   pickupState.customerSlug=slug;pickupState.method='scheduled';pickupState.day='2026-12-08';
   pickupState.slot='13:15';pickupState.cart={'item-19|':{id:'item-19',qty:2,options:[]}};
   lineState.supa={rpc:async(name,args)=>{
    assertNeverNetwork(name);
    qa.calls.push(args);
    const correct={day:args.p_date,items:[product],orders:[],slots:[{time:'13:15',left:3}],
       settings:{enabled:true,open_now:true,schedule_mode:'REQUIRED'}};
    const data=qa.calls.length>1?correct:mode==='wrong-date'?{...correct,day:'2026-12-07'}:{...correct,slots:undefined};
    return {data};
   }};
   function assertNeverNetwork(name){if(name!=='so_pickup_public')throw Error('unexpected synthetic RPC '+name);}
   await (await mod('pickup-catalog')).readPickupCatalog(pickupState,(await mod('data-loading')).rpc);
   render();
  },{mode});
  const main=page.locator('#root'),retry=main.getByRole('button',{name:'重新讀取取餐菜單'});
  if(red){
   await main.getByText('隔離測試餐點',{exact:true}).waitFor();
   assert.equal(await retry.count(),0);
  }else{
   await retry.waitFor();
   assert.equal(await main.getByText('隔離測試餐點',{exact:true}).count(),0);
   assert.equal(await main.getByText('本日沒有可預約時段',{exact:false}).count(),0);
   if(evidence&&mode==='wrong-date')await page.screenshot({path:evidence+'/queue-1240-catalog-'+width+'.png'});
   await retry.click();
   await main.getByText('隔離測試餐點',{exact:true}).waitFor();
   assert.equal(await main.locator('#pickup-slot').inputValue(),'13:15');
   assert.deepEqual(await page.evaluate(async()=>({dates:qa.calls.map(x=>x.p_date),qty:(await import('./app/pickup-mode.js')).pickupState.cart['item-19|'].qty})),
      {dates:['2026-12-08','2026-12-08'],qty:2});
  }
  assert.deepEqual(errors,[]);
  console.log(width,mode,red?'reproduced':'PASS');
  }catch(error){failures.push({width,mode,message:error.message});}
  finally{await ctx.close();}
 }
}finally{await browser.close();}
assert.deepEqual(failures,[]);
