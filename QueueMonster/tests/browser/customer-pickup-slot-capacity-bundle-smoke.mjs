import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

const dist=path.resolve(process.argv[2]),origin='https://qm-pickup-slot-capacity.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failed=[];
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const mode of ['new-over-capacity','orders-basis','capacity-after-review','retry-partial','retry-full']){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  const resumes=[],unexpected=[],errors=[];
  try{
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4500);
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
   await page.clock.install({time:new Date('2026-12-07T02:00:00Z')});
   await page.addInitScript(mode=>{
    if(location.origin!=='https://qm-pickup-slot-capacity.invalid')return;
    const user={id:'isolated-customer-id',is_anonymous:true},session={user,access_token:'synthetic-not-real'};
    const auth={getSession:async()=>({data:{session}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
    window.fixtureOperator={auth:{...auth,getSession:async()=>({data:{session:null}})}};
    const shop={slug:'fixture-cafe',name:'隔離訂餐門市',modules:{pickup:true},onboarding_complete:true};
    const orderId='99999999-9999-4999-8999-999999999999';
    const itemId='11111111-1111-4111-8111-111111111111';
    const items=[{id:itemId,name:'合成蛋餅',price:40,pickup_options:[],daily_remaining:99}];
    const channel={on(){return this},subscribe(fn){fn('SUBSCRIBED');return this}};
    const qa=window.qa={calls:[],unexpected:[],remaining:['new-over-capacity','orders-basis'].includes(mode)?1:3,orders:[]};
    const ok=data=>({data});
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
       case 'so_pickup_public':return ok({day:p.p_date,settings:{enabled:true,schedule_mode:'REQUIRED',open_now:true,
        capacity_basis:mode==='orders-basis'?'ORDERS':'ITEMS'},items,orders:qa.orders,
        slots:[{time:'11:00',left:qa.remaining},{time:'13:00',left:4}]});
       case 'so_pickup_my_orders':return ok({orders:qa.orders,total:qa.orders.length});
       case 'so_pickup_place_phone':{
        if(p.p_immediate!==false||p.p_slug!==shop.slug||p.p_date!=='2026-12-07'||p.p_items?.[0]?.id!==itemId||
         p.p_items[0]?.qty!==2||p.p_customer_phone!=='0912345678')qa.unexpected.push('wrong scheduled payload');
        const existing=qa.orders.find(x=>x.fixtureRequest===p.p_request_id);
        if(existing)return ok({id:existing.id,number:existing.number,existing:true});
        if(mode!=='orders-basis'&&p.p_time==='11:00'&&qa.remaining<2)
          return {error:{message:'此取餐時段剩餘可接餐點份數不足'}};
        if(mode.startsWith('retry')){
          qa.orders.push({id:orderId,number:'P-QA-001',status:'NEW',total:80,scheduled:true,
           created_at:new Date().toISOString(),pickup_at:'2026-12-07 11:00',items:[{name:'合成蛋餅',qty:2}],fixtureRequest:p.p_request_id});
          qa.remaining=mode==='retry-full'?0:1;
          return {error:{message:'fixture response timeout'}};
        }
        return {error:{message:'隔離截收：只核對送出內容，沒有建立訂單'}};
       }
       default:qa.unexpected.push(name);return {error:{message:'unexpected synthetic RPC '+name}};
      }
     }};
   },mode);
   await page.goto(origin+'/index.html?view=customer&merchant=fixture-cafe&tab=order');
   const root=page.locator('#root');
   const add=root.getByRole('button',{name:'增加 合成蛋餅',exact:true});
   const note=root.locator('#pickup-note'),phone=root.locator('#pickup-customer-phone');
   const slot=root.getByLabel('取餐時間',{exact:true});
   const next=root.getByRole('button',{name:'下一步：確認訂單內容',exact:true});
   const review=root.getByRole('group',{name:'確認訂餐內容',exact:true});
   const submit=review.getByRole('button',{name:'確定送出訂單',exact:true});
   const refresh=root.getByRole('button',{name:'更新訂單進度',exact:true});
   const writes=()=>page.evaluate(()=>qa.calls.filter(x=>x.name.startsWith('so_pickup_place_')));
   const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const retryIds=()=>page.evaluate(()=>sessionStorage.getItem("line-saas-customer-pickup-order-submission-v1"));
   await add.click();
   await add.click();
   await phone.fill('0912345678');
   await note.fill('原餐點不要加醬');
   await slot.selectOption('11:00');
   if(mode==='new-over-capacity'){
    await next.click();
    await settle();
    assert.equal(await review.count(),0,'new orders over the available servings should not reach confirmation');
    assert.deepEqual(await writes(),[]);
    assert.equal(await retryIds(),null);
    await root.getByText(/剩 1 份／已選 2 份/).first().waitFor();
    await slot.selectOption('13:00');
    await next.click();
    await review.getByText('預計取餐：2026-12-07 13:00',{exact:true}).waitFor();
    await submit.click();
    await page.locator('#action-feedback').getByText(/隔離截收/).waitFor();
    assert.deepEqual((await writes()).map(p=>p.p_time),['13:00']);
   }else if(mode==='orders-basis'){
    await next.click();
    await review.getByText('餐點：合成蛋餅 × 2',{exact:true}).waitFor();
    await submit.click();
    await page.locator('#action-feedback').getByText(/隔離截收/).waitFor();
    assert.equal((await writes()).length,1,'one available order does not mean a limit of one meal');
   }else if(mode==='capacity-after-review'){
    await next.click();await review.waitFor();
    await page.evaluate(()=>{qa.remaining=1});
    await refresh.click();
    await slot.locator('option[value="11:00"]').filter({hasText:'可接 1 份'}).waitFor({state:'attached'});
    await submit.click();
    await page.locator('#action-feedback[role=alert]').waitFor();
    assert.deepEqual(await writes(),[],'a new order cannot dispatch after capacity shrinks during review');
    assert.equal(await retryIds(),null);
   }else{
    await next.click();
    await submit.click();
    await page.locator('#action-feedback').getByText(/網路連線異常/).waitFor();
    const [first]=await writes();
    await refresh.click();
    await slot.locator('option[value="11:00"]').filter({hasText:mode==='retry-full'?'目前無法接新單':'可接 1 份'}).waitFor({state:'attached'});
    const savedIds=await retryIds();
    await note.fill('不同餐點備註');
    await next.click();await settle();
    assert.equal(await review.count(),0,'a recorded pending order must not bypass capacity for an edited intent');
    assert.equal((await writes()).length,1);
    assert.equal(await retryIds(),savedIds);
    await note.fill('原餐點不要加醬');
    await next.click();await review.waitFor();
    await submit.click();
    await page.locator('#action-feedback').getByText(/已找到先前的取餐訂單.*未重複下單/).waitFor();
    await root.getByText('訂單編號 P-QA-001',{exact:true}).waitFor();
    const requests=await writes();
    assert.equal(requests.length,2);
    assert.equal(requests[1].p_request_id,first.p_request_id,'same scheduled retry must query the original server key');
    assert.equal(await page.evaluate(()=>qa.orders.length),1);
   }
   assert.deepEqual(dialogs,[]);
   assert.ok(resumes.length>0,'application must resume its own verified session through the intercepted bridge');
   assert.deepEqual(await page.evaluate(()=>qa.unexpected),[]);
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log(width+'x'+height+' '+mode+' PASS');
  }catch(error){failed.push(error);console.error(width+'x'+height+' '+mode+' FAIL: '+error.message);}
  finally{await ctx.close();}
 }
}finally{await browser.close();}
if(failed.length)process.exitCode=1;
