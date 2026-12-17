import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const s=readFileSync(new URL("../saas/app/staff-history.js",import.meta.url),"utf8");
const a=readFileSync(new URL("../saas/app/actions/account-platform.js",import.meta.url),"utf8");
const fn=s.slice(s.indexOf("export async function loadCustomerHistory"),s.indexOf("export function historyBookingResultHtml")).replace("export ","");
const acts=a.slice(a.indexOf(' if(a==="customer-history-retry")'),a.indexOf('  if(a==="login"'));
const stateFile=readFileSync(new URL("../saas/app/route-state.js",import.meta.url),"utf8");
const panel=s.slice(s.indexOf("export function customerHistoryDialog"),s.indexOf("export async function loadCustomerHistory")).replace("export ","");
const receipt=(page,total)=>({total,page,page_size:25,has_more:page*25<total,
 items:Array.from({length:Math.min(25,Math.max(0,total-(page-1)*25))},(_,i)=>({id:'row-'+i,day:'2030-01-01'}))});
function setup(reply){
 const state={customerHistorySeq:1,customerHistoryUserId:'guest',customerHistoryPage:1,customerHistoryName:'甲'},route={view:'staff',slug:'store'},
  staff={staffTab:'customers',staff:{tenant:{slug:'store'}}},auth={session:{user:{id:'manager'}}},calls=[];
 const app=new Function("staffHistoryState","routeState","staffState","authState","rpc","render","esc","tag","selectedItemsHtml","formatTaipeiCreated","btn",
  fn+panel+';return {load:loadCustomerHistory,view:customerHistoryDialog,action:async function(a){'+acts+'}}')(
  state,route,staff,auth,async (_,params)=>{calls.push(params);return reply(params);},()=>{},String,String,()=>'',String,(_,action)=>action);
 return {state,route,staff,auth,calls,...app};
}
test("retry from inside the customer dialog repeats the failed page only",async()=>{
 let bad=true;
 const f=setup(({p_page})=>{if(bad)throw Error("暫時斷線");return receipt(p_page,51)});
 await f.load(2);
 assert.equal(f.state.customerHistoryPage,2);
 assert.match(f.view(),/暫時斷線.*customer-history-retry/);
 bad=false;await f.action("customer-history-retry");
 assert.deepEqual(f.calls.map(x=>x.p_page),[2,2]);
 assert.equal(f.state.customerHistoryError,"");
 assert.match(f.view(),/共 51 筆預約，顯示第 2 \/ 3 頁/);
});
test("out-of-range history falls back once to the last valid page",async()=>{
 const f=setup(({p_page})=>receipt(p_page,20));
 await f.load(3);
 assert.deepEqual(f.calls.map(x=>x.p_page),[3,1]);
 assert.equal(f.state.customerHistoryPage,1);assert.match(f.view(),/共 20 筆預約，顯示第 1 \/ 1 頁/);
});
test("inconsistent page, rows, or duplicate rows are not an empty history",async()=>{
 for(const payload of [{...receipt(2,51),page:1},{...receipt(2,51),items:[]},{...receipt(2,51),items:Array(25).fill({id:"duplicate"})}]){
  const f=setup(()=>payload);
  await f.load(2);
  assert.match(f.view(),/無法核對/);assert.doesNotMatch(f.view(),/尚無預約/);
 }
});
test("changing the account, customer or shop while loading ignores old read and cannot fallback",async()=>{
 for(const change of [f=>f.auth.session.user.id='other',f=>f.state.customerHistoryUserId='other',f=>f.route.slug='other']){
  let resolve;const f=setup(()=>new Promise(r=>{resolve=r}));
  const loading=f.load(3);change(f);resolve(receipt(3,20));await loading;
  assert.equal(f.calls.length,1);assert.equal(f.state.customerHistoryData,undefined);
 }
 assert.match(stateFile,/customerHistorySeq=\(staffHistoryState\.customerHistorySeq\|\|0\)\+1/);
});
