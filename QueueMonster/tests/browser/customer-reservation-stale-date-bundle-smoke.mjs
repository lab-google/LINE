import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

const dist=path.resolve(process.argv[2]),origin='https://qm-reservation-date-race.invalid';
const id='11111111-1111-4111-8111-111111111111',first='22222222-2222-4222-8222-222222222222',second='33333333-3333-4333-8333-333333333333';
const originalDay='2026-12-08',otherDay='2026-12-09',dayB='2026-12-10';
const latestId='44444444-4444-4444-8444-444444444444',staleId='55555555-5555-4555-8555-555555555555';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failed=[];
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const mode of ['stale-success-plain','stale-error-plain','stale-success-window','stale-error-window']){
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
   await page.addInitScript(({id,first,second,mode,originalDay,otherDay,dayB,latestId,staleId})=>{
    if(location.origin!=='https://qm-reservation-date-race.invalid')return;
    const user={id:'isolated-customer-id',is_anonymous:true},session={user,access_token:'synthetic-not-real'};
    const auth={getSession:async()=>({data:{session}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
    window.fixtureOperator={auth:{...auth,getSession:async()=>({data:{session:null}})}};
    const unit=mode.endsWith('window');
    const shop={slug:'fixture-clinic',name:'隔離預約門市',modules:{reservation:true},onboarding_complete:true};
    const appointment={id,number:'B-019',day:originalDay,time:'15:00',name:'合成預約顧客',party:2,status:'CONFIRMED',phone:'0912345678',created_at:'2026-12-07T02:00:00Z',selected_items:[],...(unit?{session_id:first}:{})};
    const records=[appointment];
    const channel={on(){return this},subscribe(fn){fn('SUBSCRIBED');return this}};
    const qa=window.qa={calls:[],unexpected:[],lookups:[],completed:[]};
    const holding=(proc,date)=>(date===otherDay||date===dayB)&&proc===(unit?'so_unit_config':'so_public_state');
    const lookup=async date=>{
      const index=qa.lookups.length;
      const kind=await new Promise(resolve=>qa.lookups.push({index,date,resolve}));
      qa.completed.push(index);
      if(kind==='error')return {error:{message:'延遲回來的舊讀取錯誤'}};
      const newer=kind==='new',slot=newer?'17:00':'16:00',sessionId=newer?latestId:staleId;
      return unit?{data:{multi:true,units:[{id:'test-window',name:'第二診',active:true}],
       sessions:[{id:sessionId,unit_id:'test-window',name:newer?'最新可用場次':'不再可用的舊場次',active:true,date,start:slot,end:'18:00',capacity:4,booked:1}]}}:
       {data:{tenant:shop,my_reservations:records,my_tickets:[],menu_items:[],slots:[{time:slot,available:3}]}};
    };
    const result=data=>({data});
    window.fixtureCustomer={auth,channel:()=>channel,removeChannel:async()=>{},
     rpc:async(name,p={})=>{
      qa.calls.push({name,...p});
      if(holding(name,p.p_date))return await lookup(p.p_date);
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
   },{id,first,second,mode,originalDay,otherDay,dayB,latestId,staleId});
   await page.goto(origin+'/index.html?view=customer&merchant=fixture-clinic&tab=mine&manage=reservation&item='+id+'&mode=edit');
   const root=page.locator('#root'),date=root.locator('#edit-book-date'),time=root.locator('#edit-book-time');
   const save=root.getByRole('button',{name:'儲存預約修改',exact:true});
   await time.waitFor();
   assert.equal(await date.inputValue(),originalDay);
   const settle=async (n,kind)=>{
    await page.evaluate(({n,kind})=>qa.lookups[n].resolve(kind),{n,kind});
    await page.waitForFunction(n=>qa.completed.includes(n),n);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   };
   const switchTo=async (value,count)=>{
    await date.fill(value);
    await page.waitForFunction(n=>qa.lookups.length===n,count);
   };
   await switchTo(otherDay,1);
   await switchTo(dayB,2);
   await switchTo(otherDay,3);
   assert.deepEqual(await page.evaluate(()=>qa.lookups.map(x=>x.date)),[otherDay,dayB,otherDay]);
   await settle(1,'new');
   const stillLoading=await root.getByText('正在讀取可預約時段…',{exact:true}).isVisible();
   await settle(2,'new');
   const unit=mode.endsWith('window'),selected=unit?latestId:'17:00';
   await time.locator('option[value="'+selected+'"]').waitFor({state:'attached'});
   await time.selectOption(selected);
   await settle(0,mode.includes('error')?'error':'stale');
   assert.equal(await time.inputValue(),selected,'a slow earlier A response erased the newer A selection');
   assert.equal(await page.getByText(/延遲回來的舊讀取錯誤/).count(),0,'a slow earlier failure must not repaint the current schedule');
   assert.equal(stillLoading,true,'an obsolete B response cannot end loading while the new A request is pending');
   await save.click();
   await page.locator('#action-feedback').getByText('預約資料沒有變更',{exact:true}).waitFor();
   const got=await page.evaluate(name=>qa.calls.find(x=>x.name===name),
    unit?'so_customer_edit_session_booking':'so_customer_edit_booking_with_items');
   assert.equal(got.p_booking_id,id);
   assert.equal(unit?got.p_session_id:got.p_time,selected);
   assert.ok(resumes.length>0,'application must resume its own verified session through the intercepted bridge');
   assert.equal(await page.evaluate(()=>qa.calls.filter(x=>x.name==='so_customer_edit_session_booking'||x.name==='so_customer_edit_booking_with_items').length),1);
   assert.deepEqual(await page.evaluate(()=>qa.unexpected),[]);
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log(width+'x'+height+' '+mode+' PASS');
  }catch(error){failed.push(error);console.error(width+'x'+height+' '+mode+' FAIL: '+error.message);}
  finally{await ctx.close();}
 }
}finally{await browser.close();}
if(failed.length)process.exitCode=1;
