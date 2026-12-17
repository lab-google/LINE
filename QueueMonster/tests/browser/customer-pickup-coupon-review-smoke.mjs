import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

const source=fileURLToPath(new URL('../../saas/',import.meta.url)),origin='https://queue-coupon-fixture.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[];
try{
 for(const [width,height] of [[390,844],[1366,768]]){
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  try{
   const p=await context.newPage(),errors=[];p.setDefaultTimeout(4000);
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',dialog=>{void dialog.dismiss()});
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')return route.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'export const createClient=()=>{throw Error("no network clients in this fixture")}'});
    if(u.origin!==origin)return route.abort();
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
   await p.evaluate(async()=>{
    const mod=name=>import('./app/'+name+'.js');
    for(const [file,method] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents'],['pickup-mode','initializePickupMode']])(await mod(file))[method]();
    const {authState}=await mod('state/authState'),{customerState}=await mod('state/customerState'),{lineState}=await mod('state/lineState');
    const user={id:'qa-coupon-buyer',is_anonymous:false},slug='fixture-shop';
    authState.session={user};customerState.publicBrandSlug=slug;
    lineState.lineLinkStatus='linked';lineState.lineConfigSlug=slug;lineState.lineConfig={};
    const qa=window.qa={calls:[],orders:[]};
    const tenant={slug,name:'隔離驗證門市',modules:{pickup:true},onboarding_complete:true};
    const items=[{id:'fixture-product',name:'鮮蝦飯',price:80,pickup_options:[]}];
    lineState.supa={auth:{getSession:async()=>({data:{session:{user}}})},rpc:async(name,args={})=>{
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
       if(args.p_code==='DELAY20')await new Promise(resolve=>{qa.releaseQuote=resolve});
       if(args.p_code==='BAD-QUOTE')return {data:{code:args.p_code,discount:20,estimated_payable:1}};
       if(args.p_code==='EXPIRED')return {error:{message:'優惠碼不存在、未開始或已過期'}};
       if(args.p_code==='USED')return {error:{message:'優惠碼使用次數已滿'}};
       if(args.p_code==='SAVE20'&&args.p_estimated_total<80)return {error:{message:'訂單金額未達優惠碼使用門檻'}};
       return {data:{code:args.p_code,discount:20,estimated_payable:args.p_estimated_total-20}};
      case 'so_pickup_place_with_coupon':
      case 'so_pickup_place_phone':{
       const total=args.p_items.reduce((sum,row)=>sum+row.qty*80,0)-(args.p_coupon_code==='SAVE20'?20:0);
       const order={id:'11111111-1111-4111-8111-111111111111',number:'P-002',status:'NEW',created_at:new Date().toISOString(),total,items:[{name:'鮮蝦飯',qty:args.p_items[0].qty}]};
       qa.orders=[order];return {data:order};
      }
      default:throw Error('unexpected fixture call '+name);
     }
    }};
    await (await mod('data-loading')).load();
   });
   const root=p.locator('#root'),coupon=root.getByRole('textbox',{name:'優惠碼'}),apply=root.getByRole('button',{name:'套用優惠碼'});
   const next=root.getByRole('button',{name:'下一步：確認訂單內容'}),review=root.getByRole('group',{name:'確認訂餐內容'});
   const submit=review.getByRole('button',{name:'確定送出訂單'});
   const placements=()=>p.evaluate(()=>qa.calls.filter(row=>row.name==='so_pickup_place_with_coupon'||row.name==='so_pickup_place_phone'));
   const preview=()=>p.evaluate(()=>qa.calls.filter(row=>row.name==='so_pickup_coupon_preview'));
   const fill=async code=>{await coupon.fill(code);await apply.click()};
   await root.getByRole('button',{name:'增加 鮮蝦飯'}).click();
   await root.locator('#pickup-customer-phone').fill('0912345678');
   await fill('SAVE20');
   await root.getByText(/優惠折抵 NT\$ 20，預計應付 NT\$ 60/).waitFor();
   await next.click();
   await review.waitFor();
   const before=await review.innerText();
   assert.match(before,/預計應付：NT\$ 60/,'valid coupon preview was $60 but review showed: '+before.replaceAll('\n',' / '));
   assert.match(before,/餐點小計：NT\$ 80/);
   assert.match(before,/優惠折抵.*NT\$ 20/);
   assert.equal((await placements()).length,0,'review alone may not submit');
   await coupon.fill('EXPIRED');
   await review.waitFor({state:'detached'});
   assert.equal(await root.getByText(/優惠折抵 NT\$ 20，預計應付 NT\$ 60/).count(),0,'changing code removes the old quote from the real DOM');
   await apply.click();
   await p.getByText(/優惠碼不存在、未開始或已過期/).first().waitFor();
   await next.click();
   assert.equal(await review.count(),0,'a rejected coupon must block next-step confirmation');
   await fill('USED');
   await p.getByText(/優惠碼使用次數已滿/).first().waitFor();
   await next.click();
   assert.equal(await review.count(),0);
   await fill('BAD-QUOTE');
   await p.getByText(/優惠碼金額無法確認/).first().waitFor();
   await next.click();
   assert.equal(await review.count(),0,'inconsistent server quote cannot be shown as a final price');
   await coupon.fill('DELAY20');
   await apply.click();
   await p.waitForFunction(()=>typeof qa.releaseQuote==='function');
   await coupon.fill('SAVE20');
   await coupon.fill('DELAY20');
   await p.evaluate(()=>qa.releaseQuote());
   await p.getByText(/優惠碼已變更，請重新套用/).first().waitFor();
   assert.equal(await root.getByText(/優惠折抵 NT\$ 20，預計應付 NT\$ 60/).count(),0,'late quote cannot restore a coupon edited away and back');
   if(process.env.EVIDENCE_PREFIX)await p.screenshot({path:process.env.EVIDENCE_PREFIX+width+'.png',fullPage:true});
   await coupon.fill('SAVE20');
   await apply.click();
   await root.getByText(/預計應付 NT\$ 60/).waitFor();
   await root.getByRole('button',{name:'增加 鮮蝦飯'}).click();
   await next.click();
   assert.equal(await review.count(),0,'changed amount must be revalidated');
   await apply.click();
   await root.getByText(/預計應付 NT\$ 140/).waitFor();
   assert.equal((await preview()).at(-1).p_estimated_total,160);
   await next.click();
   await review.getByText('預計應付：NT$ 140',{exact:true}).waitFor();
   await coupon.fill('');
   await review.waitFor({state:'detached'});
   await next.click();
   await review.getByText('預計應付：NT$ 160',{exact:true}).waitFor();
   assert.equal((await placements()).length,0,'no order writes on any preview, rejected coupon or return');
   await coupon.fill('SAVE20');await apply.click();
   await root.getByText(/預計應付 NT\$ 140/).waitFor();
   await next.click();await submit.click();
   await p.waitForFunction(()=>qa.calls.some(row=>row.name==='so_pickup_place_with_coupon'));
   assert.deepEqual((await placements()).map(r=>[r.name,r.p_coupon_code,r.p_items[0].qty]),[['so_pickup_place_with_coupon','SAVE20',2]]);
   assert.deepEqual(errors,[]);
   console.log(width+'x'+height+' PASS: same quoted and confirmed total; invalidated coupons cannot submit; one exact discounted order fixture');
  }catch(e){failures.push(e);console.error(width+'x'+height+' FAIL: '+e.message)}
  finally{await context.close();}
 }
}finally{await browser.close();}
if(failures.length)process.exitCode=1;
