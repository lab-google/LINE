import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

// Exercise native booking screens and both exact write paths with synthetic RPC receipts only.
const source=fileURLToPath(new URL('../../saas/',import.meta.url)),origin='https://booking-fixture.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[];
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const multi of [false,true]){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  try{
   const page=await ctx.newPage();
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')
     return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'export const createClient=()=>{throw Error("real network client not permitted")}'});
    if(u.origin!==origin)return r.abort();
    const file=path.resolve(source,'.'+u.pathname);
    if(!file.startsWith(source))return r.abort();
    if(u.pathname==='/index.html'){
     const doc=await readFile(file,'utf8');
     return r.fulfill({contentType:'text/html',body:doc.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
    }
    const types={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
    try{return await r.fulfill({contentType:types[path.extname(file)]||'application/octet-stream',body:await readFile(file)})}catch{return r.abort()}
   });
   await page.goto(origin+'/index.html?view=customer&merchant=fixture-shop&tab=reserve');
   const {future}=await page.evaluate(async multi=>{
    const mod=async name=>import('./app/'+name+'.js');
    for(const [file,fn] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['data-loading','initializeDataLoading'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents']])(await mod(file))[fn]();
    const {lineState:l}=await mod('state/lineState');
    const {taipei}=await mod('shared-ui');
    const today=taipei(),next=new Date(today+'T12:00:00Z');
    next.setUTCDate(next.getUTCDate()+1);
    const future=next.toISOString().slice(0,10);
    window.qa={calls:[],inserted:[],replyLost:0};
    l.lineLinkStatus='linked';l.lineLinkAttempted=true;l.lineDisplayName='QA 顧客';
    const tenant={name:'QA 預約與候位門市',slug:'fixture-shop',modules:{reservation:true,queue:true,calling:true}};
    l.supa={auth:{getSession:async()=>({data:{session:{access_token:'fixture',user:{id:'fixture-guest',is_anonymous:true}}}})},
     rpc:async(name,p={})=>{
      window.qa.calls.push({name,...p});
      switch(name){
       case 'so_unit_public_board':return {data:{shop:tenant.name}};
       case 'so_public_state':return {data:{tenant,waiting:1,current:p.p_date===today?'Q-TODAY':'Q-WRONG-DATE',menu_items:[],my_reservations:window.qa.inserted.map(r=>r.record),my_tickets:[]}};
       case 'so_get_customer_homepage':return {data:{}};
       case 'so_public_announcements':return {data:[]};
       case 'so_customer_booking_confirmation':return {data:{require_confirmation:true}};
       case 'so_customer_cross_store_overview':return {data:{reservations:[],tickets:[]}};
       case 'so_unit_config':return {data:{multi,units:multi?[{id:'qa-room',name:'QA 窗口',active:true}]:[],sessions:multi?['15:00','16:00'].map((start,j)=>({id:j?'qa-window-b':'qa-window-a',unit_id:'qa-room',active:true,capacity:5,booked:0,date:p.p_date,start,end:j?'17:00':'16:00',name:j?'B 場次':'A 場次'})):[]}};
       case 'so_unit_records':return {data:{reservations:[],tickets:[]}};
       case 'so_pickup_public':return {data:{day:p.p_date,settings:{enabled:false,schedule_mode:'REQUIRED'},items:[],orders:[],slots:[]}};
       case 'so_service_slot_availability':return {data:{slots:['15:00','16:00'].map(time=>({time,available:5}))}};
       case 'so_book_with_contact_once':
       case 'so_unit_book_once': {
        const time=p.p_time||(p.p_session_id==='qa-window-a'?'15:00':'16:00');
        if(time==='16:00')return {error:{message:'此時段已滿，請改選時間。'}};
        const previous=window.qa.inserted.find(row=>row.request===p.p_request_id);
        if(previous)return {data:{id:previous.record.id,status:'CONFIRMED',replayed:true}};
        const id='00000000-0000-4000-8000-00000000000'+(window.qa.inserted.length+1);
        const record={id,number:'Q'+(window.qa.inserted.length+1),status:'CONFIRMED',party:p.p_party,time,day:p.p_date||future,
         name:p.p_name,phone:p.p_phone,selected_items:[]};
        window.qa.inserted.push({request:p.p_request_id,record});
        window.qa.replyLost++;
        return {error:{message:'fixture response timeout'}};
       }
       default:throw Error('unexpected fixture RPC '+name);
      }
     }};
    await (await mod('data-loading')).load();
    return {future};
   },multi);
   const select=async t=>multi
    ?page.locator('#unit-session').selectOption(t==='15:00'?'qa-window-a':'qa-window-b')
    :page.locator('button[data-slot="'+t+'"]').click();
   const review=page.locator('button[data-act="'+(multi?'unit-book-review':'book')+'"]');
   const final=page.locator('button[data-act="'+(multi?'unit-book-final':'book-final')+'"]');
   const back=page.locator('button[data-act="'+(multi?'unit-book-back':'book-back')+'"]');
   const requests=()=>page.evaluate(()=>window.qa.calls.filter(x=>['so_book_with_contact_once','so_unit_book_once'].includes(x.name)));
   await page.locator('#customer-day').fill(future);
   await page.waitForFunction(date=>window.qa.calls.some(x=>x.name==='so_unit_config'&&x.p_date===date),future);
   await select('15:00');
   await page.locator('#customer-book-name').fill('QA 客人');
   await page.locator('#customer-book-phone').fill('0912345678');
   await review.click();await final.click();
   await page.getByText('網路連線異常，請檢查網路後再試一次。',{exact:true}).first().waitFor();
   await back.click();await select('16:00');await review.click();await final.click();
   await page.getByText('此時段已滿，請改選時間。',{exact:true}).first().waitFor();
   await back.click();await select('15:00');await review.click();await final.click();
   await page.waitForFunction(()=>window.qa.calls.filter(x=>['so_book_with_contact_once','so_unit_book_once'].includes(x.name)).length===3);
   const [a,b,again]=await requests();
   assert.ok(a.p_request_id&&b.p_request_id&&again.p_request_id);
   assert.notEqual(a.p_request_id,b.p_request_id,'different slots must not share an ID');
   assert.equal(again.p_request_id,a.p_request_id,'switching to B must not erase pending A identity');
   assert.equal(await page.evaluate(()=>window.qa.inserted.length),1,'the fixture must persist just one actual reservation for A');
   await page.getByText(multi?/已找到先前的預約/:/系統沒有重複建立第二筆/).first().waitFor();
   assert.equal(errors.length,0,errors.join('; '));
   console.log(width+'x'+height+' '+(multi?'service-unit':'standard')+' PASS: A saved/reply lost, B blocked, A replayed with its original ID and only one reservation');
  }catch(error){failures.push(error);console.error(width+'x'+height+' '+(multi?'service-unit':'standard')+' FAIL:',error.message)}
  finally{await ctx.close()}
 }
}finally{await browser.close()}
if(failures.length)process.exitCode=1;
