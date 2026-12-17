import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source=readFileSync(new URL("../saas/app/pickup-catalog.js",import.meta.url),"utf8")
 .replace(/^import .*;$/gm,"").replace(/\bexport /g,"");
const today="2026-12-17", tomorrow="2026-12-18";
const payload=(day,mode="OPTIONAL",enabled=true)=>({day,settings:{enabled,schedule_mode:mode},
 slots:[{time:"13:15",left:2}],items:[{id:"item-1",name:"餐點",price:50}],orders:[]});
function fixture(){
 const authState={session:{user:{id:"customer-a"}}};
 const routeState={slug:"test-shop",view:"customer"};
 const api=vm.runInNewContext(source+"\n({visiblePickupCatalog,readPickupCatalog})",{
  authState,routeState,lineState:{lineLinkStatus:"linked"},taipei:()=>today,
  pickupCatalogDate:(method,day,today)=>method==="immediate"?today:day
 });
 return {authState,routeState,...api};
}
test("wrong day and partial dated payloads cannot make pickup inventory or checkout available",async()=>{
 const correct=payload(tomorrow);
 const bad=[
  payload(today), {...correct,slots:undefined}, {...correct,items:null}, {...correct,orders:{}},
  {...correct,slots:[{time:"13:15",left:2},{time:"13:15",left:3}]},
  {...correct,slots:[{time:"25:00",left:1}]},{...correct,slots:[{time:"11:00",left:-1}]},
  {...correct,items:[null]}, {...correct,items:[{...correct.items[0],price:"50"}]},
  {...correct,orders:[null]}
 ];
 for(const receipt of bad){
  const f=fixture(),state={method:"scheduled",day:tomorrow,slot:"13:15",cart:[{id:"item-1",qty:1}]};
  await f.readPickupCatalog(state,()=>receipt);
  const visible=f.visiblePickupCatalog(state);
  assert.equal(visible.failed,true);assert.equal(visible.data,null);
  assert.equal(state.slot,"13:15");assert.equal(state.cart[0].qty,1);
  await f.readPickupCatalog(state,()=>correct);
  assert.equal(f.visiblePickupCatalog(state).data,correct);
 }
});
test("mode-switch refetch must independently match date; explicit empty/disabled remains valid",async()=>{
 const f=fixture(),state={method:"scheduled",day:tomorrow};
 const calls=[];
 const read=(name,args)=>{calls.push(args.p_date);return payload(tomorrow,"DISABLED");};
 await f.readPickupCatalog(state,read);
 assert.deepEqual(calls,[tomorrow,today]);
 assert.equal(f.visiblePickupCatalog(state).failed,true);
 assert.equal(state.method,"scheduled");
 const empty={...payload(today,"DISABLED",false),slots:[],items:[],orders:[]};
 await f.readPickupCatalog(state,(name,args)=>args.p_date===tomorrow?payload(tomorrow,"DISABLED"):empty);
 assert.equal(f.visiblePickupCatalog(state).data,empty);
 assert.equal(f.visiblePickupCatalog(state).data.settings.enabled,false);
 assert.equal(state.method,"immediate");
});
test("invalid newer receipt retains last safe order history and cannot cross account",async()=>{
 const f=fixture(),state={method:"scheduled",day:tomorrow};
 const good={...payload(tomorrow),orders:[{id:"order-a",status:"READY"}]};
 await f.readPickupCatalog(state,()=>good);
 await f.readPickupCatalog(state,()=>({...good,day:today,orders:[{id:"wrong-order",status:"READY"}]}));
 assert.equal(f.visiblePickupCatalog(state).orders[0].id,"order-a");
 assert.equal(f.visiblePickupCatalog(state).data,null);
 f.authState.session.user.id="customer-b";
 assert.equal(f.visiblePickupCatalog(state).orders.length,0);
});
