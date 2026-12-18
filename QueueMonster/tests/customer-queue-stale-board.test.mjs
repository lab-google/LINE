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

test("missed ticket guides cancellation first and only a current verified cancellation links to the same store number form",async()=>{
 const nav={onLine:true},route={view:"customer",slug:"qa",customerTab:"progress"};
 const shop={tenant:{slug:"qa",modules:{queue:true}},queue_session:{code:"MORNING"}};
 let status="PASSED",latestSession;
 const a=new Function("authState","customerState","lineState","queueState","routeState","rpc","render","btn","esc","formatTaipeiCreated","jsStatus","document","navigator",src+"\nreturn {refreshQueueProgress,queueProgressBoard};")(
  {session:{user:{id:"qa"}}},{customer:shop},{lineLinkStatus:"linked",lineConfig:{}},{progressTicketId:"a",queueNearAlertSettings:{}},
  route,async()=>({current:"Q-020",queue_session:latestSession,mine:{id:"a",number:"Q-019",status}}),()=>{},
  (label,act,_style,attrs)=>'<button data-act="'+act+'" '+attrs+'>'+label+'</button>',String,String,String,
  {documentElement:{dataset:{storeLiveMode:"realtime"}}},nav);
 await a.refreshQueueProgress();
 const missed=a.queueProgressBoard();assert.match(missed,/請先取消這張號碼/);assert.match(missed,/cancel-my-number/);assert.doesNotMatch(missed,/data-tab="queue"/);
 status="CANCELLED";await a.refreshQueueProgress();
 const reentry=a.queueProgressBoard();assert.match(reentry,/data-nav="customer" data-tab="queue">前往重新取號/);
 assert.doesNotMatch(reentry,/cancel-my-number/);
 shop.tenant.slug="different";assert.doesNotMatch(a.queueProgressBoard(),/前往重新取號/);
 shop.tenant.slug="qa";shop.tenant.modules.queue=false;assert.doesNotMatch(a.queueProgressBoard(),/前往重新取號/);
 shop.tenant.modules.queue=true;shop.queue_session.code="REST";assert.doesNotMatch(a.queueProgressBoard(),/前往重新取號/);
 shop.queue_session.code="MORNING";latestSession={code:"REST"};await a.refreshQueueProgress();
 assert.doesNotMatch(a.queueProgressBoard(),/前往重新取號/);
 latestSession={code:"MORNING"};await a.refreshQueueProgress();assert.match(a.queueProgressBoard(),/前往重新取號/);
 nav.onLine=false;assert.doesNotMatch(a.queueProgressBoard(),/前往重新取號/);
});

test("private progress announces the matched ticket's service unit and session, without borrowing another lane",async()=>{
 let receipt={current:"C2-014",unit_name:"第二診間",session_name:"下午門診 & 複診",mine:{id:"own",number:"C2-015",status:"CALLED"}};
 const a=new Function("authState","customerState","lineState","queueState","routeState","rpc","render","btn","esc","formatTaipeiCreated","jsStatus","document","navigator",src+"\nreturn {refreshQueueProgress,queueProgressBoard};")(
  {session:{user:{id:"qa"}}},{},{lineLinkStatus:"linked",lineConfig:{}},{progressTicketId:"own",queueNearAlertSettings:{}},
  {view:"customer",slug:"qa",customerTab:"progress"},async()=>receipt,()=>{},(_label,action)=>action,
  value=>String(value).replaceAll("&","&amp;").replaceAll("<","&lt;"),String,String,
  {documentElement:{dataset:{storeLiveMode:"realtime"}}},{onLine:true});
 await a.refreshQueueProgress();
 assert.match(a.queueProgressBoard(),/服務窗口：第二診間 ・ 下午門診 &amp; 複診/);
 assert.match(a.queueProgressBoard(),/C2-015/);
 receipt={...receipt,unit_name:"另一診間",session_name:"另一場次",mine:{...receipt.mine,id:"wrong"}};
 await a.refreshQueueProgress();
 assert.doesNotMatch(a.queueProgressBoard(),/另一診間|另一場次/);
 assert.match(a.queueProgressBoard(),/無法確認最新叫號/);
 receipt={current:"R013",mine:{id:"own",number:"R013",status:"CALLED"}};
 await a.refreshQueueProgress();
 assert.doesNotMatch(a.queueProgressBoard(),/服務窗口|第二診間/);
 receipt={current:"R014",unit_name:"不相干診間",session_name:"不相干場次",mine:null};
 await a.refreshQueueProgress();
 assert.doesNotMatch(a.queueProgressBoard(),/服務窗口|不相干/);
});
