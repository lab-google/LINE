import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const full=readFileSync(new URL('../saas/app/staff-history.js',import.meta.url),'utf8');
const code=full.slice(full.indexOf('function completeHistoricalBookingPage'),full.indexOf('\n}',full.indexOf('}finally',full.indexOf('export async function exportHistoricalBookings')))+2).replace('export async','async');
const script=`
const roster=Array.from({length:150},(_,i)=>({id:'b'+i}));
const receipt={query:{p_slug:'test',p_deleted:'active'},result:{page:5,page_size:25,total:150,items:roster.slice(100,125)}};
const routeState={view:'staff'},staffState={staffTab:'bookings',staff:{role:'OWNER'}},feedbackState={};
const readyHistoryBookingReceipt=()=>receipt,taipei=()=>'',historyCsvContent=()=>'',setTimeout=()=>{};
const rpc=async(_,q)=>{const items=roster.slice((q.p_page-1)*100,q.p_page*100);if(CHANGED&&q.p_page===2)items[0]={id:'replacement'};return {items,total:150,page:q.p_page,page_size:100,has_more:q.p_page===1};};
`;
for (const changed of [true,false]) test('history export anchors page 5 across larger CSV page: '+changed,async()=>{
 const feedback=[],files=[];
 await vm.runInNewContext(code+'\n'+script+'\nexportHistoricalBookings()',{
  CHANGED:changed,render:()=>{},showActionFeedback:(...args)=>feedback.push(args),Blob,
  URL:{createObjectURL:()=>'',revokeObjectURL(){}},document:{body:{append(){}},createElement:()=>({click(){files.push(1)},remove(){}})}
 });
 assert.equal(files.length,changed?0:1);
 assert.match(feedback.at(-1)[0],changed?/目前頁面的預約已變動/:/150 筆/);
});
