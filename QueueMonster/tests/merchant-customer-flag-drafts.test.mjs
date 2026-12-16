import {readFileSync} from "node:fs";import {test} from "node:test";import assert from "node:assert/strict";
const read=p=>readFileSync(new URL("../saas/app/"+p,import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const code=[read("staff/customer-book.js"),read("actions/queue-settings.js"),read("form-events.js")].join("\n");
async function fixture(){
 let els={},reply={customer_id:"a",saved:true};const listeners={},writes=[],feedback=[];
 const entries=[{id:"a",name:"QA甲",notes:"甲原始",tags:["甲"],bookings:1},{id:"b",name:"QA乙",notes:"乙原始",tags:["乙"],bookings:2}];
 const state={staff:{tenant:{slug:"qa"},role:"OWNER"},staffTab:"customers",customerFlagSelected:"a"};
 const route={slug:"qa",view:"staff",$:id=>els[id]},args={staffState:state,routeState:route,authState:{session:{user:{id:"owner"}}},authReady:()=>true,
   render:()=>{},esc:String,btn:(name,action)=>name+action,field:(l,id,y)=>y,
   trackHistoryFilterInput:()=>{},document:{addEventListener:(k,fn)=>listeners[k]=fn},
   act:async fn=>{try{feedback.push(await fn())}catch(e){feedback.push(e.message)}},
   rpc:async (n,args)=>{writes.push(args);if(reply instanceof Error)throw reply;return reply;},val:id=>els[id]?.value?.trim()||""};
 const app=new Function(...Object.keys(args),code+"\nreturn {initializeFormEvents,refreshStaffCustomerBook,renderStaffCustomerBook,handleQueueSettings};")(...Object.values(args));
 app.initializeFormEvents();await app.refreshStaffCustomerBook(async()=>entries,()=>{});
 function set(id,notes){
  els={"customer-flag-picker":{value:id},"customer-flag-notes":{value:notes,id:"customer-flag-notes"},"customer-flag-tags":{value:"甲、待確認"},"customer-flag-blacklisted":{checked:true},"customer-flag-block":{checked:false}};
 }
 return {state,route,writes,feedback,load:rows=>app.refreshStaffCustomerBook(async()=>rows,()=>{}),html:app.renderStaffCustomerBook,set,reply:r=>reply=r,notes:()=>listeners.input({target:els["customer-flag-notes"]}),save:()=>app.handleQueueSettings(null,null,"save-customer-flags","")};
}
test("draft notes remain only for that customer when switching and coming back",async()=>{
 const f=await fixture();f.set("a","甲待確認");f.notes();f.state.customerFlagSelected="b";
 assert.match(f.html(),/乙原始/);assert.doesNotMatch(f.html(),/甲待確認/);
 f.state.customerFlagSelected="a";assert.match(f.html(),/甲待確認/);
});
test("failed or wrong-customer acknowledgment does not lose a draft or show success, valid one clears it",async()=>{
 const f=await fixture();f.set("a","甲待確認");
 for(const reply of [Error("offline"),{customer_id:"b",saved:true}]){
   f.reply(reply);await f.save();assert.match(f.html(),/甲待確認/);assert.doesNotMatch(f.feedback.at(-1),/已保存/);
 }
 f.reply({customer_id:"a",saved:true});await f.save();
 assert.deepEqual(f.writes.at(-1),{p_slug:"qa",p_user_id:"a",p_notes:"甲待確認",p_tags:["甲","待確認"],p_blacklisted:true,p_block_new_bookings:false});
 assert.match(f.feedback.at(-1),/已保存/);assert.doesNotMatch(f.html(),/甲待確認/);
});

test("invalid customer receipt never exposes customer actions; legitimate retries still render",async()=>{
 const f=await fixture();
 for(const rows of [[null],[{id:" " }],[{id:"a"},{id:"a"}],[{id:"a",tags:"錯誤"}]]){
  await f.load(rows);
  assert.match(f.html(),/重新讀取顧客簿/);
  assert.doesNotMatch(f.html(),/save-customer-flags|沒有預約或訂餐顧客/);
 }
 await f.load([]);assert.match(f.html(),/沒有預約或訂餐顧客/);
 await f.load([{id:"a",name:"QA重試",tags:[],bookings:1}]);
 assert.match(f.html(),/QA重試/);
 assert.match(f.html(),/save-customer-flags/);
});
