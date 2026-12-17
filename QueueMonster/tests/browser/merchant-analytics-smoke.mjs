import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';
const root=fileURLToPath(new URL('../../saas/',import.meta.url)),origin='https://merchant-fixture.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[];
try{
 for(const [width,height] of [[390,844],[1366,768]]){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block',acceptDownloads:true});
  try{
  const page=await ctx.newPage(), errors=[];page.setDefaultTimeout(6000);page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'export const createClient=()=>{throw Error("network client not permitted")}'});
   if(u.origin!==origin)return r.abort();
   const file=path.resolve(root,'.'+u.pathname);
   if(!file.startsWith(root))return r.abort();
   if(u.pathname==='/index.html'){
    const doc=await readFile(file,'utf8');return r.fulfill({contentType:'text/html',body:doc.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
   }
   const types={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
   try{return await r.fulfill({contentType:types[path.extname(file)]||'application/octet-stream',body:await readFile(file)})}catch{return r.abort()}
  });
  await page.goto(origin+'/index.html?view=staff&merchant=fixture-shop&tab=analytics');
  await page.evaluate(async()=>{
   const mod=async name=>import('./app/'+name+'.js');
   for(const [file,fn] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents']])(await mod(file))[fn]();
   const {lineState:l}=await mod('state/lineState');
   const account={id:'fixture-owner',email:'owner@example.invalid'},slug='fixture-shop';
   const tenant={name:'QA 測試門市',slug,modules:{reservation:true,queue:true,calling:true},onboarding_complete:true};
   const qa=window.qa={calls:[],pending:[],replies:[]};
   l.lineConfig={};l.lineConfigSlug=slug;
   const response=(kind,days,empty=false)=>kind==='so_staff_analytics'
    ?{days,reservations:{total:empty?0:days*100+23,cancelled:0,no_show:0},queue:{total:empty?0:17,completed:0,avg_wait_minutes:null},orders:{total:empty?0:4,valid:empty?0:4,rejected:0,pending:0,accepted:0,preparing:0,ready:0,picked_up:0,amount:empty?0:446},
      daily:empty?[]:[{date:'2026-12-07',reservations:days*100+23,tickets:17,orders:4,order_amount:446}]}
    :{ready_recorded:empty?0:3,on_time:empty?0:2,popular_items:[],pickup_hours:[]};
   qa.resolve=(days,mode='normal')=>{
    for(const q of qa.pending.filter(x=>x.days===days&&!x.done)){
     q.done=true;
     const data=response(q.name,days,mode==='empty');
     if(mode==='duplicate'&&data.daily)data.daily.push({...data.daily[0],date:data.daily[0].date+'T00:00:00'});
     q.resolve(mode==='partial'&&q.name==='so_pickup_analytics'?{error:{message:'fixture report timeout'}}:{data});
    }
   };
   l.supa={auth:{getSession:async()=>({data:{session:{access_token:'fixture',user:account}}})},
    rpc:async(name,p={})=>{
     qa.calls.push({name,...p});
     switch(name){
      case 'so_my_context':return {data:{memberships:[{slug,role:'OWNER'}]}};
      case 'so_staff_state':return {data:{role:'OWNER',tenant}};
      case 'so_staff_worklist':return {data:{pending_reservations:[],active_tickets:[]}};
      case 'so_get_booking_policy':return {data:{}};
      case 'so_unit_config':return {data:{multi:false,units:[],sessions:[]}};
      case 'so_unit_records':return {data:{reservations:[],tickets:[]}};
      case 'so_pickup_staff':return {data:{orders:[],settings:{enabled:false}}};
      case 'so_staff_analytics':
      case 'so_pickup_analytics':
       if(p.p_days===30)return {data:response(name,30)};
       const result=await new Promise(resolve=>qa.pending.push({days:p.p_days,name,resolve,done:false}));
       qa.replies.push({days:p.p_days,name});return result;
      default:throw Error('unexpected mock RPC '+name);
     }
    }};
   await (await mod('data-loading')).load();
  });
  const main=page.locator('#root'),select=main.locator('#analytics-days');
  const exportCSV=main.getByRole('button',{name:'下載 Excel 相容 CSV'});
  const save=async()=>{
   const [download]=await Promise.all([page.waitForEvent('download'),exportCSV.click()]);
   return {filename:download.suggestedFilename(),csv:await readFile(await download.path(),'utf8')};
  };
  await main.getByText('3023',{exact:true}).first().waitFor();
  await select.selectOption('7');
  await page.waitForFunction(()=>window.qa.pending.filter(x=>x.days===7).length===2);
  if(await exportCSV.isEnabled()){
   const old=await save();
   assert.fail('still allows export while loading: '+old.filename+' has previous 30-day data: '+old.csv.includes('3023'));
  }
  assert.equal(await main.getByText('3023',{exact:true}).count(),0,'earlier range must be hidden during load');
  await select.selectOption('90');
  await page.waitForFunction(()=>window.qa.pending.filter(x=>x.days===90).length===2);
  await page.evaluate(()=>window.qa.resolve(90));
  await main.getByText('9023',{exact:true}).first().waitFor();
  const downloaded=await save();assert.equal(downloaded.filename,'LINE_fixture-shop_90days.csv');
  assert.match(downloaded.csv,/2026-12-07,9023,17,4,446/);
  await page.evaluate(()=>window.qa.resolve(7));
  await page.waitForFunction(()=>window.qa.replies.filter(x=>x.days===7).length===2);
  assert.equal(await select.inputValue(),'90');
  assert.equal(await main.getByText('723',{exact:true}).count(),0,'late 7-day result must not replace 90-day report');
  assert.match((await save()).csv,/2026-12-07,9023,17,4,446/);
  await select.selectOption('7');
  await page.waitForFunction(()=>window.qa.pending.filter(x=>x.days===7&&!x.done).length===2);
  await page.evaluate(()=>window.qa.resolve(7,'partial'));
  await main.getByRole('alert').filter({hasText:/網路連線異常/}).waitFor();
  assert.equal(await main.getByText('9023',{exact:true}).count(),0,'failed query must not reuse previous totals');
  assert.equal(await exportCSV.isDisabled(),true);
  await main.getByRole('button',{name:'重新查詢營運分析'}).click();
  await page.waitForFunction(()=>window.qa.pending.filter(x=>x.days===7&&!x.done).length===2);
  await page.evaluate(()=>window.qa.resolve(7,'duplicate'));
  await main.getByRole('alert').filter({hasText:'營運分析回傳不完整'}).waitFor();
  assert.equal(await exportCSV.isDisabled(),true,'duplicate report dates cannot export');
  if(process.env.EVIDENCE_PREFIX)await page.screenshot({path:process.env.EVIDENCE_PREFIX+width+'.png',fullPage:true});
  await main.getByRole('button',{name:'重新查詢營運分析'}).click();
  await page.waitForFunction(()=>window.qa.pending.filter(x=>x.days===7&&!x.done).length===2);
  await page.evaluate(()=>window.qa.resolve(7,'empty'));
  await main.getByText('這個區間尚無營運紀錄。',{exact:true}).waitFor();
  assert.equal(await exportCSV.isEnabled(),true,'an authoritative empty report may export column headers');
  const empty=await save();assert.equal(empty.filename,'LINE_fixture-shop_7days.csv');
  assert.match(empty.csv,/^\uFEFF日期/);
  assert.doesNotMatch(empty.csv,/2026-12/);
  assert.equal(errors.length,0,errors.join('; '));
  console.log(width+'x'+height+' PASS: latest range wins; CSV matches; partial failure hides data; retry distinguishes real empty');
  }catch(e){failures.push(e);console.error(width+'x'+height+' FAIL:',e.message)}
  finally{await ctx.close()}
 }
}finally{await browser.close()}
if(failures.length)process.exitCode=1;
