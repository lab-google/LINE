import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const full=readFileSync(new URL('../saas/app/staff-history.js',import.meta.url),'utf8');
const code=full.slice(full.indexOf('export function safeHistoryCsvCell'),full.indexOf('export function customerHistoryDialog')).replace(/^export /gm,'');
const script=`
const roster=Array.from({length:150},(_,i)=>({id:'b'+i,party:2,day:'2026-12-18',time:'12:15',status:'CONFIRMED',selected_items:[{name:'午餐'}]}));
const receipt={query:{p_slug:'test',p_deleted:'active'},result:{page:5,page_size:25,total:150,items:roster.slice(100,125)}};
const routeState={view:'staff'},staffState={staffTab:'bookings',staff:{role:'OWNER'}},feedbackState={};
const readyHistoryBookingReceipt=()=>receipt,taipei=()=>'',jsStatus=x=>x,formatTaipeiCreated=x=>x||'',setTimeout=()=>{};
const rpc=async(_,q)=>{const items=roster.slice((q.p_page-1)*100,q.p_page*100);if(q.p_page===2)items[0]={...items[0],...CHANGE};return {items,total:150,page:q.p_page,page_size:100,has_more:q.p_page===1};};
`;
for(const [label,change,shouldDownload] of [
 ['same rows',{},true],['different id',{id:'replacement'},false],['party changed',{party:3},false],
 ['moved booking',{time:'14:15'},false],['cancelled booking',{status:'CANCELLED'},false],
 ['different service',{selected_items:[{name:'晚餐'}]},false],['now hidden',{deleted_at:'2026-12-18'},false],
 ['metadata outside the CSV',{internal_note:'unchanged export',selected_items:[{name:'午餐',internal_id:4}]},true]
])test('history export reconciles displayed page 5 across CSV pages: '+label,async()=>{
 const feedback=[],files=[];
 await vm.runInNewContext(code+'\n'+script+'\nexportHistoricalBookings()',{
  CHANGE:change,render:()=>{},showActionFeedback:(...args)=>feedback.push(args),Blob,
  URL:{createObjectURL:()=>'',revokeObjectURL(){}},document:{body:{append(){}},createElement:()=>({click(){files.push(1)},remove(){}})}
 });
 assert.equal(files.length,shouldDownload?1:0);
 assert.match(feedback.at(-1)[0],shouldDownload?/150 筆/:/目前頁面的預約已變動/);
});
