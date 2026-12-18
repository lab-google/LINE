import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../saas/app/pickup-mode.js',import.meta.url),'utf8');
const code=s.slice(s.indexOf('let customerHistoryRead='),s.indexOf('export async function loadPickupData()')).replaceAll('export ','');
function fixture(){
 const calls=[],scope=vm.createContext({authState:{session:{user:{id:'a'}}},routeState:{view:'customer',customerTab:'order',slug:'shop'},pickupState:{customerHistory:null,customerHistoryPage:1},console:{warn(){}},rpc:(_name,args)=>new Promise(resolve=>calls.push({resolve,args}))});
 const api=vm.runInContext(code+';({readCustomerPickupHistory,currentCustomerPickupHistory})',scope);
 const resolve=(index,marker,over={})=>calls[index].resolve({orders:[marker],page:calls[index].args.p_page,page_size:25,total:50,...over});
 return {...scope,...api,calls,resolve};
}
test('late page 1 cannot replace page 2',async()=>{
 const f=fixture(),one=f.readCustomerPickupHistory();
 f.pickupState.customerHistoryPage=2;
 const two=f.readCustomerPickupHistory();
 f.resolve(1,'new');await two;f.resolve(0,'old');await one;
 assert.equal(f.currentCustomerPickupHistory().orders[0],'new');
});
test('same-shop sign-in change hides old result and rejects pending old result',async()=>{
 const f=fixture(),first=f.readCustomerPickupHistory();
 f.resolve(0,'old');await first;
 const pending=f.readCustomerPickupHistory();
 f.authState.session.user.id='b';
 assert.equal(f.currentCustomerPickupHistory(),null);
 f.resolve(1,'late');await pending;
 assert.equal(f.currentCustomerPickupHistory(),null);
});
test('A-B-A latest read wins and malformed page does not replace last valid result',async()=>{
 const f=fixture(),old=f.readCustomerPickupHistory();
 f.routeState.slug='B';const middle=f.readCustomerPickupHistory();
 f.routeState.slug='shop'; const latest=f.readCustomerPickupHistory();
 f.resolve(2,'latest');await latest;
 f.resolve(1,'B');f.resolve(0,'A-old');await Promise.all([old,middle]);
 const bad=f.readCustomerPickupHistory();f.resolve(3,'wrong',{page:2});await bad;
 assert.equal(f.currentCustomerPickupHistory().orders[0],'latest');
});

test('failed page two never renders page one orders and retries the same scoped read',async()=>{
 const pending=[],paint=[];
 const view=s.slice(s.indexOf('export function renderCustomerPickup'),s.indexOf(' const immediate=pickupState.method',s.indexOf('export function renderCustomerPickup'))).replace('export ','')+'}';
 const start=s.indexOf(' if(a==="pickup-customer-history-retry")');
 const retry=start<0?'':s.slice(start,s.indexOf(' if(a==="pickup-customer-history-page")',start));
 const scope=vm.createContext({
  authState:{session:{user:{id:'a'}}},routeState:{view:'customer',customerTab:'order',slug:'shop'},
  pickupState:{customerHistory:null,customerHistoryPage:1},console:{warn(){}},
  rpc:(_endpoint,args)=>new Promise((resolve,reject)=>pending.push({args,resolve,reject})),
  visiblePickupCatalog:()=>({data:null,settings:{enabled:true},orders:[{number:'RECENT_FIRST_PAGE'}]}),
  pickupCancellation:()=>({remaining:0}),pickupStatusLabel:()=>'',renderPickupTiming:()=>'',money:()=>'',lines:()=>'',
  esc:String,box:(_title,body)=>body,btn:(label,action)=>'<button data-action="'+action+'">'+label+'</button>',
  render:()=>paint.push(vm.runInContext('renderCustomerPickup()',scope)),
 });
 const a=vm.runInContext(code+view+';async function retry(a){'+retry+'};({readCustomerPickupHistory,renderCustomerPickup,retry})',scope);
 const p1=a.readCustomerPickupHistory();
 pending[0].resolve({orders:[{number:'VERIFIED_FIRST'}],page:1,page_size:25,total:50});await p1;
 assert.match(a.renderCustomerPickup(),/VERIFIED_FIRST/);
 scope.pickupState.customerHistoryPage=2;
 const p2=a.readCustomerPickupHistory();
 assert.match(a.renderCustomerPickup(),/正在讀取這一頁/);
 assert.doesNotMatch(a.renderCustomerPickup(),/RECENT_FIRST_PAGE|VERIFIED_FIRST|還沒有取餐訂單/);
 pending[1].reject(Error('disconnected'));await p2;
 assert.match(a.renderCustomerPickup(),/pickup-customer-history-retry/);
 const reading=a.retry('pickup-customer-history-retry');
 assert.equal(pending.length,3);assert.equal(pending[2].args.p_page,2);assert.equal(pending[2].args.p_slug,'shop');
 assert.match(paint.at(-1),/正在讀取這一頁/);
 pending[2].resolve({orders:[{number:'VERIFIED_SECOND'}],page:2,page_size:25,total:50});await reading;
 assert.match(paint.at(-1),/VERIFIED_SECOND/);
 assert.doesNotMatch(paint.at(-1),/RECENT_FIRST_PAGE|pickup-customer-history-retry/);
});
