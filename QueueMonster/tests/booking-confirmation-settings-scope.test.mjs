import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../saas/app/"+p,import.meta.url),"utf8");
const action=read("actions/queue-settings.js").split('if(a==="save-booking-confirmation")')[1].split('if(a==="save-booking-policy")')[0];
const panel=read("staff/settings.js").split("function renderBookingConfirmationSettings")[1].split("export function renderStaffSettings")[0];
const render=new Function("box","btn","return function renderBookingConfirmationSettings"+panel)((_,v)=>v,v=>v);
test("merchant confirmation policy never presents guessed persisted state",()=>{
 assert.doesNotMatch(render({}),/type="checkbox"/);
 assert.match(render({}),/暫時無法確認/);
 assert.match(render({require_confirmation:true}),/checked/);
 assert.doesNotMatch(render({require_confirmation:false}),/checked/);
});
async function run({checked=false,receipt={required:false},invalid="",during="",timeout=false}={}){
 let calls=[],result=null,error=null;
 const active={type:"checkbox",checked,isConnected:true,disabled:false};
 const b={isConnected:true};
 const routeState={view:"staff",slug:"old",$:()=>invalid==="missing"?null:active};
 const authState={session:{user:{id:"actor"}}},staffState={staffTab:"settings",settingsSection:"catalog",
  staff:{tenant:{slug:invalid==="shop"?"new":"old"},role:invalid==="role"?"STAFF":"OWNER",bookingPolicy:invalid==="unknown"?{}:{require_confirmation:true}}};
 const rpc=async(name,args)=>{calls.push([name,args]);assert.equal(active.disabled,true);
   if(during==="shop")routeState.slug="new";
   if(during==="account")authState.session.user.id="actor2";
   if(during==="draft")active.checked=!active.checked;
   if(timeout)throw Error("timeout");return receipt;};
 const act=async fn=>{try{result=await fn()}catch(e){error=e.message}};
 await new Function("b","routeState","authState","staffState","rpc","act","return async()=>"+action)
 (b,routeState,authState,staffState,rpc,act)();
 return {calls,result,error,disabled:active.disabled};
}
test("missing form, unknown state, wrong role and old store cause no writes",async()=>{
 for(const invalid of ["missing","unknown","role","shop"]){
  const out=await run({invalid});assert.deepEqual(out.calls,[]);assert.match(out.error,/未送出/);
 }
});
test("exact booleans acknowledged; false remains an explicit administrator choice",async()=>{
 for(const checked of [true,false]){
  const out=await run({checked,receipt:{required:checked}});
  assert.deepEqual(out.calls,[["so_set_booking_confirmation",{p_slug:"old",p_required:checked}]]);
  assert.equal(out.result,"二次確認設定已儲存");assert.equal(out.disabled,false);
 }
});
test("unmatched, lost and late receipts never imply success",async()=>{
 for(const options of [{receipt:null},{receipt:{required:"false"}},{receipt:{required:true}},
  {during:"shop"},{during:"account"},{during:"draft"},{timeout:true}]){
  const out=await run(options);assert.equal(out.result,null);assert.match(out.error,/核對.*不要直接重送/);assert.equal(out.calls.length,1);
 }
});
