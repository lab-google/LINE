import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

export function harness(code, scenario) {
 const date='2030-01-02',time='11:30',session=scenario==='session';
 let formParty='3';
 const value=session?'session-a':time;
 const state={editingBookingId:'booking-a',editDate:date,editTime:value,editChosenItems:['item'],editSlots:[1]};
 const route={slug:'shop-a',view:'customer'}, auth={session:{user:{id:'user'}}};
 const log={writes:[],notices:[],message:'',state};
 const valid={id:'booking-a',status:'CONFIRMED',date,time,party:3,changed:true,event_id:'00000000-0000-4000-8000-000000000001'};
 const run=new Function('authState','routeState','customerState','bookingState','val','confirmedEditSlot','bookingEditPartyFits','act','rpc','sendLineNotice','finishManageLink','customerNoticeSuffix',code+'\nreturn handleBookingRecordActions;')(
  auth,route,{customer:{my_reservations:[{id:'booking-a',status:'CONFIRMED',session_id:session?value:null}]}},state,
  k=>({'edit-book-date':date,'edit-book-time':value,'edit-book-party':formParty})[k],
  ()=>({time,label:'第一診 11:30'}),()=>true,
  async fn=>{try{log.message=await fn()}catch(e){log.message=e.message}},
  async(...args)=>{log.writes.push(args);if(scenario==='switch'){route.slug='shop-b';state.editingBookingId='booking-b'}
   if(scenario==='newer-menu')state.editChosenItems=['newer'];
   if(scenario==='newer-party')formParty='4';
   if(scenario==='newer-date')state.editDate='2030-01-03';
   if(scenario==='transport')throw Error('connection reset');
   return ({wrong:{...valid,id:'booking-z'},time:{...valid,time:'01:00'},event:{...valid,event_id:null},empty:null,noop:{...valid,changed:false}})[scenario]??(scenario==='empty'?null:valid)},
  (...args)=>log.notices.push(args),()=>{},()=> '');
 return async()=>{await run(null,null,'save-book-edit','');return log};
}

if(!process.env.RECEIPT_BROWSER){
 const code=fs.readFileSync(process.env.RECEIPT_TEST_SOURCE||new URL('../saas/app/actions/booking-record-actions.js',import.meta.url),'utf8')
  .split('\n').filter(l=>!l.startsWith('import ')).join('\n').replace('export async function','async function');
 for(const scenario of ['wrong','time','event','empty','switch','transport','noop','success','session'])test(scenario,async()=>{
  const q=await harness(code,scenario)();
  assert.equal(q.writes.length,1);
  assert.equal(q.writes[0][1].p_slug,'shop-a');
  const accepted=['noop','success','session'].includes(scenario);
  assert.equal(q.notices.length,Number(['success','session'].includes(scenario)));
  assert.equal(q.state.editingBookingId,accepted?'':scenario==='switch'?'booking-b':'booking-a');
  assert.match(q.message,accepted?/預約(已更新|資料沒有變更)/:/無法確認預約是否已改期/);
 });
 for(const scenario of ['newer-menu','newer-party','newer-date'])test(scenario,async()=>{
  const q=await harness(code,scenario)();
  assert.equal(q.writes.length,1);
  assert.equal(q.notices.length,1);
  assert.equal(q.state.editingBookingId,'booking-a');
  assert.match(q.message,/已儲存。後續編輯仍在畫面上，尚未送出/);
  if(scenario==='newer-menu')assert.deepEqual(q.state.editChosenItems,['newer']);
  if(scenario==='newer-date')assert.equal(q.state.editDate,'2030-01-03');
 });

}
