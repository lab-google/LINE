import {readFileSync} from "node:fs";
import {test} from "node:test";import assert from "node:assert/strict";
const f=p=>readFileSync(new URL("../saas/app/"+p,import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const code=[f("booking-calendar.js"),f("staff/calendar.js"),f("actions/staff-calendar.js")].join("\n");
function fixture(){
 const calls=[],calendarState={calendarMode:"day",calendarAnchor:"2026-12-16",calendarStatus:"ALL",calendarPage:1,calendarRequestToken:0};
 const authState={session:{user:{id:"qa-a"}}};
 const args={authState,calendarState,routeState:{slug:"qa-a",view:"staff"},staffState:{staffTab:"calendar",staff:{tenant:{}}},authReady:()=>true,rpc:(name,params)=>new Promise((resolve,reject)=>calls.push({name,params,resolve,reject})),
 render:()=>{},esc:String,box:(h,b)=>h+b,btn:(h,a)=>h+"["+a+"]",field:()=>"",selectedItemsHtml:()=>"",stat:(l,n)=>l+n,tag:String};
 const api=new Function(...Object.keys(args),code+"\nreturn {loadBookingCalendar,renderStaffCalendar,handleStaffCalendar};")(...Object.values(args));
 return {calls,authState,state:calendarState,html:()=>api.renderStaffCalendar({html:""}),route:args.routeState,load:api.loadBookingCalendar,press:a=>api.handleStaffCalendar(null,null,a,"")};
}
const pickup={total:1,amount:60,orders:[{pickup_at:"13:00",number:"P-81",total:60}]};
const booking={daily:[],items:[{number:"R-81",day:"2026-12-16",time:"13:00"}],total:1};
const tick=()=>new Promise(setImmediate);
test("pickup can render before bookings; retry bookings does not clear or refetch pickup",async()=>{
 const h=fixture(),initial=h.load();h.calls[1].resolve(pickup);await tick();const first=h.html();
 h.calls[0].reject(Error("bookings delayed"));await initial;await h.press("calendar-refresh");const during=h.html();
 const calls=h.calls.slice(2).map(x=>x.name);h.calls.slice(2).forEach((x)=>x.name==="so_pickup_calendar"?x.resolve(pickup):x.resolve(booking));await tick();
 assert.match(first,/P-81/);assert.match(first,/正在讀取預約日曆/);assert.match(during,/P-81/);assert.deepEqual(calls,["so_staff_reservation_calendar"]);assert.match(h.html(),/R-81/);
});
test("reverse: booking renders while pickup is pending; retry pickup keeps booking intact",async()=>{
 const h=fixture(),initial=h.load();h.calls[0].resolve(booking);await tick();const first=h.html();h.calls[1].reject(Error("pickup offline"));await initial;
 await h.press("pickup-calendar-refresh");const during=h.html(),calls=h.calls.slice(2).map(x=>x.name);h.calls.slice(2).forEach(x=>x.resolve(pickup));await tick();
 assert.match(first,/R-81/);assert.match(first,/正在讀取取餐日曆/);assert.match(during,/R-81/);assert.deepEqual(calls,["so_pickup_calendar"]);assert.match(h.html(),/P-81/);
});
test("a pending old-store lane never replaces the current store",async()=>{
 const h=fixture(),old=h.load();h.route.slug="qa-b";const current=h.load();
 h.calls[2].resolve(booking);h.calls[3].resolve(pickup);await current;
 h.calls[0].resolve({daily:[],items:[{number:"OLD-STORE"}]});h.calls[1].resolve({orders:[{number:"OLD-STORE"}]});await old;
 assert.doesNotMatch(h.html(),/OLD-STORE/);assert.match(h.html(),/R-81/);assert.match(h.html(),/P-81/);
});

test("late lanes from a previous account cannot render in the same shop",async()=>{
 const h=fixture(),old=h.load();h.authState.session={user:{id:"qa-b"}};
 h.calls[0].resolve(booking);h.calls[1].resolve(pickup);await old;
 assert.doesNotMatch(h.html(),/R-81|P-81/);
});
test("both calendars recover an out-of-range page after data shrinks",async()=>{
 const h=fixture(),first=h.load();h.calls[0].resolve({...booking,total:101});h.calls[1].resolve({...pickup,total:101});await first;
 h.state.pickupCalendarPage=2;
 const pending=h.load(2);
 assert.deepEqual(h.calls.slice(2).map(x=>x.params.p_page),[2,2]);
 h.calls[2].resolve({...booking,total:1,items:[]});h.calls[3].resolve({...pickup,total:1,orders:[]});await tick();
 assert.deepEqual(h.calls.slice(4).map(x=>x.params.p_page),[1,1]);
 h.calls[4].resolve(booking);h.calls[5].resolve(pickup);await pending;
 assert.equal(h.state.calendarPage,1);assert.equal(h.state.pickupCalendarPage,1);
 assert.match(h.html(),/R-81/);assert.match(h.html(),/P-81/);
});
test("a stale tab never starts a page recovery",async()=>{
 const h=fixture(),first=h.load();h.calls[0].resolve({...booking,total:101});h.calls[1].resolve({...pickup,total:101});await first;
 const pending=h.load(2,"booking");h.route.slug="another-shop";
 h.calls[2].resolve({...booking,items:[]});await pending;
 assert.equal(h.calls.length,3);
});
test("an incomplete successful receipt fails only its own calendar, never displays false empty",async()=>{
 const h=fixture(),first=h.load();h.calls[0].resolve({total:0,daily:[]});h.calls[1].resolve(pickup);await first;
 assert.equal(h.state.calendarResult,null);assert.match(h.html(),/無法核對日曆資料/);assert.match(h.html(),/P-81/);
 const next=h.load(1);h.calls[2].resolve(booking);h.calls[3].resolve({total:1,amount:60,orders:[]});await next;
 assert.equal(h.state.pickupCalendarResult,null);assert.match(h.html(),/無法核對日曆資料/);assert.match(h.html(),/R-81/);
});
