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
  await page.goto(origin+'/index.html?view=staff&merchant=fixture-shop&tab=orders');
  await page.evaluate(async()=>{
   const mod=async name=>import('./app/'+name+'.js');
   for(const [file,fn] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents']])(await mod(file))[fn]();
   const {lineState}=await mod('state/lineState');
   const user={id:'fixture-owner',email:'owner@example.invalid'},slug='fixture-shop';
   const tenant={name:'QA 測試門市',slug,modules:{reservation:true,queue:true,calling:true,pickup:true},onboarding_complete:true};
   const qa=window.qa={calls:[],pending:[],responses:[]};
   const order=(number,status)=>({id:'id-'+number,number,status,pickup_at:'2026-12-07 16:00',prepare_at:'2026-12-07 15:40',
     can_prepare:true,items:[{name:'蛋餅',qty:2}],total:80});
   lineState.lineConfig={};lineState.lineConfigSlug=slug;
   const history=(page,total,orders)=>({data:{page,page_size:25,total,orders}});
   let closedFails=true, partial=true;
   lineState.supa={auth:{getSession:async()=>({data:{session:{user}}})},
    rpc:async(name,p={})=>{
     qa.calls.push({name,...p});
     switch(name){
      case 'so_my_context':return {data:{memberships:[{slug,role:'OWNER'}]}};
      case 'so_staff_state':return {data:{role:'OWNER',tenant}};
      case 'so_staff_worklist':return {data:{pending_reservations:[],active_tickets:[]}};
      case 'so_get_booking_policy':return {data:{}};
      case 'so_unit_config':return {data:{multi:false,units:[],sessions:[]}};
      case 'so_unit_records':return {data:{reservations:[],tickets:[]}};
      case 'so_pickup_staff':return {data:{orders:[order('LIVE-008','PREPARING')],settings:{enabled:true},can_update:true}};
      case 'so_pickup_history':{
       if(p.p_filter==='closed'&&closedFails){closedFails=false;return {error:{message:'fixture 歷史暫時離線'}}}
       if(p.p_filter==='closed'&&partial){partial=false;return history(1,26,[])}
       if(p.p_filter==='closed')return history(p.p_page,26,p.p_page===1
        ? Array.from({length:25},(_,i)=>order('DONE-P'+String(i+1).padStart(3,'0'),'PICKED_UP'))
        : [order('DONE-P026','PICKED_UP')]);
       if(p.p_filter==='all'){
        const result=await new Promise(resolve=>qa.pending.push(()=>resolve(history(1,1,[order('STALE-ALL','PICKED_UP')]))));
        qa.responses.push('all');return result;
       }
       return history(1,0,[]);
      }
      default:throw Error('unexpected read-only fixture RPC '+name);
     }
    }};
   await (await mod('data-loading')).load();
  });
  const main=page.locator('#root'),panel=main.locator('.pickup-history-panel');
  const live=main.getByText('LIVE-008',{exact:true});
  await live.waitFor();
  assert.equal(await panel.getByText('目前沒有符合條件的訂單。',{exact:true}).count(),0,
    'failed history was incorrectly presented as a successful result with 0 rows');
  await panel.getByRole('alert').filter({hasText:/暫時無法讀取歷史訂單/}).waitFor();
  const staffRequests=await page.evaluate(()=>window.qa.calls.filter(c=>c.name==='so_pickup_staff').length);
  await panel.getByRole('button',{name:'重新查詢歷史訂單'}).click();
  await panel.getByRole('alert').filter({hasText:/暫時無法讀取歷史訂單/}).waitFor();
  assert.equal(await panel.getByText('目前沒有符合條件的訂單。',{exact:true}).count(),0);
  assert.equal(await live.isVisible(),true);
  if(process.env.EVIDENCE_PREFIX)await page.screenshot({path:process.env.EVIDENCE_PREFIX+width+'.png',fullPage:true});
  await panel.getByRole('button',{name:'重新查詢歷史訂單'}).click();
  await panel.getByText('DONE-P001',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'下一頁'}).click();
  await panel.getByText('DONE-P026',{exact:true}).waitFor();
  assert.equal(await panel.getByRole('button',{name:'下一頁'}).isDisabled(),true);
  await panel.getByRole('button',{name:'全部',exact:true}).click();
  await page.waitForFunction(()=>window.qa.pending.length===1);
  assert.equal(await panel.getByText('DONE-P026',{exact:true}).count(),0,'loading another filter must hide previous results');
  await panel.getByRole('status').filter({hasText:/正在查詢歷史訂單/}).waitFor();
  await panel.getByRole('button',{name:'進行中',exact:true}).click();
  await panel.getByText('目前沒有符合條件的訂單。',{exact:true}).waitFor();
  assert.match(await panel.locator('summary').innerText(),/0 筆/);
  await page.evaluate(()=>window.qa.pending.shift()());
  await page.waitForFunction(()=>window.qa.responses.includes('all'));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await panel.getByText('STALE-ALL',{exact:true}).count(),0,'older all-filter response cannot replace active-filter result');
  assert.equal(await panel.getByRole('button',{name:'進行中',exact:true}).getAttribute('aria-pressed'),'true');
  assert.match(await panel.locator('summary').innerText(),/0 筆/);
  assert.equal(await live.isVisible(),true,'history retry must not blank live orders');
  assert.equal(await page.evaluate(()=>window.qa.calls.filter(c=>c.name==='so_pickup_staff').length),staffRequests,
    'paging and retry should query history only');
  assert.equal(errors.length,0,errors.join('; '));
  console.log(width+'x'+height+' PASS: history failure never shows zero; retry, paging, true empty and stale response are isolated from live orders');
  }catch(e){failures.push(e);console.error(width+'x'+height+' FAIL:',e.message)}
  finally{await ctx.close()}
 }
}finally{await browser.close()}
if(failures.length)process.exitCode=1;
