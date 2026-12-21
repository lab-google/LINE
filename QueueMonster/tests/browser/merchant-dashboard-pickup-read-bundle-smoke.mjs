import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

const dist=path.resolve(process.argv[2]),origin='https://qm-merchant-dashboard.invalid';

const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failed=[];
try{
 for(const [width,height] of [[390,844],[1366,768]]){
  const role='OWNER';
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  const unexpected=[],errors=[];
  try{
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4400);
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')return route.fulfill({headers,contentType:'text/javascript',body:"export const createClient=(_url,_key,opt)=>opt?.auth?.storageKey?window.fixtureCustomer:window.fixtureMerchant"});
    if(u.pathname==='/functions/v1/line-bridge'){
     if(req.method()==='OPTIONS')return route.fulfill({headers,json:{}});
     if(req.method()==='GET'&&u.searchParams.get('action')==='config')
      return route.fulfill({headers,json:{liffId:'1234567890-Fake',merchantOaConnected:false}});
     unexpected.push('unexpected notification or bridge action');return route.fulfill({status:403,headers,json:{}});
    }
    if(u.origin!==origin)return route.abort();
    const f=path.resolve(dist,'.'+u.pathname);
    if(!f.startsWith(dist+path.sep))return route.abort();
    try{
      const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
      return route.fulfill({contentType:types[path.extname(f)]||'application/octet-stream',body:await readFile(f)});
    }catch{return route.fulfill({status:404,body:'not found'});}
   });
   await page.addInitScript(({role})=>{
    if(location.origin!=='https://qm-merchant-dashboard.invalid')return;
    const user={id:'synthetic-staff',is_anonymous:false,email:'fixture-merchant@example.invalid',app_metadata:{provider:'email'}};
    const session={user,access_token:'isolated-operator-only'};
    const auth={getSession:async()=>({data:{session}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
    window.fixtureCustomer={auth:{...auth,getSession:async()=>({data:{session:null}})}};
    const tenant={slug:'fixture-shop',name:'候位怪獸 QA 門市',modules:{reservation:true,queue:true},onboarding_complete:true};
    const qa=window.qa={calls:[],unexpected:[],phase:sessionStorage.getItem('qa-orders-phase')||'failed'};
    const channel={on(){return this},subscribe(fn){fn('SUBSCRIBED');return this}};
    const answer=data=>({data});
    window.fixtureMerchant={auth,channel:()=>channel,removeChannel:async()=>{},
     rpc:async(name,p={})=>{
      qa.calls.push({name,...p});
      switch(name){
       case 'so_my_context':return answer({memberships:[{slug:'fixture-shop',role,name:tenant.name}],invitations:[]});
       case 'so_staff_state':return answer({tenant,role});
       case 'so_staff_worklist':return answer({pending_reservations:[{id:'b1',day:'2026-12-09',time:'18:00',name:'虛構預約',party:2,status:'CONFIRMED'}],processed_reservations:[],active_tickets:[{id:'q1',number:'QA-Q-019',name:'虛構候位',party:2,status:'WAITING'}],processed_tickets:[]});
       case 'so_get_booking_policy':case 'so_staff_resource_context':case 'so_get_customer_homepage':return answer({});
       case 'so_staff_announcements':return answer([]);
       case 'so_line_notice_health':return answer({failed:0,retry:0});
       case 'so_unit_config':return answer({multi:false,units:[],sessions:[]});
       case 'so_unit_records':return answer({reservations:[],tickets:[]});
       case 'so_pickup_staff':{
        if(qa.phase==='failed')return {error:{message:'fixture temporarily offline'}};
        if(qa.phase==='missing-orders')return answer({settings:{enabled:false}});
        const orders=['NEW','ACCEPTED','PREPARING','READY','PICKED_UP'].map((status,index)=>({
          id:'synthetic-'+index,number:'QA-P-00'+(index+1),status,pickup_at:'2026-12-09 18:30',items:[{name:'測試餐點',qty:1}]
        }));
        if(qa.phase==='duplicate')orders.push({...orders[0]});
        if(qa.phase==='unknown-status')orders[0].status='UNRECOGNIZED';
        if(qa.phase==='missing-item')orders[0].items=[null];
        return answer({settings:{enabled:false},orders:qa.phase==='empty'?[]:orders});
       }
       default:qa.unexpected.push(name);return {error:{message:'unexpected synthetic RPC '+name}};
      }
     }};
   },{role});
   await page.goto(origin+'/index.html?view=staff&merchant=fixture-shop&tab=dashboard');
   const root=page.locator('#root');
   const stats=async label=>root.locator('.stat').filter({has:page.getByText(label,{exact:true})}).locator('strong').innerText();
   const counts=()=>Promise.all(['待接單','製作中','待取餐'].map(stats));
   const retry=root.getByRole('button',{name:'重新讀取取餐訂單',exact:true});
   const alert=root.getByRole('alert').filter({hasText:'暫時無法讀取取餐訂單，請重試。'});
   const empty=root.getByText('無待處理訂單',{exact:true});
   const reads=()=>page.evaluate(()=>qa.calls.filter(c=>c.name==='so_pickup_staff').length);
   const proof=async suffix=>{if(process.env.QA_SCREENSHOTS)await page.screenshot({path:path.join(process.env.QA_SCREENSHOTS,'dashboard-'+width+'-'+suffix+'.png'),fullPage:true});};
   await root.getByText('QA-Q-019',{exact:true}).waitFor();
   await root.getByText(/虛構預約/).waitFor();
   assert.deepEqual(await counts(),['—','—','—'],'failed pickup read must not display known zero counts');
   assert.equal(await empty.count(),0);
   await alert.waitFor();
   await proof('failure');
   let before=await reads();
   await page.evaluate(()=>{qa.phase='missing-orders';});
   await retry.click();
   await page.waitForFunction(n=>qa.calls.filter(c=>c.name==='so_pickup_staff').length===n+1,before);
   await alert.waitFor();
   assert.deepEqual(await counts(),['—','—','—'],'a malformed response cannot prove there are no orders');
   for(const phase of ['duplicate','unknown-status','missing-item']){
    before=await reads();
    await page.evaluate(phase=>{qa.phase=phase;},phase);
    await retry.click();
    await page.waitForFunction(n=>qa.calls.filter(c=>c.name==='so_pickup_staff').length===n+1,before);
    await alert.waitFor();
    assert.deepEqual(await counts(),['—','—','—'],phase+' cannot be used for pickup totals');
    assert.equal(await root.getByText(/QA-P-001/).count(),0);
    await proof(phase);
   }
   before=await reads();
   await page.evaluate(()=>{qa.phase='active';});
   await retry.click();
   await root.getByText(/QA-P-001/).waitFor();
   assert.equal(await reads(),before+1);
   assert.deepEqual(await counts(),['1','2','1']);
   assert.equal(await root.getByText(/QA-P-005/).count(),0,'completed order is not pending');
   assert.equal(await retry.count(),0);
   await proof('recovered');
   await page.evaluate(()=>sessionStorage.setItem('qa-orders-phase','empty'));
   await page.reload();
   await empty.waitFor();
   assert.deepEqual(await counts(),['0','0','0'],'successful empty snapshot keeps accurate zero counts');
   assert.equal(await alert.count(),0);
   assert.deepEqual(await page.evaluate(()=>qa.unexpected),[]);
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log(width+'x'+height+' PASS: failed/malformed read, retry recovered 1/2/1 with ordering closed, true empty 0/0/0; existing reservation and queue visible');
  }catch(error){failed.push(error);console.error(width+'x'+height+' FAIL: '+error.message);}
  finally{await ctx.close();}
 }
}finally{await browser.close();}
if(failed.length)process.exitCode=1;
