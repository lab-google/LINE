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
