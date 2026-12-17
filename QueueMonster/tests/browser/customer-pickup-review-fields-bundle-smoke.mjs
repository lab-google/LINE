import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

const dist=path.resolve(process.argv[2]),origin='https://qm-checkout-review.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failed=[];
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const mode of ['note','mobile','landline']){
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
   await page.clock.install({time:new Date('2026-12-07T03:30:00Z')});
   await page.addInitScript(()=>{
    if(location.origin!=='https://qm-checkout-review.invalid')return;
    const user={id:'isolated-customer-id',is_anonymous:true},session={user,access_token:'synthetic-not-real'};
    const auth={getSession:async()=>({data:{session}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
    window.fixtureOperator={auth:{...auth,getSession:async()=>({data:{session:null}})}};
    const shop={slug:'fixture-cafe',name:'隔離訂餐門市',modules:{pickup:true},onboarding_complete:true};
    const items=[{id:'11111111-1111-4111-8111-111111111111',name:'合成蛋餅',price:40,pickup_options:[]}];
    const channel={on(){return this},subscribe(fn){fn('SUBSCRIBED');return this}};
    const qa=window.qa={calls:[],unexpected:[]};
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
       case 'so_pickup_public':return ok({day:p.p_date,settings:{enabled:true,schedule_mode:'DISABLED',open_now:true},items,orders:[],slots:[]});
       case 'so_pickup_my_orders':return ok({orders:[],total:0});
       case 'so_pickup_place_phone':return {error:{message:'隔離截收：只核對送出內容，沒有建立訂單'}};
       default:qa.unexpected.push(name);return {error:{message:'unexpected synthetic RPC '+name}};
      }
     }};
   });
   await page.goto(origin+'/index.html?view=customer&merchant=fixture-cafe&tab=order');
   const root=page.locator('#root');
   const add=root.getByRole('button',{name:'增加 合成蛋餅',exact:true});
   const note=root.locator('#pickup-note'),mobile=root.locator('#pickup-customer-phone'),landline=root.locator('#pickup-customer-local');
   const phone=mode==='landline'?landline:mobile;
   const field=mode==='note'?note:phone;
   const next=root.getByRole('button',{name:'下一步：確認訂單內容',exact:true});
   const review=root.getByRole('group',{name:'確認訂餐內容',exact:true});
   const submit=review.getByRole('button',{name:'確定送出訂單',exact:true});
   const writes=()=>page.evaluate(()=>qa.calls.filter(x=>x.name.startsWith('so_pickup_place_')));
   await add.click();
   if(mode==='landline')await root.getByLabel('聯絡電話類型',{exact:true}).selectOption('landline');
   await phone.fill(mode==='landline'?'23456789':'0912345678');
   await note.fill('不加醬');
   await next.click();
   await review.getByText('備註：不加醬',{exact:true}).waitFor();
   assert.equal(await submit.isEnabled(),true);
   await field.evaluate(el=>{el.dataset.fixtureInputIdentity='unchanged';});
   if(mode==='note'){
    await field.click();
    await field.press('End');
    await field.pressSequentially(' please');
   }else{
    const newNumber=mode==='landline'?'23456781':'0912345671';
    await field.fill(newNumber);
   }
   assert.equal(await page.evaluate(()=>document.activeElement?.dataset.fixtureInputIdentity),'unchanged','editing keeps the original focused input live');
   assert.equal(await review.count(),0,'editing contact or note left the old confirmation and active submit button on the screen');
   assert.equal(await submit.count(),0);
   assert.equal(await next.isEnabled(),true);
   assert.deepEqual(await writes(),[]);
   await next.click();
   const newPhone=mode==='mobile'?'0912345671':mode==='landline'?'0223456781':'0912345678';
   const newNote=mode==='note'?'不加醬 please':'不加醬';
   await review.getByText('聯絡電話：'+newPhone,{exact:true}).waitFor();
   await review.getByText('備註：'+newNote,{exact:true}).waitFor();
   await review.getByText('餐點：合成蛋餅 × 1',{exact:true}).waitFor();
   await review.getByText('預計應付：NT$ 40',{exact:true}).waitFor();
   await submit.click();
   await page.locator('#action-feedback').getByText(/隔離截收/).waitFor();
   const [payload,...extra]=await writes();
   assert.equal(extra.length,0);
   assert.equal(payload.name,'so_pickup_place_phone');
   assert.equal(payload.p_slug,'fixture-cafe');
   assert.equal(payload.p_note,newNote);
   assert.equal(payload.p_customer_phone,newPhone);
   assert.equal(payload.p_items.length,1);
   assert.equal(payload.p_items[0].qty,1);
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
