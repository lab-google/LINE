import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

// Exercise the real booking page, rendering, navigation and RPC arguments with only local fixtures.
const source=fileURLToPath(new URL('../../saas/',import.meta.url)),origin='https://booking-fixture.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[];
try{
 for(const [width,height] of [[390,844],[1366,768]]){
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
   const {today,future}=await page.evaluate(async()=>{
    const mod=async name=>import('./app/'+name+'.js');
    for(const [file,fn] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['data-loading','initializeDataLoading'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents']])(await mod(file))[fn]();
    const {lineState:l}=await mod('state/lineState');
    const {taipei}=await mod('shared-ui');
    const today=taipei(),next=new Date(today+'T12:00:00Z');
    next.setUTCDate(next.getUTCDate()+1);
    const future=next.toISOString().slice(0,10);
    window.qa={calls:[],capacity:3,finishedSlots:0};
    l.lineLinkStatus='linked';l.lineLinkAttempted=true;l.lineDisplayName='QA 顧客';
    const tenant={name:'QA 預約與候位門市',slug:'fixture-shop',modules:{reservation:true,queue:true,calling:true}};
    l.supa={auth:{getSession:async()=>({data:{session:{access_token:'fixture',user:{id:'fixture-guest',is_anonymous:true}}}})},
     rpc:async(name,p={})=>{
      window.qa.calls.push({name,...p});
      switch(name){
       case 'so_unit_public_board':return {data:{shop:tenant.name}};
       case 'so_public_state':return {data:{tenant,waiting:1,current:p.p_date===today?'Q-TODAY':'Q-WRONG-DATE',menu_items:[],my_reservations:[],my_tickets:[]}};
       case 'so_get_customer_homepage':return {data:{}};
       case 'so_public_announcements':return {data:[]};
       case 'so_customer_booking_confirmation':return {data:{require_confirmation:true}};
       case 'so_customer_cross_store_overview':return {data:{reservations:[],tickets:[]}};
       case 'so_unit_config':return {data:{multi:false,units:[],sessions:[]}};
       case 'so_unit_records':return {data:{reservations:[],tickets:[]}};
       case 'so_pickup_public':return {data:{day:p.p_date,settings:{enabled:false,schedule_mode:'REQUIRED'},items:[],orders:[],slots:[]}};
       case 'so_service_slot_availability':
        if(window.qa.holdSlots)await new Promise(resolve=>{window.qa.releaseSlots=resolve});
        window.qa.finishedSlots++;
        if(window.qa.slotFailure)return {error:{message:'fixture availability timeout'}};
        return {data:{slots:[{time:'15:00',available:window.qa.capacity}]}};
       default:throw Error('unexpected fixture RPC '+name);
      }
     }};
    await (await mod('data-loading')).load();
    return {today,future};
   });
   const nav=tab=>page.locator('button[data-nav="customer"][data-tab="'+tab+'"]:visible').first();
   const slot=page.locator('button[data-slot="15:00"]');
   const review=page.getByRole('group',{name:'預約二次確認'});
   await page.locator('#customer-day').fill(future);
   await page.waitForFunction(date=>window.qa.calls.some(x=>x.name==='so_service_slot_availability'&&x.p_date===date),future);
   await slot.click();
   await page.locator('#customer-book-name').fill('QA 客人');
   await page.locator('#customer-book-phone').fill('0912345678');
   await page.locator('button[data-act="book"]').click();
   await review.waitFor();
   await nav('queue').click();
   await page.getByText('Q-TODAY',{exact:true}).first().waitFor();
   const afterQueue=await page.evaluate(()=>window.qa.calls.filter(x=>x.name==='so_public_state').at(-1));
   assert.equal(afterQueue.p_date,today,'queue must request the current Taiwan day');
   const unitQueue=await page.evaluate(()=>window.qa.calls.filter(x=>x.name==='so_unit_config').at(-1));
   assert.equal(unitQueue.p_date,today,'unit queue must request the current Taiwan day');
   const slotReads=await page.evaluate(()=>window.qa.finishedSlots);
   await nav('reserve').click();
   await page.waitForFunction(n=>window.qa.finishedSlots>n,slotReads);
   await slot.waitFor();
   assert.equal(await page.locator('#customer-day').inputValue(),future,'checking today’s queue must not replace the booking date');
   assert.equal(await page.locator('#customer-book-name').inputValue(),'QA 客人');
   assert.equal(await page.locator('#customer-book-phone').inputValue(),'0912345678');
   assert.ok((await slot.getAttribute('class')).includes('active'),'chosen slot should remain if available');
   await review.waitFor();
   assert.ok((await review.innerText()).includes(future+'（台灣時間 UTC+8）'));
   // While data is reloading or unavailable, a draft is stored but not submit-ready.
   await nav('queue').click();await page.getByText('Q-TODAY',{exact:true}).first().waitFor();
   await page.evaluate(()=>{window.qa.holdSlots=true;window.qa.slotFailure=true});
   await nav('reserve').click();
   await page.waitForFunction(()=>typeof window.qa.releaseSlots==='function');
   await review.waitFor({state:'detached'});
   assert.equal(await page.locator('button[data-act="book"]').isDisabled(),true,'waiting for fresh slots must disable booking');
   await page.evaluate(()=>{window.qa.holdSlots=false;window.qa.releaseSlots()});
   await page.getByText('網路連線異常，請檢查網路後再試一次。',{exact:true}).waitFor();
   assert.equal(await page.locator('#customer-day').inputValue(),future);
   await page.evaluate(()=>{window.qa.slotFailure=false});
   await page.locator('button[data-act="refresh-service-slots"]').click();
   await review.waitFor();
   assert.ok((await slot.getAttribute('class')).includes('active'),'retry restores the original slot once confirmed available');
   // The merchant can sell the last place while the customer checks the queue.
   await nav('queue').click();await page.getByText('Q-TODAY',{exact:true}).first().waitFor();
   await page.evaluate(()=>{window.qa.capacity=0});
   await nav('reserve').click();
   await page.waitForFunction(()=>document.querySelector('button[data-slot="15:00"]')?.disabled===true);
   assert.equal(await page.locator('#customer-day').inputValue(),future);
   await review.waitFor({state:'detached'});
   assert.equal(await page.locator('button[data-act="book"]').isDisabled(),true,'stale slot may not be submitted');
   await page.evaluate(()=>{window.qa.capacity=3});
   await page.locator('button[data-act="refresh-service-slots"]').click();
   await page.waitForFunction(()=>document.querySelector('button[data-slot="15:00"]')?.disabled===false);
   await slot.click();
   assert.equal(await review.count(),0,'restored capacity must not resurrect the old review after slot was confirmed sold out');
   assert.equal(await page.evaluate(()=>window.qa.calls.filter(x=>x.name.includes('so_book')).length),0);
   assert.equal(errors.length,0,errors.join('; '));
   console.log(width+'x'+height+' PASS: next-day draft retained, today queue correct, errors recover, lost capacity closes stale confirmation');
  }catch(error){failures.push(error);console.error(width+'x'+height+' FAIL:',error.message)}
  finally{await ctx.close()}
 }
}finally{await browser.close()}
if(failures.length)process.exitCode=1;
