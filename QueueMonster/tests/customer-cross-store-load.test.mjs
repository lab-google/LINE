import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read=(path)=>readFileSync(new URL("../saas/app/"+path,import.meta.url),"utf8");
const cross=read("cross-store.js");
const load=read("data-loading.js");
const begin=load.indexOf('await refreshCrossStoreOverview({renderResult:false})');
function fixture(){
 const authState={session:{user:{id:"customer-a"}}};
 const routeState={slug:"first",view:"customer"};
 const crossStoreState={};
 const calls=[];
 let renders=0;
 const root=cross.slice(cross.indexOf("let crossRequest=null;"),cross.indexOf("export function crossTicketCards")).replace("export async","async");
 const f=vm.runInNewContext(root+"\nrefreshCrossStoreOverview",{
   authState,routeState,crossStoreState,lineState:{lineLinkStatus:"linked"},
   rpc(name,args){return new Promise((resolve,reject)=>calls.push({name,args,resolve,reject}));},
   render(){renders++;},syncCrossQueueRealtime(){}
 });
 return {authState,routeState,crossStoreState,calls,f,renders:()=>renders};
}
const good=(slug="first")=>({tickets:[{id:"A1",slug}],reservations:[],orders:[]});
test("first navigation and manual refresh share validated loading",async()=>{
 assert.ok(begin>0,"full navigation uses shared validation");
 assert.doesNotMatch(load,/customerActivity=await rpc/);
 const s=fixture();
 const first=s.f({renderResult:false}),manual=s.f();
 assert.equal(s.calls.length,1);
 assert.equal(s.calls[0].args.p_slug,"first");
 s.calls[0].resolve({tickets:[],reservations:[]});
 await Promise.all([first,manual]);
 assert.match(s.crossStoreState.customerActivityError,/無法同步/);
 assert.equal(s.crossStoreState.crossLastSuccessAt,"");
 assert.equal(s.renders(),1);
});
test("incomplete refresh preserves previous records while verified empty is not a failure",async()=>{
 const s=fixture(), old=good();
 let task=s.f({renderResult:false});s.calls.at(-1).resolve(old);await task;
 const stamp=s.crossStoreState.crossLastSuccessAt;
 task=s.f();s.calls.at(-1).resolve({...old,orders:[null]});await task;
 assert.equal(s.crossStoreState.customerActivity,old);
 assert.equal(s.crossStoreState.crossLastSuccessAt,stamp);
 assert.match(s.crossStoreState.customerActivityError,/無法同步/);
 const empty={tickets:[],reservations:[],orders:[]};
 task=s.f();s.calls.at(-1).resolve(empty);await task;
 assert.equal(s.crossStoreState.customerActivity,empty);
 assert.equal(s.crossStoreState.customerActivityError,"");
});
test("account or shop change starts an independent read and discards older results",async()=>{
 const s=fixture();
 let a0=s.f();s.calls[0].resolve(good());await a0;
 const a=s.f();
 s.authState.session.user.id="customer-b";
 s.routeState.slug="second";
 const b=s.f({renderResult:false}), fresh=good("second");
 assert.equal(s.crossStoreState.customerActivity.tickets.length,0);
 assert.equal(s.calls.length,3);
 s.calls[2].resolve(fresh);await b;
 s.calls[1].resolve(good());await a;
 assert.equal(s.crossStoreState.customerActivity,fresh);
 assert.equal(s.crossStoreState.crossLastSuccessActor,"customer-b");
 assert.equal(s.crossStoreState.crossLastSuccessShop,"second");
 assert.equal(s.renders(),1);
});
