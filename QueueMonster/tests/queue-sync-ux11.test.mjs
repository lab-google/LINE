import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "./helpers/source-fs.mjs";
import {fileURLToPath} from "node:url";
import path from "node:path";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const app=readFileSync(path.join(root,"saas/index.html"),"utf8");

const progress=readFileSync(path.join(root,"saas/app/queue-progress.js"),"utf8");

test("UX-11 remembers last successful queue sync for the exact shop, account and requested ticket",()=>{
 assert.match(progress,/key:JSON.stringify\(\[shop,actor,explicit,ticket\]\)/);
 const start=progress.indexOf("async function refreshQueueProgress()");
 const end=progress.indexOf("function queueNearAlertControls",start);
 const source=progress.slice(start,end);
 assert.match(source,/if\(!current\(\)\)return;/);
 assert.match(source,/if\(data\.mine&&\(!scope\.ticket\|\|data\.mine\.id!==scope\.ticket\)\)throw/);
 assert.match(source,/queueProgressSnapshot=\{key:scope.key,data:\{\.\.\.data,mine\},at:new Date\(\)\.toISOString\(\)\};/);
 const index=source.indexOf("at:new Date()");
 assert.ok(index>source.indexOf("const data=await rpc"),"save timestamp only after successful RPC");
 assert.ok(index<source.indexOf("}catch(e)"),"error handler must not replace last success");
});

test("UX-11 queue displays cached snapshot warning, actual Taipei timestamp and manual reload",()=>{
 const source=progress.slice(progress.indexOf("function queueProgressBoard(){"));
 assert.match(source,/const snapshot=scope&&queueProgressSnapshot\?\.key===scope.key\?queueProgressSnapshot:null/);
 assert.match(source,/const lastSync=snapshot\?\.at\|\|""/);
 assert.match(source,/const notLive=failed\|\|navigator\.onLine===false/);
 assert.match(source,/最新進度無法確認/);
 assert.match(source,/以下為最後取得的資料/);
 assert.match(source,/最後成功更新/);
 assert.match(source,/formatTaipeiCreated\(lastSync\)/);
 assert.match(source,/尚未成功同步/);
 assert.match(source,/btn\("重新整理進度","queue-refresh"/);
 assert.match(app,/if\(a==="queue-refresh"\)\{void refreshQueueProgress\(\);return true;\}/);
 // The customer page no longer polls Supabase in the background; the manual refresh remains.
 assert.doesNotMatch(app,/setInterval\(\(\)=>\{if\(!document\.hidden/);
 assert.doesNotMatch(app,/document\.addEventListener\("visibilitychange"/);
});

test("UX-11 cross-store sync timestamp scoped by merchant and manual refresh available",()=>{
 assert.match(app,/crossLastSuccessAt="";\s*crossLastSuccessShop="";/);
 assert.match(app,/crossLastSuccessAt=new Date\(\)\.toISOString\(\);crossLastSuccessShop=currentSlug/);
 assert.match(app,/await refreshCrossStoreOverview\(\{renderResult:false\}\)/);
 assert.match(app,/const lastCrossSync=crossLastSuccessShop===slug\?crossLastSuccessAt:""/);
 assert.match(app,/const crossStale=!!customerActivityError\|\|navigator\.onLine===false/);
 assert.match(app,/跨店進度未即時同步，以下紀錄可能不是最新狀態/);
 assert.match(app,/btn\("手動更新跨店進度","cross-refresh"/);
 assert.match(app,/if\(a==="cross-refresh"\)\{void refreshCrossStoreOverview\(\);return true;\}/);
});


test("C05: slow optional LINE reminder lookup cannot stall the customer's live queue status",async()=>{
 await (async (source,assert)=>{
 const auth={session:{user:{id:"actor"}}},customer={customer:{my_tickets:[]}},line={lineLinkStatus:"linked"},
 queue={progressTicketId:"id-a",queueNearAlertSettings:{}},route={view:"customer",customerTab:"progress",slug:"shop-a"};
 const calls=[],renders=[];
 let status="WAITING",resolvePref;
 const rpc=(name,args)=>{calls.push([name,args]);return name==="so_queue_live"?
  Promise.resolve({mine:{id:"id-a",status,number:"QA111"},current:"QA110"}):
  new Promise(resolve=>{resolvePref=resolve;});};
 const refresh=new Function("authState","customerState","lineState","queueState","routeState","rpc","render",
  source.split("\n").filter(l=>!l.startsWith("import ")).join("\n").replaceAll("export ","")+
  "\nreturn refreshQueueProgress;")(auth,customer,line,queue,route,rpc,()=>renders.push(status));
 const first=refresh();
 await Promise.resolve(); await Promise.resolve();
 const rendersBeforeReminder=renders.slice();
 status="CALLED";
 const second=refresh();
 await Promise.resolve(); await Promise.resolve();
 const rendersAfterCall=renders.slice();
 resolvePref({threshold:5});await Promise.all([first,second]);await Promise.resolve();
 const result={before:rendersBeforeReminder,after:rendersAfterCall,calls:calls.map(x=>x[0]),stale:queue.queueNearAlertSettings["id-a"]};
 if(assert){
  assert.deepEqual(result.before,["WAITING"]);assert.deepEqual(result.after,["WAITING","CALLED"]);
  assert.deepEqual(result.calls,["so_queue_live","so_customer_get_queue_near_alert","so_queue_live"]);assert.equal(result.stale,undefined);
 }
 return result;
})(progress,assert);
});
