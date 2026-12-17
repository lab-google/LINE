import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

const dist=path.resolve(process.argv[2]),origin='https://qm-ticket-progress.invalid';
const first='11111111-1111-4111-8111-111111111111',second='22222222-2222-4222-8222-222222222222';
const missing='33333333-3333-4333-8333-333333333333';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failed=[];
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const mode of ['valid','refresh-error','hold-reads','missing','wrong-receipt','switch']){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  const resumes=[],unexpected=[],errors=[];
  try{
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4500);
   page.on('dialog',dialog=>dialog.accept());
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    const answer=(json,status=200)=>route.fulfill({headers,json,status});
    if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')return route.fulfill({headers,contentType:'text/javascript',body:"export const createClient=(_url,_key,opt)=>opt?.auth?.storageKey?window.fixtureCustomer:window.fixtureOperator"});
    if(u.pathname==='/functions/v1/line-bridge'){
     if(req.method()==='OPTIONS')return answer({});
     const action=u.searchParams.get('action')||req.postDataJSON()?.action;
     if(action==='config')return answer({liffId:'1234567890-Fixture',merchantOaConnected:false});
     if(action==='resume'){resumes.push(action);return answer({linked:true,displayName:'合成候位顧客',isFollowing:false});}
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
   await page.addInitScript(({first,second,missing,mode})=>{
    if(location.origin!=='https://qm-ticket-progress.invalid')return;
    const user={id:'isolated-customer-id',is_anonymous:true},session={user,access_token:'synthetic-not-real'};
    const auth={getSession:async()=>({data:{session}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
    window.fixtureOperator={auth:{...auth,getSession:async()=>({data:{session:null}})}};
    const shop={slug:'fixture-clinic',name:'隔離候位門市',modules:{queue:true,calling:true},onboarding_complete:true};
    const a={id:first,number:'A-014',status:'WAITING',party:2,ahead:3,slug:shop.slug,shop_name:shop.name};
    const b={id:second,number:'B-026',status:'WAITING',party:5,ahead:1,slug:shop.slug,shop_name:shop.name};
    const records=mode==='switch'?[a,b]:[a];
    const channel={on(){return this},subscribe(fn){fn('SUBSCRIBED');return this}};
    const qa=window.qa={calls:[],unexpected:[],reads:[],completed:[]};
    const ok=data=>({data});
    const receipt=(mine,current)=>ok({mine,current,shop_name:shop.name});
    window.fixtureCustomer={auth,channel:()=>channel,removeChannel:async()=>{},
     rpc:async(name,p={})=>{
      qa.calls.push({name,...p});
      switch(name){
       case 'so_site_header_identity':return ok({display_name:'合成候位顧客'});
       case 'so_unit_public_board':return ok({shop:shop.name});
       case 'so_public_state':return ok({tenant:shop,my_reservations:[],my_tickets:records,menu_items:[],slots:[]});
       case 'so_get_customer_homepage':case 'so_customer_booking_confirmation':return ok({});
       case 'so_public_announcements':return ok([]);
       case 'so_customer_cross_store_overview':return ok({reservations:[],tickets:records,orders:[]});
       case 'so_unit_config':return ok({multi:false,units:[],sessions:[]});
       case 'so_unit_records':return ok({reservations:[],tickets:[]});
       case 'so_pickup_public':return ok({day:p.p_date,settings:{enabled:false,schedule_mode:'REQUIRED'},items:[],orders:[],slots:[]});
       case 'so_customer_get_queue_near_alert':return ok({threshold:3});
       case 'so_customer_hold_ticket':
        if(mode!=='hold-reads'||p.p_ticket_id!==first||p.p_resume!==false){
         qa.unexpected.push('wrong synthetic hold request');return {error:{message:'not expected'}};
        }
        a.status='HOLD';return ok({id:first,status:'HOLD'});
       case 'so_queue_live':{
        if(p.p_slug!==shop.slug)qa.unexpected.push('wrong progress merchant');
        if(mode==='switch'){
         const slot=qa.reads.length;
         await new Promise(resolve=>qa.reads.push({ticket:p.p_ticket_id,resolve}));
         qa.completed.push(slot);
         return p.p_ticket_id===first?receipt(a,'LIVE-A'):receipt(b,'LIVE-B');
        }
        if(mode==='refresh-error'&&qa.calls.filter(x=>x.name==='so_queue_live').length===2)
         return {error:{message:'synthetic transport failure'}};
        if(mode==='valid'||mode==='refresh-error'||mode==='hold-reads')return receipt(a,'LIVE-A');
        if(p.p_ticket_id!==missing)qa.unexpected.push('wrong explicit request');
        return mode==='wrong-receipt'?receipt(a,'LIVE-WRONG'):receipt(null,'LIVE-STORE');
       }
       default:qa.unexpected.push(name);return {error:{message:'unexpected synthetic RPC '+name}};
      }
     }};
   },{first,second,missing,mode});
   const tab=mode==='switch'?'mine':'progress',hasValid=['valid','refresh-error','hold-reads'].includes(mode),selected=hasValid?first:missing;
   await page.goto(origin+'/index.html?view=customer&merchant=fixture-clinic&tab='+tab+(mode==='switch'?'':'&ticket='+selected));
   const root=page.locator('#root'),board=root.locator('.queue-board');
   const myNum=board.locator('.queue-board-stat').first();
   const allOf=(name)=>page.evaluate(proc=>qa.calls.filter(x=>x.name===proc),name);
   if(mode==='switch'){
    const entry=(number)=>root.getByRole('button',{name:'開啟 隔離候位門市 的我的號碼 '+number+'詳情',exact:true});
    await entry('A-014').click();
    await page.waitForFunction(()=>qa.reads.length===1);
    await root.getByRole('button',{name:'返回歷史紀錄',exact:true}).first().click();
    await entry('B-026').click();
    assert.equal(new URL(page.url()).searchParams.get('ticket'),second);
    await page.evaluate(()=>qa.reads[0].resolve());
    await page.waitForFunction(()=>qa.completed.includes(0));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await board.getByText('LIVE-A',{exact:true}).count(),0,'the late A response replaced B current queue');
    assert.equal(await myNum.getByText('A-014',{exact:true}).count(),0,'the late A response replaced B personal ticket');
    const requests=await page.evaluate(()=>qa.reads.map(x=>x.ticket));
    assert.deepEqual(requests,[first,second],'a fresh B lookup cannot be blocked by the outstanding A lookup');
    await page.evaluate(()=>qa.reads[1].resolve());
    await myNum.getByText('B-026',{exact:true}).waitFor();
    await board.getByText('LIVE-B',{exact:true}).waitFor();
    await board.getByText('我的候位人數：5 人／組',{exact:true}).waitFor();
    assert.deepEqual(await allOf('so_customer_get_queue_near_alert'),[{name:'so_customer_get_queue_near_alert',p_ticket_id:second}]);
   }else{
    if(mode==='wrong-receipt'){
     await page.waitForFunction(()=>qa.calls.some(x=>x.name==='so_queue_live'));
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     assert.equal(await board.getByText('LIVE-WRONG',{exact:true}).count(),0,'a mismatched receipt can have another lane current number');
    }else await board.getByText(hasValid?'LIVE-A':'LIVE-STORE',{exact:true}).waitFor();
    if(hasValid){
     await myNum.getByText('A-014',{exact:true}).waitFor();
     await board.getByText('我的候位人數：2 人／組',{exact:true}).waitFor();
     await board.getByRole('button',{name:'取消排隊',exact:true}).waitFor();
     assert.deepEqual(await allOf('so_customer_get_queue_near_alert'),[{name:'so_customer_get_queue_near_alert',p_ticket_id:first}]);
     if(mode==='refresh-error'){
      await board.getByRole('button',{name:'重新整理進度',exact:true}).click();
      await board.getByText('最新進度無法確認：',{exact:true}).waitFor();
      await myNum.getByText('A-014',{exact:true}).waitFor();
      await board.getByText('LIVE-A',{exact:true}).waitFor();
     }else if(mode==='hold-reads'){
      await board.getByRole('button',{name:'保留候位',exact:true}).click();
      await board.getByRole('button',{name:'恢復候位',exact:true}).waitFor();
      assert.deepEqual(await allOf('so_customer_hold_ticket'),[{name:'so_customer_hold_ticket',p_ticket_id:first,p_resume:false}]);
     }
    }else{
     assert.equal(await myNum.getByText('A-014',{exact:true}).count(),0,'explicit unavailable ticket silently displayed a different active ticket');
     await board.getByText('目前無法確認這張號碼，請返回歷史紀錄確認。',{exact:true}).waitFor();
     assert.equal(await board.getByRole('button',{name:'取消排隊',exact:true}).count(),0);
     assert.equal(await board.getByText(/我的候位人數/).count(),0);
     assert.deepEqual(await allOf('so_customer_get_queue_near_alert'),[]);
    }
    assert.deepEqual(await allOf('so_queue_live'),Array.from({length:['refresh-error','hold-reads'].includes(mode)?2:1},()=>({name:'so_queue_live',p_slug:'fixture-clinic',p_ticket_id:selected})));
   }
   assert.ok(resumes.length>0,'application must resume its own verified session through the intercepted bridge');
   assert.deepEqual(await page.evaluate(()=>qa.unexpected),[]);
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log(width+'x'+height+' '+mode+' PASS');
  }catch(error){failed.push(error);console.error(width+'x'+height+' '+mode+' FAIL: '+error.message);}
  finally{await ctx.close();}
 }
}finally{await browser.close();}
if(failed.length)process.exitCode=1;
