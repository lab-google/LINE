import {readFileSync} from "node:fs";import {test} from "node:test";import assert from "node:assert/strict";
const code=readFileSync(new URL("../saas/app/pickup-coupons.js",import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const good={code:"SAVE5",discount:5,estimated_payable:95};
function setup(rpc){
 const authState={session:{user:{id:"alice"}}},routeState={view:"customer",slug:"test",customerTab:"order"};
 const a=new Function("authState","routeState","rpc","act",code+";return {couponState,currentPickupCoupon,handleCouponAction}")(authState,routeState,rpc,async f=>f());
 a.couponState.code="SAVE5";return {authState,routeState,click:()=>a.handleCouponAction("pickup-coupon-preview",null,100),quote:()=>a.currentPickupCoupon(100)};
}
test("a quote is only usable by the signed customer who fetched it",async()=>{
 const f=setup(async()=>good);await f.click();assert.equal(f.quote().discount,5);
 f.authState.session={user:{id:"bob"}};assert.equal(f.quote(),null);
 f.authState.session={user:{id:"alice",is_anonymous:true}};assert.equal(f.quote(),null);
});
test("a delayed receipt cannot set a quote after changing user or tab",async()=>{
 for(const change of [f=>f.authState.session={user:{id:"bob"}},f=>f.routeState.customerTab="reserve"]){
  let ready;const f=setup(()=>new Promise(r=>{ready=r})),clicked=f.click();
  change(f);ready(good);await assert.rejects(clicked,/重新套用/);assert.equal(f.quote(),null);
 }
});

test("shop coupon limits require an explicitly entered zero minimum",()=>{
 const amounts=new Function(code+";return couponAmounts")();
 assert.equal(amounts("50","","5"),null);
 assert.deepEqual(amounts("50","0","5"),{discount:50,minimum:0,max:5});
 assert.deepEqual(amounts("0.5","15.5","1"),{discount:0.5,minimum:15.5,max:1});
 assert.deepEqual(amounts("10000","100000","100000"),{discount:10000,minimum:100000,max:100000});
 for(const args of [["10000.01","0","5"],["50","100000.01","5"],["50","1","100001"],
                   ["50","1","1.5"],["","0","5"],["0","1","5"],["50","-1","5"]]){
  assert.equal(amounts(...args),null);
 }
});
