import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const src=readFileSync(new URL("../saas/app/queue-progress.js",import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
for(const [status,stale,good] of [["CALLED","error",/已叫到您的號碼/],["WAITING","offline",/hold-my-number/],["HOLD","error",/resume-my-number/]]){
 test(status+" "+stale,async()=>{
 const nav={onLine:true};let failed=false;
 const a=new Function("authState","customerState","lineState","queueState","routeState","rpc","render","btn","esc","formatTaipeiCreated","jsStatus","document","navigator",src+"\nreturn {refreshQueueProgress,queueProgressBoard};")(
 {session:{user:{id:"qa"}}},{},{lineLinkStatus:"linked",lineConfig:{messagingReady:true}},{progressTicketId:"a",queueNearAlertSettings:{a:3}},{view:"customer",slug:"qa",customerTab:"progress"},async name=>{if(failed)throw Error("simulated");return name==="so_queue_live"?{current:"Q-019",mine:{id:"a",number:"Q-019",status,ahead:0}}:{threshold:3};},()=>{},(_l,x)=>x,String,String,String,{documentElement:{dataset:{storeLiveMode:"realtime"}}},nav);
 await a.refreshQueueProgress();assert.match(a.queueProgressBoard(),good);
 if(stale==="error"){failed=true;await a.refreshQueueProgress();}else nav.onLine=false;
 const out=a.queueProgressBoard();assert.match(out,/Q-019/);assert.match(out,/向現場人員確認/);assert.doesNotMatch(out,/已叫到您的號碼|hold-my-number|resume-my-number|cancel-my-number|save-queue-near-alert|queue-line-reply/);assert.match(out,/queue-refresh/);assert.match(out,/cross-back/);
 nav.onLine=true;assert.match(a.queueProgressBoard(),/向現場人員確認/);failed=false;await a.refreshQueueProgress();assert.match(a.queueProgressBoard(),good);
 });
}

test("offline redraws immediately and only a new scoped response restores actions",async()=>{
 const nav={onLine:true},listeners={},pending=[];let redraws=0,calls=0;
 const a=new Function("authState","customerState","lineState","queueState","routeState","rpc","render","btn","esc","formatTaipeiCreated","jsStatus","document","navigator","window",src+"\nreturn {refreshQueueProgress,queueProgressBoard,initializeQueueProgressNetwork};")(
 {session:{user:{id:"qa"}}},{},{lineLinkStatus:"linked",lineConfig:{messagingReady:true}},
 {progressTicketId:"a",queueNearAlertSettings:{a:3}},
 {view:"customer",slug:"qa",customerTab:"progress"},async name=>{
  if(name!=="so_queue_live")return {threshold:3};
  calls++;
  if(calls===1)return {current:"Q-019",mine:{id:"a",number:"Q-019",status:"CALLED",ahead:0}};
  return new Promise(resolve=>pending.push(resolve));
 },()=>{redraws++;},(_l,x)=>x,String,String,String,{documentElement:{dataset:{storeLiveMode:"realtime"}}},nav,
 {addEventListener:(name,fn)=>{listeners[name]=fn;}});
 a.initializeQueueProgressNetwork();
 await a.refreshQueueProgress();
 const old=a.refreshQueueProgress();
 assert.match(a.queueProgressBoard(),/已叫到您的號碼/);
 const before=redraws;
 nav.onLine=false;listeners.offline();
 assert.equal(redraws,before+1);assert.match(a.queueProgressBoard(),/向現場人員確認/);
 nav.onLine=true;listeners.online();assert.equal(calls,3);
 assert.match(a.queueProgressBoard(),/向現場人員確認/);
 pending[0]({current:"Q-019",mine:{id:"a",number:"Q-019",status:"CALLED"}});
 await old;assert.match(a.queueProgressBoard(),/向現場人員確認/);
 pending[1]({current:"Q-020",mine:{id:"a",number:"Q-019",status:"ARRIVED"}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(a.queueProgressBoard(),/門市已確認您到場/);
});
