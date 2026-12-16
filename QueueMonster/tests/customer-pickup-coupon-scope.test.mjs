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
