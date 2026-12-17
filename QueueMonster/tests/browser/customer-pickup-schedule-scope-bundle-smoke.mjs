import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

const dist=path.resolve(process.argv[2]),origin='https://qm-pickup-schedule.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failed=[];
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const mode of ['method-revert','late-date','late-date-error','current-error']){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  const resumes=[],unexpected=[],errors=[];
  let pageRef,stage="startup";
  try{
   const page=pageRef=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4500);
   const dialogs=[];page.on('dialog',dialog=>{dialogs.push(dialog.message());void dialog.dismiss();});
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    const answer=(json,status=200)=>route.fulfill({headers,json,status});
    if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')return route.fulfill({headers,contentType:'text/javascript',body:"export const createClient=(_url,_key,opt)=>opt?.auth?.storageKey?window.fixtureCustomer:window.fixtureOperator"});
    if(u.pathname==='/functions/v1/line-bridge'){
     if(req.method()==='OPTIONS')return answer({});
     const action=u.searchParams.get('action')||req.postDataJSON()?.action;
     if(action==='config')return answer({liffId:'1234567890-Fixture',merchantOaConnected:false});
     if(action==='resume'){resumes.push(action);return answer({linked:true,displayName:'合成訂餐顧客',isFollowing:false});}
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
   await page.clock.install({time:new Date('2026-12-07T02:00:00Z')});
   const today='2026-12-07',tomorrow='2026-12-08';
   await page.addInitScript(({mode,today,tomorrow})=>{
    if(location.origin!=='https://qm-pickup-schedule.invalid')return;
    const user={id:'isolated-customer-id',is_anonymous:true},session={user,access_token:'synthetic-not-real'};
    const auth={getSession:async()=>({data:{session}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
    window.fixtureOperator={auth:{...auth,getSession:async()=>({data:{session:null}})}};
    const shop={slug:'fixture-cafe',name:'隔離訂餐門市',modules:{pickup:true},onboarding_complete:true};
    const channel={on(){return this},subscribe(fn){fn('SUBSCRIBED');return this}};
    const qa=window.qa={calls:[],unexpected:[],parked:[],completed:[],holdImmediate:false};
    const ok=data=>({data});
    const existing=[{id:'22222222-2222-4222-8222-222222222222',number:'P-QA-015',status:'NEW',total:40,
     created_at:new Date().toISOString(),pickup_at:'2026-12-07 11:00',items:[{name:'既有餐點',qty:1}]}];
    const reply=date=>ok({settings:{enabled:true,schedule_mode:'OPTIONAL',open_now:true,prep_minutes:10},
      items:[{id:'11111111-1111-4111-8111-111111111111',name:'合成蛋餅',price:40,pickup_options:[],
       description:date===today?'今日備料':'明日備料'}],orders:existing,
      slots:[{time:date===today?'11:00':'13:00',left:4}]});
    window.fixtureCustomer={auth,channel:()=>channel,removeChannel:async()=>{},
     rpc:async(name,p={})=>{
      qa.calls.push({name,...p});
      switch(name){
       case 'so_site_header_identity':return ok({display_name:'合成訂餐顧客'});
       case 'so_unit_public_board':return ok({shop:shop.name});
       case 'so_public_state':return ok({tenant:shop,my_reservations:[],my_tickets:[],menu_items:[],slots:[]});
       case 'so_get_customer_homepage':case 'so_customer_booking_confirmation':return ok({});
       case 'so_public_announcements':return ok([]);
       case 'so_customer_cross_store_overview':return ok({reservations:[],tickets:[],orders:[]});
       case 'so_unit_config':return ok({multi:false,units:[],sessions:[]});
       case 'so_unit_records':return ok({reservations:[],tickets:[]});
       case 'so_pickup_public':{
        if(p.p_slug!==shop.slug||![today,tomorrow].includes(p.p_date)){qa.unexpected.push('wrong catalog date or shop');return {error:{message:'fixture wrong catalog'}};}
        const slow=mode==='method-revert'?p.p_date===today&&qa.holdImmediate:p.p_date===tomorrow&&!qa.completed.length;
        if(slow){
         const step=qa.parked.length;
         await new Promise(resolve=>qa.parked.push({date:p.p_date,resolve}));
         qa.completed.push(step);
         if(mode==='late-date-error'||mode==='current-error')return {error:{message:'遲到的明日讀取錯誤'}};
        }
        const response=reply(p.p_date);return {...response,data:{...response.data,day:p.p_date}};
       }
       case 'so_pickup_my_orders':return ok({orders:existing,total:1});
       default:qa.unexpected.push(name);return {error:{message:'unexpected synthetic RPC '+name}};
      }
     }};
   },{mode,today,tomorrow});
   await page.goto(origin+'/index.html?view=customer&merchant=fixture-cafe&tab=order');
   const root=page.locator('#root'),date=root.getByLabel('取餐日期',{exact:true}),time=root.getByLabel('取餐時間',{exact:true});
   const add=root.getByRole('button',{name:'增加 合成蛋餅',exact:true});
   const now=root.getByRole('button',{name:'立即取餐',exact:true});
   const scheduled=root.getByRole('button',{name:'預約指定時間',exact:true});
   const note=root.locator('#pickup-note');
   const next=root.getByRole('button',{name:'下一步：確認訂單內容',exact:true});
   const review=root.getByRole('group',{name:'確認訂餐內容',exact:true});
   await add.click();
   await root.locator('#pickup-customer-phone').fill('0912345678');
   await note.fill('保留原訂餐草稿');
   let layoutWasLocked=false,cancelWasKept=false;
   if(mode==='method-revert'){
    await date.fill(tomorrow);
    await root.getByText('明日備料',{exact:true}).waitFor();
    await page.evaluate(()=>{qa.holdImmediate=true});
    stage='immediate must pend';
    await now.click();
    await page.waitForFunction(()=>qa.parked.length===1);
    layoutWasLocked=(await add.count())===0&&(await next.count())===0;
    cancelWasKept=(await root.getByRole('button',{name:'取消訂單',exact:true}).count())===1;
    await page.evaluate(()=>{qa.holdImmediate=false});
    stage='scheduled selected again';
    await scheduled.click();
    await root.getByText('明日備料',{exact:true}).waitFor();
   }else{
    await date.fill(tomorrow);
    await page.waitForFunction(()=>qa.parked.length===1);
    layoutWasLocked=(await add.count())===0&&(await next.count())===0;
    cancelWasKept=(await root.getByRole('button',{name:'取消訂單',exact:true}).count())===1;
    if(mode!=='current-error'){
     await now.click();
     await root.getByText('今日備料',{exact:true}).waitFor();
     assert.equal(await date.count(),0,'last selected method is immediate');
    }
   }
   stage="release stale request";
   await page.evaluate(()=>qa.parked[0].resolve());
   await page.waitForFunction(()=>qa.completed.includes(0));
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   if(mode==='current-error'){
    assert.equal(await root.getByRole('button',{name:'重新讀取取餐菜單',exact:true}).count(),1,
      'the selected date failed but the app left the old menu and no recovery');
    assert.equal(await add.count(),0);
    await root.getByRole('button',{name:'重新讀取取餐菜單',exact:true}).click();
    await root.getByText('明日備料',{exact:true}).waitFor();
    assert.equal(await date.inputValue(),tomorrow);
    await time.selectOption('13:00');
   }else if(mode==='method-revert'){
    assert.equal(await date.count(),1,'a slow immediate request changed the method after the customer chose scheduled again');
    assert.equal(await date.inputValue(),tomorrow);
    await root.getByText('明日備料',{exact:true}).waitFor();
    await time.selectOption('13:00');
   }else{
    assert.equal(await date.count(),0);
    assert.equal(await root.getByText('明日備料',{exact:true}).count(),0,'a slow scheduled-date request overwrote today in immediate mode');
    await root.getByText('今日備料',{exact:true}).waitFor();
   }
   assert.equal(await note.inputValue(),'保留原訂餐草稿');
   await next.click();
   await review.getByText(['method-revert','current-error'].includes(mode)?'預計取餐：2026-12-08 13:00':'預計取餐：立即取餐（以店家接單為準）',{exact:true}).waitFor();
   await review.getByText('餐點：合成蛋餅 × 1',{exact:true}).waitFor();
   await review.getByText('備註：保留原訂餐草稿',{exact:true}).waitFor();
   assert.deepEqual(dialogs,[],'a failed request must not display a blocking or stale alert');
   assert.equal(layoutWasLocked,true,'changing stock date or mode locks review while awaiting its own menu');
   assert.equal(cancelWasKept,true,'fetching a different menu must not conceal the existing order grace cancel');
   assert.deepEqual(await page.evaluate(()=>qa.calls.filter(x=>x.name.startsWith('so_pickup_place_'))),[]);
   assert.ok(resumes.length>0,'application must resume its own verified session through the intercepted bridge');
   assert.deepEqual(await page.evaluate(()=>qa.unexpected),[]);
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log(width+'x'+height+' '+mode+' PASS');
  }catch(error){failed.push(error);console.error(width+'x'+height+' '+mode+' FAIL: '+error.message);
   if(mode==="method-revert")console.error(stage,await pageRef?.evaluate(()=>({parked:qa.parked.length,calls:qa.calls.filter(x=>x.name==="so_pickup_public"),unexpected:qa.unexpected})));}
  finally{await ctx.close();}
 }
}finally{await browser.close();}
if(failed.length)process.exitCode=1;
