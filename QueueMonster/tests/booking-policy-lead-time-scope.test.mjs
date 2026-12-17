import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source=readFileSync(new URL("../saas/app/actions/queue-settings.js",import.meta.url),"utf8");
const block=source.slice(source.indexOf('  if(a==="save-booking-policy"){'),source.lastIndexOf("\nreturn false;"));
const policy={closed_weekdays:[0,2],closed_dates:["2026-12-25","2027-01-01"],break_start:"12:00",break_end:"13:00",min_notice_minutes:20};
const fixture=(value,read=()=>policy,write=(p)=>({...policy,break_start:null,break_end:null,min_notice_minutes:p.p_min_notice_minutes}))=>{
 const routeState={slug:"demo",view:"staff"},authState={session:{user:{id:"owner"}}};
 const staffState={staff:{tenant:{slug:"demo"},bookingPolicy:{closed_weekdays:[1],closed_dates:[]}}};
 const control={isConnected:true},calls=[];
 let output="";
 const scope={routeState,authState,staffState,act:async(fn)=>{try{output=await fn();}catch(e){output=e.message;}},
   val:()=>value,rpc:async(name,p)=>{calls.push({name,p});return name==="so_get_booking_policy"?read():write(p);}};
 const handle=vm.runInNewContext("(async (b,a)=>{"+block+"})",scope);
 return {run:()=>handle(control,"save-booking-policy"),setValue:v=>{value=v;},scope,calls,get output(){return output;}};
};
test("blank, invalid and out-of-range minutes never read or write; explicit zero remains valid",async()=>{
 for(const value of [""," ","+0","1e3","1.5","-1","10081"]){
  const f=fixture(value);await f.run();assert.equal(f.calls.length,0);
  assert.match(f.output,/只有輸入 0/);
 }
 const f=fixture("0");await f.run();
 assert.deepEqual(f.calls.map(x=>x.name),["so_get_booking_policy","so_set_booking_policy"]);
 assert.equal(f.calls[1].p.p_min_notice_minutes,0);
 assert.equal(f.calls[1].p.p_closed_weekdays,policy.closed_weekdays);
 assert.equal(f.calls[1].p.p_closed_dates,policy.closed_dates);
 assert.match(f.output,/已儲存/);
});
test("missing, malformed or invalid current closures cannot be replaced by a blank policy",async()=>{
 for(const read of [()=>null,()=>({closed_weekdays:[]}),()=>({...policy,closed_dates:["2027-02-29"]}),
   ()=>({...policy,closed_weekdays:[-1]})]){
  const f=fixture("10",read);await f.run();
  assert.equal(f.calls.length,1);assert.match(f.output,/未儲存/);
 }
});
test("shop switch or later field edits during the read stop the old write",async()=>{
 for(const change of [f=>{f.scope.routeState.slug="other";},f=>f.setValue("40")]){
  let resolve;const f=fixture("30",()=>new Promise(r=>{resolve=r;}));
  const active=f.run();change(f);resolve(policy);await active;
  assert.equal(f.calls.length,1);assert.match(f.output,/未儲存/);
 }
});
test("wrong response cannot claim success or cause a blind second write",async()=>{
 for(const write of [()=>null,()=>({...policy,closed_dates:[],min_notice_minutes:45}),
   ()=>({...policy,break_start:null,break_end:null,min_notice_minutes:44})]){
  const f=fixture("45",()=>policy,write);await f.run();
  assert.equal(f.calls.length,2);assert.match(f.output,/無法確認/);
 }
});
