import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "./helpers/source-fs.mjs";
const sql=readFileSync(new URL("../supabase/migrations/20261112_qm_verified_issues_notice_indexes_closure.sql",import.meta.url),"utf8");
const app=readFileSync(new URL("../saas/app/schedule-settings.js",import.meta.url),"utf8");
test("pickup foreign keys have leading-column indexes",()=>{
 assert.match(sql,/qm_pickup_orders_user_id_fk_idx[\s\S]*?qm_pickup_orders \(user_id\)/);
 assert.match(sql,/qm_pickup_notice_events_order_id_fk_idx[\s\S]*?qm_pickup_notice_events \(order_id\)/);
});
test("closure conflict preview is manager-only and counts without editing customer records",()=>{
 assert.match(sql,/private\.so_role\(v_tenant\.id\)/);
 assert.match(sql,/CREATE OR REPLACE FUNCTION public\.so_schedule_closure_impact/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.so_schedule_closure_impact/);
 assert.match(sql,/r\.status IN \('CONFIRMED','CHECKED_IN'\)/);
 assert.match(sql,/o\.status IN \('NEW','ACCEPTED','PREPARING','READY'\)/);
 assert.match(app,/rpc\("so_schedule_closure_impact"/);
 assert.match(app,/if\(!window\.confirm\(message\)\)return true/);
 assert.match(app,/已停止儲存/);
});

test("special-date pages retain every range, put upcoming first, and keep groups crossing today together",()=>{
 const source=readFileSync(new URL("../saas/app/schedule-special-dates.js",import.meta.url),"utf8");
 const helpers=source.slice(source.indexOf("const SPECIAL_DATE_PAGE_SIZE="),source.indexOf("export function specialDateList("));
 const {specialDatePage}=new Function(helpers+";return {specialDatePage};")();
 const today="2026-12-07";
 const addDay=n=>new Date(Date.parse(today+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
 const entries=Array.from({length:52},(_,i)=>({date:addDay(i-7),mode:"CLOSED",note:i===6||i===7?"連續公休":"分開："+i})).reverse();
 const {pageCount,total,rows}=specialDatePage(entries,today,0);
 assert.equal(total,51);
 assert.equal(pageCount,5);
 assert.deepEqual([rows[0].start,rows[0].end],[addDay(-1),today]);
 assert.equal(rows.length,12);
 const paged=Array.from({length:pageCount},(_,i)=>specialDatePage(entries,today,i+1).rows).flat();
 assert.equal(new Set(paged.map(row=>row.start)).size,total);
 assert.equal(paged.at(-7).start,addDay(44));
 assert.equal(paged.at(-1).start,addDay(-7));
 const clamped=specialDatePage(entries,today,500);
 assert.equal(clamped.page,5);
 assert.equal(clamped.rows.length,3);
 assert.deepEqual(specialDatePage([],today,8),{page:1,pageCount:1,total:0,rows:[]});
});


test("closure confirmation requires verified counts for the exact shop and date draft",async()=>{
 const exercise=async (source,value,mode)=>{
 const idx=source.indexOf(' if(a==="schedule-special-save"){');
 const end=source.indexOf(' if(a==="schedule-special-remove"){',idx);
 const booking={start:"2026-12-16",end:"2026-12-17",note:" QA ",windows:[]},route={view:"staff",slug:"fixture-a"},
  auth={session:{user:{id:"owner"}}},staff={staff:{role:"OWNER"}},service={};
 const input={"schedule-special-start":{value:booking.start},"schedule-special-end":{value:booking.end},"schedule-special-note":{value:booking.note},"schedule-special-count":{value:"0"}};
 const steps=[],dialogs=[],alerts=[];
 const fn=new Function("document","window","routeState","authState","staffState","serviceUnitsState","capture","exceptionDraft","validCount","clearPlanDraft","rpc","act","showActionFeedback",
    "let closurePreviewSequence=0;return async a=>{"+source.slice(idx,end)+"};"
 )({getElementById:key=>input[key]},{alert:msg=>{throw Error(msg)},confirm:msg=>{dialogs.push(msg);return mode!=="dismiss";}},route,auth,staff,service,()=>{},()=>booking,n=>n>=0&&n<=50,()=>{},async(name,args)=>{
  steps.push([name,args.p_slug]);if(name!=="so_schedule_closure_impact")return {};
  if(mode==="switch")route.slug="fixture-b";
  if(mode==="date")input["schedule-special-start"].value="2026-12-18";
  return value;
 },async job=>job(),msg=>alerts.push(msg));
 await fn("schedule-special-save");
 return {steps,dialogs,alerts};
};
 for(const malformed of [null,{reservations:0,tickets:0},{reservations:0,tickets:-1,orders:0}]){
  const x=await exercise(app,malformed);
  assert.deepEqual(x.steps,[["so_schedule_closure_impact","fixture-a"]]);
  assert.equal(x.dialogs.length,0);assert.match(x.alerts[0],/已停止儲存/);
 }
 const counts={reservations:2,tickets:1,orders:3};
 for(const mode of ["switch","date","dismiss"]){
  const x=await exercise(app,counts,mode);
  assert.deepEqual(x.steps,[["so_schedule_closure_impact","fixture-a"]]);
  assert.equal(x.dialogs.length,mode==="dismiss"?1:0);
 }
 const x=await exercise(app,counts);
 assert.deepEqual(x.steps,[["so_schedule_closure_impact","fixture-a"],["so_schedule_manage","fixture-a"]]);
 assert.match(x.dialogs[0],/2 筆有效預約、1 筆候位號碼、3 筆未結案訂單/);
 const empty=await exercise(app,{reservations:0,tickets:0,orders:0});
 assert.match(empty.dialogs[0],/目前沒有查到受影響/);
});
