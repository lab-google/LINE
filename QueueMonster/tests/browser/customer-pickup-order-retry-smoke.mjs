import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

const source=fileURLToPath(new URL('../../saas/',import.meta.url)),origin='https://queue-order-retry-fixture.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[];
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const mode of ["plain","coupon","no-receipt"]){
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  try{
   const p=await context.newPage(),errors=[],external=[];p.setDefaultTimeout(4000);
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',dialog=>{void dialog.dismiss()});
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')return route.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'export const createClient=()=>{throw Error("no network clients in this fixture")}'});
    if(u.origin!==origin){external.push(u.hostname+u.pathname);return route.abort();}
    const f=path.resolve(source,'.'+u.pathname);
    if(!f.startsWith(source))return route.abort();
    const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
    try{
     let body=await readFile(f);
     if(u.pathname==='/index.html')body=String(body).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
     return route.fulfill({contentType:types[path.extname(f)]||'application/octet-stream',body});
    }catch{return route.abort()}
   });
   await p.goto(origin+'/index.html?view=customer&merchant=fixture-shop&tab=order');
   await p.evaluate(async mode=>{
    const mod=name=>import('./app/'+name+'.js');
    for(const [file,method] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents'],['pickup-mode','initializePickupMode']])(await mod(file))[method]();
    const {authState}=await mod('state/authState'),{customerState}=await mod('state/customerState'),{lineState}=await mod('state/lineState');
    const user={id:'qa-coupon-buyer',is_anonymous:true},slug='fixture-shop';
    const session={user,access_token:'fictional-not-real'};
    authState.session=session;customerState.publicBrandSlug=slug;
    lineState.lineLinkStatus='linked';lineState.lineLinkAttempted=true;lineState.lineConfigSlug=slug;lineState.lineConfig={};
    lineState.LINE_BRIDGE_URL='https://line-reply-should-not-run.invalid/bridge';
    const qa=window.qa={calls:[],orders:[]};
    const tenant={slug,name:'隔離驗證門市',modules:{pickup:true},onboarding_complete:true};
    const items=[{id:'fixture-product',name:'鮮蝦飯',price:80,pickup_options:[]}];
    lineState.supa={auth:{getSession:async()=>({data:{session}})},rpc:async(name,args={})=>{
     qa.calls.push({name,...args});
     switch(name){
      case 'so_public_state':return {data:{tenant,my_reservations:[],my_tickets:[]}};
      case 'so_get_customer_homepage':
      case 'so_customer_booking_confirmation':return {data:{}};
      case 'so_public_announcements':return {data:[]};
      case 'so_customer_cross_store_overview':return {data:{reservations:[],tickets:[],orders:[]}};
      case 'so_unit_config':return {data:{multi:false,units:[],sessions:[]}};
      case 'so_pickup_public':return {data:{day:args.p_date,items,orders:qa.orders,slots:[],settings:{enabled:true,open_now:true,schedule_mode:'DISABLED'}}};
      case 'so_pickup_my_orders':return {data:{orders:qa.orders,total:qa.orders.length}};
      case 'so_pickup_coupon_preview':
       return {data:{code:args.p_code,discount:20,estimated_payable:args.p_estimated_total-20}};
      case 'so_pickup_place_with_coupon':
      case 'so_pickup_place_phone':{
       const existing=qa.orders.find(order=>order.request===args.p_request_id);
       if(existing)return {data:{id:existing.id,number:existing.number,existing:true}};
       if(args.p_coupon_code&&qa.orders.some(order=>order.coupon===args.p_coupon_code))return {error:{message:'你已使用過此優惠碼'}};
       if(args.p_note==='餐點 B 店家已售完')return {error:{message:'此餐點已售完，請重新選擇'}};
       const total=args.p_items.reduce((sum,row)=>sum+row.qty*80,0)-(args.p_coupon_code==='SAVE20'?20:0);
       const order={request:args.p_request_id,coupon:args.p_coupon_code,id:'00000000-0000-4000-8000-00000000000'+(qa.orders.length+1),number:'P-00'+(qa.orders.length+1),status:'NEW',created_at:new Date().toISOString(),total,items:[{name:'鮮蝦飯',qty:args.p_items[0].qty}]};
       qa.orders.push(order);
       return mode==='no-receipt'?{data:{number:order.number}}:{error:{message:'fixture response timeout'}};
      }
      default:throw Error('unexpected fixture call '+name);
     }
    }};
    await (await mod('data-loading')).load();
   },mode);
   const root=p.locator('#root'),coupon=root.getByRole('textbox',{name:'優惠碼'}),apply=root.getByRole('button',{name:'套用優惠碼'});
   const next=root.getByRole('button',{name:'下一步：確認訂單內容'}),review=root.getByRole('group',{name:'確認訂餐內容'});
   const submit=review.getByRole('button',{name:'確定送出訂單'}),note=root.locator('#pickup-note');
   const placements=()=>p.evaluate(()=>qa.calls.filter(row=>row.name==='so_pickup_place_with_coupon'||row.name==='so_pickup_place_phone'));
   const send=async text=>{
    if(await review.isVisible())await review.getByRole('button',{name:'返回修改'}).click();
    await note.fill(text);await next.click();await submit.click();
   };
   await root.getByRole('button',{name:'增加 鮮蝦飯'}).click();
   await root.locator('#pickup-customer-phone').fill('0912345678');
   if(mode==='coupon'){
    await coupon.fill('SAVE20');await apply.click();
    await root.getByText(/預計應付 NT\$ 60/).waitFor();
   }
   await send('餐點 A 請勿加辣');
   const feedback=p.locator('#action-feedback');
   if(mode==='no-receipt'){
    const reply=feedback.getByText(/沒有收到可核對的訂單回執|訂單 P-001 已送出/);
    await reply.waitFor();
    assert.match(await reply.innerText(),/沒有收到可核對的訂單回執/,'an incomplete server receipt was incorrectly reported as a new order');
   }else await feedback.getByText(/網路連線異常/).waitFor();
   assert.equal(await p.evaluate(()=>qa.orders.length),1);
   assert.equal(await note.inputValue(),'餐點 A 請勿加辣','an uncertain response must not erase original intent');
   await send('餐點 B 店家已售完');
   await p.locator('#action-feedback').getByText(mode==='coupon'?/你已使用過此優惠碼/:/此餐點已售完/).waitFor();
   await send('餐點 A 請勿加辣');
   await p.waitForFunction(()=>qa.calls.filter(row=>row.name==='so_pickup_place_with_coupon'||row.name==='so_pickup_place_phone').length===3);
   const [a,b,retry]=await placements();
   assert.ok(a.p_request_id&&b.p_request_id&&retry.p_request_id);
   assert.notEqual(a.p_request_id,b.p_request_id,'a modified order must have its own ID');
   const persisted=await p.evaluate(()=>qa.orders.length);
   assert.equal(retry.p_request_id,a.p_request_id,mode==='coupon'?
    'new request ID could not recover the original order because the prior use consumed this coupon':
    'same order used a new ID and left '+persisted+' rows in the fixture store');
   assert.equal(await p.evaluate(()=>qa.orders.length),1,'a stored order with a lost reply must not be created again');
   assert.equal(retry.p_coupon_code,mode==='coupon'?'SAVE20':undefined);
   await p.locator('#action-feedback').getByText(/已找到先前的取餐訂單.*未重複下單/).waitFor();
   await root.getByText('訂單編號 P-001',{exact:true}).waitFor();
   assert.deepEqual(external,[],'no fake LINE reply/notification should be called on a recovered order');
   assert.deepEqual(errors,[]);
   console.log(width+'x'+height+' '+mode+' PASS: new intent gets a new ID; retry finds only the original order and does not repeat LINE reply.');
  }catch(e){failures.push(e);console.error(width+'x'+height+' '+mode+' FAIL: '+e.message)}
  finally{await context.close();}
 }
}finally{await browser.close();}
if(failures.length)process.exitCode=1;
