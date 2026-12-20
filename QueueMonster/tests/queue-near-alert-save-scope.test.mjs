import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const read=p=>readFileSync(new URL("../saas/app/"+p,import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const src=read("queue-progress.js")+"\n"+read("actions/queue-line-actions.js");
async function fixture({input="3",receipt={ticket_id:"ticket-a",threshold:3},hop=false}={}){
 const selector=input===null?null:{value:input,isConnected:true};
 const save={dataset:{id:"ticket-a"},isConnected:true};
 const route={slug:"qa-a",customerTab:"progress",view:"customer",$:()=>selector}, queues={progressTicketId:"ticket-a",queueNearAlertSettings:{"ticket-a":5}};
 const writes=[],events=[];let reads=0;
 const args={routeState:route,queueState:queues,authState:{session:{user:{id:"qa"}}},lineState:{lineLinkStatus:"linked"},customerState:{},navigator:{onLine:true},
   act:async fn=>{try{events.push(["success",await fn()])}catch(e){events.push(["error",e.message])}},
   rpc:async (name,p)=>{if(name==="so_queue_live"){reads++;return {mine:{id:p.p_ticket_id,status:"WAITING"}};}
     if(name==="so_customer_get_queue_near_alert")return {threshold:5};
     writes.push(p);
     if(hop){route.slug="qa-b";queues.progressTicketId="ticket-b";}
     return receipt;},render:()=>{},val:()=>input,showActionFeedback:m=>events.push(["error",m])};
 const api=new Function(...Object.keys(args),src+"\nreturn {refreshQueueProgress,handleQueueLineActions};")(...Object.values(args));
 await api.refreshQueueProgress();await new Promise(setImmediate);
 await api.handleQueueLineActions(null,save,"save-queue-near-alert","ticket-a");
 return {writes,events,reads};
}
test("missing select does not implicitly turn off reminders",async()=>{const f=await fixture({input:null});assert.equal(f.writes.length,0);assert.equal(f.events[0][0],"error");});
test("wrong ticket/threshold and missing receipts cannot claim success",async()=>{
 for(const receipt of [null,{ticket_id:"ticket-b",threshold:3},{ticket_id:"ticket-a",threshold:5}]){
 const f=await fixture({receipt});assert.equal(f.writes.length,1);assert.match(f.events[0][1],/無法確認/);assert.equal(f.events[0][0],"error");}
});
test("switching stores while save is in flight neither reports success on B nor refreshes B",async()=>{
 const f=await fixture({hop:true});assert.equal(f.writes.length,1);assert.equal(f.reads,1);assert.match(f.events[0][1],/原號碼/);assert.equal(f.events[0][0],"error");
});
test("matches exact ticket and allows explicit off, 3 and 5",async()=>{
 for(const threshold of [0,3,5]){
 const f=await fixture({input:String(threshold),receipt:{ticket_id:"ticket-a",threshold}});
 assert.deepEqual(f.writes,[{p_ticket_id:"ticket-a",p_threshold:threshold}]);assert.equal(f.events[0][0],"success");}
});
