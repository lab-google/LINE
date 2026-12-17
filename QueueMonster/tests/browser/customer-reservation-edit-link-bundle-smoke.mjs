import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

const dist=path.resolve(process.argv[2]),origin='https://qm-reservation-edit.invalid';
const id='11111111-1111-4111-8111-111111111111',first='22222222-2222-4222-8222-222222222222',second='33333333-3333-4333-8333-333333333333';
const originalDay='2026-12-08',otherDay='2026-12-09';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failed=[];
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const mode of ['direct-window','normal-window','direct-standard','not-owned','ended']){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  const resumes=[],unexpected=[],errors=[];
  try{
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4500);
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    const answer=(json,status=200)=>route.fulfill({headers,json,status});
    if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')return route.fulfill({headers,contentType:'text/javascript',body:"export const createClient=(_url,_key,opt)=>opt?.auth?.storageKey?window.fixtureCustomer:window.fixtureOperator"});
    if(u.pathname==='/functions/v1/line-bridge'){
     if(req.method()==='OPTIONS')return answer({});
     const action=u.searchParams.get('action')||req.postDataJSON()?.action;
     if(action==='config')return answer({liffId:'1234567890-Fixture',merchantOaConnected:false});
     if(action==='resume'){resumes.push(action);return answer({linked:true,displayName:'合成預約顧客',isFollowing:false});}
     unexpected.push('unexpected intercepted bridge request '+action);return answer({},403);
    }
    if(u.origin!==origin)return route.abort();
    const f=path.resolve(dist,'.'+u.pathname);
    if(!f.startsWith(dist+path.sep))return route.abort();
    try{
      const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
      return route.fulfill({contentType:types[path.extname(f)]||'application/octet-stream',body:await readFile(f)});
    }catch{return route.fulfill({status:404,body:'not found'});}
   });
   await page.clock.install({time:new Date('2026-12-07T03:30:00Z')});
   await page.addInitScript(({id,first,second,mode,originalDay,otherDay})=>{
    if(location.origin!=='https://qm-reservation-edit.invalid')return;
    const user={id:'isolated-customer-id',is_anonymous:true},session={user,access_token:'synthetic-not-real'};
    const auth={getSession:async()=>({data:{session}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
    window.fixtureOperator={auth:{...auth,getSession:async()=>({data:{session:null}})}};
    const unit=mode.endsWith('window'),owned=mode!=='not-owned';
    const shop={slug:'fixture-clinic',name:'隔離預約門市',modules:{reservation:true},onboarding_complete:true};
    const appointment={id,number:'B-019',day:originalDay,time:'15:00',name:'合成預約顧客',party:2,status:mode==='ended'?'CANCELLED':'CONFIRMED',phone:'0912345678',created_at:'2026-12-07T02:00:00Z',selected_items:[],...(unit?{session_id:first}:{})};
    const records=owned?[appointment]:[];
    const channel={on(){return this},subscribe(fn){fn('SUBSCRIBED');return this}};
    const qa=window.qa={calls:[],unexpected:[]};
    const result=data=>({data});
    window.fixtureCustomer={auth,channel:()=>channel,removeChannel:async()=>{},
     rpc:async(name,p={})=>{
      qa.calls.push({name,...p});
      switch(name){
       case 'so_site_header_identity':return result({display_name:appointment.name});
       case 'so_unit_public_board':return result({shop:shop.name});
       case 'so_public_state':return result({tenant:shop,my_reservations:records,my_tickets:[],menu_items:[],slots:[{time:'15:00',available:3}]});
       case 'so_get_customer_homepage':case 'so_customer_booking_confirmation':return result({});
       case 'so_public_announcements':return result([]);
       case 'so_customer_cross_store_overview':return result({reservations:[],tickets:[],orders:[]});
       case 'so_unit_config':return result({multi:unit,units:unit?[{id:'test-window',name:'第二診',active:true}]:[],
        sessions:unit?[{id:p.p_date===otherDay?second:first,unit_id:'test-window',name:p.p_date===otherDay?'次日看診':'原預約場次',
         active:true,date:p.p_date,start:p.p_date===otherDay?'16:00':'15:00',end:p.p_date===otherDay?'17:00':'16:00',capacity:4,booked:2}]:[]});
       case 'so_unit_records':return result({reservations:[],tickets:[]});
       case 'so_pickup_public':return result({day:p.p_date,settings:{enabled:false,schedule_mode:'REQUIRED'},items:[],orders:[],slots:[]});
       case 'so_customer_edit_session_booking':case 'so_customer_edit_booking_with_items':
        // Exercise the real confirmed action without changing any record or sending a notice.
        return result({changed:false});
       default:qa.unexpected.push(name);return {error:{message:'unexpected synthetic RPC '+name}};
      }
     }};
   },{id,first,second,mode,originalDay,otherDay});
   await page.goto(origin+'/index.html?view=customer&merchant=fixture-clinic&tab=mine&manage=reservation&item='+id+'&mode='+(mode==='normal-window'?'view':'edit'));
   const root=page.locator('#root'),edit=root.getByRole('button',{name:'編輯預約',exact:true}),time=root.locator('#edit-book-time');
   await root.getByRole('heading',{name:'我的預約紀錄',exact:true}).waitFor();
   const editable=!['not-owned','ended'].includes(mode);
   if(!editable){
    if(mode==='not-owned')await root.getByText('目前沒有預約紀錄。',{exact:true}).waitFor();
    else await root.getByText('預約 B-019 '+originalDay+' 15:00',{exact:true}).waitFor();
    assert.equal(await edit.count(),0);
    assert.equal(await time.count(),0);
   }else{
    if(mode==='normal-window')await edit.click();
    await time.waitFor();
    const windowed=mode.endsWith('window'),request=windowed?'so_customer_edit_session_booking':'so_customer_edit_booking_with_items';
    assert.equal(await time.inputValue(),windowed?first:'15:00','the entry must immediately select the original reservation identifier');
    const primary=root.getByRole('button',{name:'儲存預約修改',exact:true});
    if(mode==='direct-window'){
     await root.locator('#edit-book-date').fill(otherDay);
     await time.locator('option[value="'+second+'"]').waitFor({state:'attached'});
     await time.selectOption(second);
    }
    assert.equal(await primary.isEnabled(),true);
    await primary.click();
    await page.locator('#action-feedback').getByText('預約資料沒有變更',{exact:true}).waitFor();
    const got=await page.evaluate(name=>qa.calls.find(row=>row.name===name),request);
    assert.equal(got.p_slug,'fixture-clinic');assert.equal(got.p_booking_id,id);
    if(windowed){
     assert.equal(got.p_session_id,mode==='direct-window'?second:first);
     assert.ok(await page.evaluate(date=>qa.calls.some(row=>row.name==='so_unit_config'&&row.p_date===date),originalDay));
    }else assert.equal(got.p_time,'15:00');
   }
   assert.ok(resumes.length>0,'application must resume its own verified session through the intercepted bridge');
   assert.equal(await page.evaluate(()=>qa.calls.filter(x=>x.name==='so_customer_edit_session_booking'||x.name==='so_customer_edit_booking_with_items').length),editable?1:0);
   assert.deepEqual(await page.evaluate(()=>qa.unexpected),[]);
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log(width+'x'+height+' '+mode+' PASS');
  }catch(error){failed.push(error);console.error(width+'x'+height+' '+mode+' FAIL: '+error.message);}
  finally{await ctx.close();}
 }
}finally{await browser.close();}
if(failed.length)process.exitCode=1;
