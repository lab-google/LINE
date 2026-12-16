import {readFileSync} from "node:fs";import {test} from "node:test";import assert from "node:assert/strict";
const code=readFileSync(new URL("../saas/app/staff/analytics.js",import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const summary=()=>({days:7,reservations:{total:0,cancelled:0,no_show:0},queue:{total:0,completed:0,avg_wait_minutes:null},orders:{total:0,valid:0,rejected:0,pending:0,accepted:0,preparing:0,ready:0,picked_up:0,amount:0},daily:[{date:"2026-12-07T00:00:00",reservations:0,tickets:0,orders:0,order_amount:0}]});
const pickup=()=>({popular_items:[],pickup_hours:[],ready_recorded:0,on_time:0});
function harness(s,d){
 const a={staffState:{staffTab:"analytics",staff:{role:"OWNER"},analyticsDays:7},routeState:{view:"staff",slug:"qa"},authState:{session:{user:{id:"qa"}}},authReady:()=>true,rpc:async n=>n==="so_staff_analytics"?s:d,render:()=>{},box:(h,b)=>h+b,btn:(title,_,cls,attrs)=>title+(attrs||""),esc:String,stat:(k,v)=>k+v};
 return new Function(...Object.keys(a),code+"\nreturn {loadStaffAnalytics,readyStaffAnalytics,renderStaffAnalytics};")(...Object.values(a));
}
test("missing summary sections, money or detail counters must fail closed and prohibit CSV",async()=>{
 for(const pick of [(s)=>delete s.orders,(s)=>delete s.daily[0].order_amount,(_s,p)=>delete p.ready_recorded,(s)=>s.queue.total="0",
    (s)=>Object.assign(s.reservations,{total:10,cancelled:9,no_show:9}),
    (s)=>Object.assign(s.queue,{total:1,completed:2}),
    (s)=>Object.assign(s.orders,{total:1,valid:2}),
    (s)=>Object.assign(s.orders,{total:1,rejected:2})]){
 const s=summary(),p=pickup();pick(s,p);const app=harness(s,p);await app.loadStaffAnalytics();
 assert.equal(app.readyStaffAnalytics(),null);const html=app.renderStaffAnalytics({isManager:true,html:""});
 assert.match(html,/回傳不完整/);assert.match(html,/CSVdisabled/);assert.doesNotMatch(html,/尚無營運紀錄/);}
});
test("exact zero and null average wait are legitimate outcomes, not errors",async()=>{
 const f=harness(summary(),pickup());await f.loadStaffAnalytics();assert.equal(f.readyStaffAnalytics().status,"ready");
 const html=f.renderStaffAnalytics({isManager:true,html:""});assert.match(html,/尚無營運紀錄/);assert.doesNotMatch(html,/CSVdisabled/);
});
test("malformed nested pickup metrics and impossible punctuality must not enable export",async()=>{
 for(const patch of [{popular_items:[null]},{popular_items:[{name:"青茶",quantity:1}]},
                     {pickup_hours:[{hour:"24",orders:1,amount:50}]},{ready_recorded:1,on_time:2}]){
  const app=harness(summary(),{...pickup(),...patch});await app.loadStaffAnalytics();
  assert.equal(app.readyStaffAnalytics(),null);
  const html=app.renderStaffAnalytics({isManager:true,html:""});
  assert.match(html,/回傳不完整/);assert.match(html,/CSVdisabled/);
 }
});
test("valid pickup item, hour and punctuality survive",async()=>{
 const app=harness(summary(),{...pickup(),ready_recorded:2,on_time:1,
  popular_items:[{name:"青茶",quantity:2,amount:50}],pickup_hours:[{hour:"09",orders:1,amount:50}]});
 await app.loadStaffAnalytics();assert.equal(app.readyStaffAnalytics().status,"ready");
 assert.match(app.renderStaffAnalytics({isManager:true,html:""}),/青茶.*09:00.*50\.0%/);
});
