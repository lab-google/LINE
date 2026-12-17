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
  await page.goto(origin+'/index.html?view=staff&merchant=fixture-shop&tab=bookings');
  await page.evaluate(async()=>{
   const mod=async name=>import('./app/'+name+'.js');
   for(const [file,fn] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents']])(await mod(file))[fn]();
   const {authState}=await mod('state/authState'),{staffState}=await mod('state/staffState'),{lineState}=await mod('state/lineState');
   const account={id:'fixture-owner',email:'owner@example.invalid'},slug='fixture-shop';
   authState.session={user:account};authState.context={memberships:[{slug,role:'OWNER'}]};
   staffState.staff={role:'OWNER',tenant:{slug,name:'QA 測試門市',onboarding_complete:true,modules:{reservation:true,queue:true,calling:true}}};
   staffState.staffTab='bookings';
   const qa=window.qa={calls:[],pending:[]};
   const reply=(p,count,name)=>({data:{total:count,page:p.p_page,page_size:p.p_page_size,has_more:p.p_page*p.p_page_size<count,
    items:Array.from({length:Math.min(p.p_page_size,count-(p.p_page-1)*p.p_page_size)},(_,i)=>{
     const n=(p.p_page-1)*p.p_page_size+i+1;
     return {id:p.p_search+n,number:name+n,day:'2026-12-07',time:'13:30',name:p.p_search,status:'CONFIRMED',party:2};
    })}});
   qa.complete=value=>{const q=qa.pending.find(q=>q.p.p_search===value&&!q.done);q.done=true;q.resolve(reply(q.p,1,'NEW-B-'))};
   lineState.supa={rpc:async(name,p={})=>{
    if(name!=='so_staff_reservation_search')throw Error('unexpected fixture RPC '+name);
    qa.calls.push({...p});
    if(p.p_search==='缺頁 測試')return {data:{...reply(p,26,'BAD-').data,items:[]}};
    if(p.p_search==='乙 測試'&&p.p_page_size===25)return new Promise(resolve=>qa.pending.push({p,resolve,done:false}));
    return p.p_search==='丙 測試'?reply(p,1,'NEW-C-'):p.p_search==='乙 測試'?reply(p,1,'NEW-B-'):reply(p,26,'OLD-A-');
   }};
   (await mod('staff-layout')).render();
  });
  const main=page.locator('#root');
  const panel=main.locator('details').filter({has:page.locator('summary').getByText('完整預約歷史',{exact:true})});
  await panel.locator('summary').click();
  const field=main.locator('#historical-booking-search'),search=main.getByRole('button',{name:'查詢完整歷史'});
  const exportCSV=main.getByRole('button',{name:'匯出完整搜尋結果 CSV'});
  const next=main.locator('[data-act="historical-next"]');
  const save=async(label)=>{
   const dismiss=page.getByRole('button',{name:'關閉提示'});
   if(await dismiss.isVisible())await dismiss.click();
   try{
    const [download]=await Promise.all([page.waitForEvent('download'),exportCSV.click()]);
    return readFile(await download.path(),'utf8');
   }catch(e){throw Error(label+': '+e.message+'; '+JSON.stringify(await page.evaluate(()=>({calls:window.qa.calls,feedback:document.getElementById('action-feedback')?.innerText}))));}
  };
  await field.fill('甲 測試');await search.click();
  await main.getByText('預約 OLD-A-1　2026-12-07 13:30',{exact:true}).waitFor();
  await next.click();await main.getByText(/預約 OLD-A-26/).waitFor();
  assert.equal(await next.isDisabled(),true);
  await main.locator('[data-act="historical-prev"]').click();
  await main.getByText('預約 OLD-A-1　2026-12-07 13:30',{exact:true}).waitFor();
  assert.match(await save('initial A'),/OLD-A-26/,'all 26 rows across the result must be included in CSV');
  await field.fill('乙 測試');
  if(await exportCSV.isVisible()&&await exportCSV.isEnabled()){
   const old=await save('edited B fired old download');
   assert.fail('changing visible filter still exports previous query OLD-A: '+old.includes('OLD-A-1'));
  }
  assert.equal(await next.isVisible(),false,'the old result cannot paginate after visible filters change');
  await main.getByRole('status').filter({hasText:'查詢條件已變更'}).waitFor();
  await field.fill('甲 測試');
  const status=main.locator('#historical-booking-status'),date=main.locator('#historical-booking-from');
  await status.selectOption('COMPLETED');assert.equal(await exportCSV.isDisabled(),true);
  await status.selectOption('ALL');assert.equal(await exportCSV.isEnabled(),true);
  await date.fill('2026-12-01');assert.equal(await exportCSV.isDisabled(),true);
  await date.fill('');assert.equal(await exportCSV.isEnabled(),true);
  await exportCSV.waitFor();
  assert.match(await save('restored A'),/OLD-A-26/,'restoring the applied filters restores the matching result');

  await field.fill('乙 測試');await search.click();
  await page.waitForFunction(()=>window.qa.pending.some(q=>q.p.p_search==='乙 測試'));
  await field.fill('丙 測試');
  await page.evaluate(()=>window.qa.complete('乙 測試'));
  await main.getByRole('status').filter({hasText:'查詢條件已變更'}).waitFor();
  assert.equal(await field.inputValue(),'丙 測試','completing B must not overwrite the unsubmitted C draft');
  assert.equal(await main.getByText(/NEW-B-1/).isVisible(),false,'B results are not displayed as matching draft C');
  await search.click();await main.getByText(/NEW-C-1/).waitFor();
  const corrected=await save('reconciled C');
  assert.match(corrected,/NEW-C-1/);assert.doesNotMatch(corrected,/OLD-A-|NEW-B-/);
  await field.fill('缺頁 測試');await search.click();
  await main.getByRole('alert').filter({hasText:'預約搜尋分頁和筆數不符'}).waitFor();
  assert.equal(await main.getByText('沒有符合條件的預約。',{exact:true}).count(),0);
  assert.equal(await exportCSV.count(),0);
  if(process.env.EVIDENCE_PREFIX)await page.screenshot({path:process.env.EVIDENCE_PREFIX+width+'.png',fullPage:true});
  const terms=await page.evaluate(()=>window.qa.calls.filter(p=>p.p_page_size===100).map(p=>p.p_search));
  assert.deepEqual(terms,['甲 測試','甲 測試','丙 測試']);
  assert.equal(errors.length,0,errors.join('; '));
  console.log(width+'x'+height+' PASS: complete history draft, paging and exact CSV; pending search keeps edited filters');
  }catch(e){failures.push(e);console.error(width+'x'+height+' FAIL:',e.message)}
  finally{await ctx.close()}
 }
}finally{await browser.close()}
if(failures.length)process.exitCode=1;
