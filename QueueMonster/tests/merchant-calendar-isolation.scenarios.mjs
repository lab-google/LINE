import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Run the actual calendar functions with deterministic RPC receipts; never connect to Supabase.
const read=file=>readFileSync(new URL('../saas/app/'+file,import.meta.url),'utf8')
  .replace(/^import .*?;\s*$/gm,'').replace(/\bexport /g,'');
function harness(){
 const c={authState:{session:{user:{id:"fixture-user"}}},calendarState:{calendarMode:'day',calendarAnchor:'2026-12-07',calendarStatus:'ALL',calendarPage:1,calendarRequestToken:0},
  routeState:{slug:'fixture-a',view:'staff'},staffState:{staffTab:'calendar',staff:{tenant:{}}},authReady:()=>true,
  render:()=>{},box:(t,h)=>t+h,btn:(a,b)=>a+':'+b,esc:String,stat:(a,b)=>a+':'+b,
  field:()=>'',selectedItemsHtml:()=>'',tag:()=>'',calls:[]};
 c.rpc=(name,args)=>new Promise((resolve,reject)=>c.calls.push({name,args,resolve,reject}));
 vm.runInNewContext(read('booking-calendar.js')+'\n'+read('staff/calendar.js'),c);
 c.screen=()=>c.renderStaffCalendar({html:''});
 return c;
}
const booking={total:0,items:[],daily:[]};
const pickup={total:1,amount:179,orders:[{number:'QA-ORDER',total:179,items:[]}]};
test('reservation failure does not discard a valid pickup receipt; retry is reachable',async()=>{
 const h=harness();const result=h.loadBookingCalendar();
 h.calls[0].reject(Error('預約暫時失敗'));h.calls[1].resolve(pickup);await result;
 const screen=h.screen();
 assert.match(screen,/預約暫時失敗/);assert.match(screen,/QA-ORDER/);assert.match(screen,/calendar-refresh/);
 assert.doesNotMatch(screen,/正在讀取取餐日曆/);
});
test('pickup error does not discard reservations or show zero revenue; real empty remains zero',async()=>{
 const h=harness();let result=h.loadBookingCalendar();
 assert.doesNotMatch(h.screen(),/區間有效取餐訂單:0/);
 h.calls[0].resolve(booking);h.calls[1].reject(Error('取餐暫時失敗'));await result;
 assert.match(h.screen(),/取餐暫時失敗/);assert.doesNotMatch(h.screen(),/區間有效取餐訂單:0/);
 result=h.loadBookingCalendar();h.calls[2].resolve(booking);h.calls[3].resolve({total:0,amount:0,orders:[]});await result;
 assert.match(h.screen(),/區間有效取餐訂單:0/);assert.match(h.screen(),/此區間目前沒有有效/);
});
test('same date at another shop: no previous shop rows, page number or late receipts',async()=>{
 const h=harness();let a=h.loadBookingCalendar();h.calls[0].resolve(booking);h.calls[1].resolve(pickup);await a;
 h.calendarState.pickupCalendarPage=2;a=h.loadBookingCalendar();
 h.routeState.slug='fixture-b';const b=h.loadBookingCalendar();assert.equal(h.calls[5].args.p_page,1);
 assert.doesNotMatch(h.screen(),/QA-ORDER/);
 h.calls[4].resolve(booking);h.calls[5].resolve({total:0,amount:0,orders:[]});await b;
 h.calls[2].resolve(booking);h.calls[3].resolve(pickup);await a;
 assert.doesNotMatch(h.screen(),/QA-ORDER/);assert.match(h.screen(),/此區間目前沒有有效/);
});
test('both calendar lanes reject partial nonempty pages instead of presenting them as complete',async()=>{
 const h=harness();const result=h.loadBookingCalendar();
 h.calls[0].resolve({total:2,items:[{number:"QA-BOOKING"}],daily:[]});
 h.calls[1].resolve({...pickup,total:2});await result;
 assert.equal(h.calendarState.calendarResult,null);
 assert.equal(h.calendarState.pickupCalendarResult,null);
 assert.match(h.calendarState.calendarError,/無法核對日曆資料/);
 assert.match(h.calendarState.pickupCalendarError,/無法核對日曆資料/);
});
