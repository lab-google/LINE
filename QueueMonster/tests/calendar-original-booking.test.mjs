import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calendarDesk,leaveCalendarDesk,focusCalendarDesk} from '../saas/app/calendar-desk.js';
const a={id:'a',number:'P003',name:'同名試用客',day:'2026-12-20',time:'11:00',party:1,status:'CONFIRMED'};
const b={...a,id:'b',number:'P004'};
const records=(open=[a,b],done=[],hidden=[])=>({tenant:{slug:'shop-a'},pending_reservations:open,processed_reservations:done,deleted_reservations:hidden});
const scope=(staff=records(),slug='shop-a',actor='staff-a')=>calendarDesk(staff,slug,actor);
test('same name and time, exactly the selected original ID; does not write either record',()=>{
 leaveCalendarDesk();const staff=records();const original=JSON.stringify(staff);const desk=scope(staff);
 assert.ok(desk.open('b',[a,b]));assert.equal(scope(staff).record,b);assert.equal(JSON.stringify(staff),original);
});
test('when a booking moves from pending to processed the original is re-read, not the saved row copy',()=>{
 leaveCalendarDesk();scope().open('a',[a,b]);const completed={...a,status:'COMPLETED'};
 assert.equal(scope(records([b],[completed])).record,completed);
});
test('older calendar-only rows and hidden records cannot be acted on, including after an open',()=>{
 leaveCalendarDesk();const desk=scope(records([b],[],[a]));assert.equal(desk.stateFor(a),'unavailable');
 assert.equal(desk.open('a',[a]),false);assert.equal(desk.open('b',[a]),false);assert.equal(desk.open('b',[{...b,deleted_at:'now'}]),false);
 assert.ok(desk.open('b',[b]));const missing=scope(records([a],[],[b]));assert.equal(missing.current,'b');assert.equal(missing.record,null);
});
test('duplicate stable IDs across active lists are ambiguous, so neither original can be opened',()=>{
 leaveCalendarDesk();const desk=scope(records([a],[{...b,id:a.id}]));
 assert.equal(desk.stateFor(a),'unavailable');assert.equal(desk.open(a.id,[a]),false);
});
test('same ID with a changed status, date, time, or party never opens from the stale calendar row',()=>{
 leaveCalendarDesk();const desk=scope();for(const change of [{status:'COMPLETED'},{day:'2026-12-21'},{time:'10:00'},{party:2}]){
  const other={...a,...change};assert.equal(desk.stateFor(other),'changed');assert.equal(desk.open(a.id,[other]),false);
 }
 assert.ok(desk.open(a.id,[{...a,time:'11:00:00',party:'1'}]));
});
test('a different store or staff viewer cannot inherit a selection; ordinary navigation clears it',()=>{
 leaveCalendarDesk();scope().open('a',[a]);assert.equal(scope(records(),'shop-b'),null);
 assert.equal(scope(records(),'shop-a',''),null);assert.equal(scope(records(),'shop-a','staff-b').current,'');
 const second={...records(),tenant:{slug:'shop-b'}};assert.equal(scope(second,'shop-b').current,'');leaveCalendarDesk();assert.equal(scope().current,'');
});
const js=readFileSync(new URL('../saas/app/actions/staff-calendar.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replace(/^export /gm,'');
function fixture(){
 leaveCalendarDesk();const staffState={staff:records(),staffTab:'calendar'},routeState={slug:'shop-a',view:'staff'},authState={session:{user:{id:'staff-a'}}};
 const calendarState={calendarTenant:'shop-a',calendarLoading:false,calendarResult:{items:[a,b]},calendarPage:2};
 const events=[],body={}; const document={body,activeElement:body},history={replaceState:(...args)=>events.push(['url',args[2]])};
 const deps={calendarDesk,leaveCalendarDesk,focusCalendarDesk:(_doc,id)=>events.push(['focus',id]),authState,calendarState,routeState,staffState,
   history,document,location:{href:'https://test.invalid/?merchant=shop-a&tab=calendar'},render:()=>events.push(['render',staffState.staffTab]),
   loadBookingCalendar:async page=>events.push(['read-calendar',page])};
 const handler=new Function(...Object.keys(deps),js+'; return handleStaffCalendar;')(...Object.values(deps));
 return {handler,staffState,calendarState,routeState,authState,events};
}
test('actual signed-in frontend action joins only current staff workspace to current calendar receipt; normal back refreshes same page',async()=>{
 const h=fixture();const press=(act,id)=>h.handler(null,null,act,id);
 await press('open-calendar-booking','b');assert.equal(h.staffState.staffTab,'bookings');assert.equal(scope().record,b);
 assert.deepEqual(h.events,[['url','/?merchant=shop-a&tab=bookings'],['render','bookings'],['focus',null]]);
 await press('back-calendar-booking');await Promise.resolve();assert.equal(h.staffState.staffTab,'calendar');assert.equal(scope().current,'');
 assert.deepEqual(h.events.slice(-2),[['read-calendar',2],['focus','b']]);
});
test('non-current or loading calendar, wrong staff view and a missing original cannot navigate',async()=>{
 for(const change of [h=>h.routeState.view='customer',h=>h.staffState.staffTab='bookings',h=>h.calendarState.calendarTenant='shop-b',
 h=>h.calendarState.calendarLoading=true,h=>h.authState.session=null,h=>h.calendarState.calendarResult.items=[a]]){
  const h=fixture();change(h);await h.handler(null,null,'open-calendar-booking','b');assert.deepEqual(h.events,[]);assert.equal(scope().current,'');
 }
});
test('focus returns to the same visible calendar row, or the date heading when status filter excludes it',()=>{
 const got=[],button={dataset:{id:'b'},focus:()=>got.push('b')},date={focus:()=>got.push('date')},original={focus:()=>got.push('original')};
 const doc={querySelectorAll:()=>[button],getElementById:()=>original,querySelector:()=>date};
 focusCalendarDesk(doc,null);focusCalendarDesk(doc,'b');focusCalendarDesk(doc,'a');assert.deepEqual(got,['original','b','date']);
});
