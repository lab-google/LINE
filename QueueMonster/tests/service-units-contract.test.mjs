import {staffSessionCurrent,staffTicketCurrent} from "../saas/app/staff/queue-scope.js";
import {queueCallAvailability} from "../saas/app/staff/queue-eligibility.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "./helpers/source-fs.mjs";
import { spawnSync } from "node:child_process";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const ui = read("saas/index.html");
const board = read("saas/board.html");
const bridge = read("supabase/functions/line-bridge/index.ts");
const sql = read("supabase/migrations/20261105_unified_service_queues.sql");
const lookup = read("supabase/migrations/20261105_unified_service_queues_records.sql");
const prd = read("PRD.md");

test("new service-unit switches are opt-in with legacy booking/queue modules retained", () => {
  for (const key of ["multi_unit_enabled", "grouped_units_enabled", "checkin_queue_enabled"])
    assert.match(sql, new RegExp(key + "[^\\n]*default false"));
  assert.match(ui, /unitEnabled=\(\)=>unitConfig\?\.multi===true/);
  assert.match(ui, /if\(!m\.reservation\)/);
  assert.match(ui, /else if\(unitEnabled\(\)\)html=unitBookingPanel\(\)/);
  assert.match(ui, /else if\(unitEnabled\(\)\)html=unitQueuePanel\(\)/);
  assert.match(ui, /so_book_with_contact_once/);
  assert.match(ui, /so_take_number_with_party/);
});

test("one shared tenant and resource model, not separate doctor/restaurant products", () => {
  assert.match(sql, /alter table public\.so_booking_resources/);
  assert.match(sql, /create table if not exists public\.so_service_sessions/);
  assert.match(sql, /foreign key \(tenant_id,unit_id\) references public\.so_booking_resources/);
  assert.match(sql, /add column if not exists service_session_id uuid/);
  assert.match(ui, /so_unit_manage/);
  assert.match(ui, /unitSettingsPanel/);
  assert.match(ui, /unitEnabled\(\)\?"":box\("預約資源/);
  assert.match(prd, /2026-11-05 通用服務單位/);
});

test("session booking protects capacity, idempotency, and tenant isolation", () => {
  assert.match(sql, /create or replace function public\.so_unit_book_once/);
  assert.match(sql, /for update/);
  assert.match(sql, /client_request_id=p_request_id/);
  assert.match(sql, /service_session_id=s\.id/);
  assert.match(sql, /if \(select coalesce\(sum\(party_size\),0\)/);
  assert.match(sql, /if v_count\+new\.party_size>s\.capacity/);
});

test("check-in is atomic and does not duplicate reservation queue ticket", () => {
  assert.match(sql, /create or replace function public\.so_unit_checkin/);
  assert.match(sql, /where reservation_id=r\.id for update/);
  assert.match(sql, /'replayed',true/);
  assert.match(sql, /private\.so_next_ticket_number/);
  assert.match(sql, /'RESERVATION'/);
  assert.match(ui, /so_unit_checkin/);
  assert.match(ui, /so_staff_set_reservation_status/);
});

test("independent queue RPC isolates current service session; link record lookup is authorized", () => {
  assert.match(sql, /create or replace function public\.so_unit_call/);
  assert.match(sql, /service_session_id=s\.id/);
  assert.match(sql, /create or replace function public\.so_unit_progress/);
  assert.match(sql, /create or replace function public\.so_unit_set_ticket_status/);
  assert.match(lookup, /private\.so_role\(t\.id\)/);
  assert.match(lookup, /so_line_links me/);
  assert.match(sql, /alter table public\.so_service_sessions enable row level security/);
});

test("one responsive TV board handles single and multiple queues without customer data", () => {
  assert.match(board, /so_unit_public_board/);
  assert.match(board, /so_public_board/);
  assert.match(board, /selectedSession/);
  assert.match(board, /renderUnits\(/);
  assert.doesNotMatch(board, /customer_name|customer_phone|line_sub|service_role/i);
  assert.match(board, /textContent/);
  assert.match(sql, /grant execute on function public\.so_unit_public_board\(text,uuid\) to anon,authenticated/);
});

test("LINE notice includes scoped session and preserves existing recipient behavior", () => {
  assert.match(bridge, /serviceSessionNoticeLines/);
  assert.match(bridge, /ticket\.service_session_id/);
  assert.match(bridge, /scope\(db\.from\("qm_tickets"\)/);
  assert.match(bridge, /LINE_MESSAGING_ACCESS_TOKEN/);
  assert.match(bridge, /line_sub/);
});

test("new customer and board module JavaScript parses", () => {
  for (const [name, html] of [["index.html",ui],["board.html",board]]) {
    const matches = [...html.matchAll(/<script\b[^>]*type=["']module["'][^>]*>([\s\S]*?)<\/script>/g)];
    assert.equal(matches.length,1, name);
    const checked=spawnSync(process.execPath,["--input-type=module","--check"],{
      input:matches[0][1],encoding:"utf8"
    });
    assert.equal(checked.status,0,name+": "+checked.stderr);
  }
});


test("settings groups service windows, menu, branches and business profile under a single entry",()=>{
 const view=read("saas/app/staff-view.js");
 const hub=read("saas/app/staff/settings.js");
 assert.match(view,/nav\("設定","settings",staffState\.staffTab,"staff"\)/);
 assert.equal((view.match(/nav\("設定","settings"/g)||[]).length,1);
 assert.doesNotMatch(view,/nav\("菜單及服務設定","menu"/);
 assert.doesNotMatch(view,/nav\("多分店管理","branches"/);
 for(const section of ["profile","operations","catalog","public"])
  assert.match(hub,new RegExp('\\["'+section+'","'));
 assert.match(hub,/renderStaffMenu\(/);
 assert.match(hub,/renderStaffBranches\(/);
 assert.match(hub,/unitSettingsPanel\(/);
 assert.match(hub,/const aliases=\{sessions:"operations",units:"operations",pickup:"catalog",menu:"catalog",branches:"profile",customers:"profile"\}/);
});

test("ordinary shops can create sessions without a window, and edit/delete actions are guarded",()=>{
 const ui=read("saas/app/service-units.js");
 const actions=read("saas/app/actions/service-unit-actions.js");
 const migration=read("supabase/migrations/20261110175000_settings_sessions_optional_window.sql");
 assert.match(ui,/不指定（一般場次）/);
 assert.match(ui,/unit-session-edit/);
 assert.match(ui,/unit-session-delete/);
 assert.match(ui,/unit-session-start",editing\?\.start\|\|"09:00","time"\)/);
 assert.match(actions,/p_action:"session_delete"/);
 assert.match(actions,/const unitId=val\("unit-admin-unit"\)\|\|null/);
 assert.match(actions,/unit_id:unitId,date/);
 assert.match(migration,/is_default_session_unit/);
 assert.match(migration,/deleted_at is null/);
 assert.match(migration,/此場次仍有有效預約或候位號碼/);
});


test("no-window mode lists active sessions linked to real resource ids, including one-unit shops",()=>{
 const ui=read("saas/app/service-units.js");
 const first=ui.indexOf("export function unitList()");
 const last=ui.indexOf("export function unitBookingFingerprint(");
 assert.ok(first>=0&&last>first,"expected pure session selection functions");
 const source=ui.slice(first,last).replaceAll("export function ","function ");
 const factory=new Function("serviceUnitsState","bookingState","routeState","taipei",source+";return {sessionsOf,selectedUnitSession};");
 const date="2099-12-01";
 const s1={id:"session-a",unit_id:"unit-a",date,start:"09:00",end:"12:00",active:true,capacity:20,booked:1};
 const s2={id:"session-b",unit_id:"unit-b",date,start:"10:00",end:"13:00",active:true,capacity:20,booked:0};
 const state={unitConfig:{picker:false,units:[{id:"unit-a",active:true},{id:"unit-b",active:true}],sessions:[s1,s2]},unitChoice:"unit-a",unitCategory:"",unitSessionChoice:"session-b"};
 const app=factory(state,{bookingParty:2},{customerTab:"reserve"},()=>date);
 assert.equal(app.sessionsOf(null,"reserve").length,2,"null means all active sessions when no window picker");
 assert.equal(app.selectedUnitSession("reserve").id,"session-b","explicit session remains selectable across named units");
 state.unitConfig.picker=true;
 assert.equal(app.selectedUnitSession("reserve").id,"session-a","picker limits sessions to chosen named unit");
 state.unitConfig.units=[{id:"unit-a",active:true}];state.unitConfig.sessions=[s1];
 assert.equal(app.selectedUnitSession("reserve").id,"session-a","single window works whether picker is on or off");
 state.unitConfig.picker=false;
 assert.equal(app.selectedUnitSession("reserve").id,"session-a","ordinary shop default unit still provides sessions");
 assert.match(ui,/dateInNinetyDays\(\)/);
});

test("session based booking date picker agrees with the backend 90-day session limit",()=>{
 const ui=read("saas/app/service-units.js"),dates=read("saas/app/booking-edit.js");
 const match=dates.match(/export function dateInNinetyDays\(\)\{[\s\S]*?\n\}/);
 assert.ok(match,"90-day helper exists");
 const compute=new Function("taipei",match[0].replace("export ","")+";return dateInNinetyDays;")(()=> "2026-11-11");
 assert.equal(compute(),"2027-02-09");
 assert.match(ui,/max="'\+dateInNinetyDays\(\)\+'"/);
 assert.match(read("supabase/migrations/20261110175000_settings_sessions_optional_window.sql"),/interval '90 days'|\+90/);
});

test("QueueMonster FK performance migration is additive and retains board RLS semantics",()=>{
 const sql=read("supabase/migrations/20261111090000_queue_monster_fk_index_performance.sql");
 assert.equal((sql.match(/CREATE INDEX IF NOT EXISTS/g)||[]).length,15);
 assert.doesNotMatch(sql,/\\b(?:TRUNCATE|DROP TABLE|DELETE FROM|UPDATE\\s+public\\.so_)\\b/i);
 for(const table of ["so_audit","so_invites","so_line_links","so_members","so_membership_exits","so_reservations","so_service_rules","so_tenants","so_tickets"]){
  assert.ok(sql.includes("ON public."+table+" ("),"missing covering index on "+table);
 }
 assert.match(sql,/ALTER POLICY so_queue_displays_active_read/);
 assert.match(sql,/TO authenticated/);
 assert.match(sql,/SELECT auth\.uid\(\)/);
 assert.match(sql,/t\.status='ACTIVE'/);
});


test("one renderer powers ordinary queues and independent sessions without losing history",()=>{
 const queue=read("saas/app/staff/queue.js");
 const view=read("saas/app/staff-view.js");
 const unit=read("saas/app/service-units.js");
 assert.equal((view.match(/renderStaffQueue\(/g)||[]).length,1,"one queue rendering entrypoint");
 assert.doesNotMatch(view,/renderStaffUnitQueue/);
 assert.doesNotMatch(unit,/unitStaffQueuePanel/);
 assert.doesNotMatch(view,/staff\/unit-queue/);
 assert.match(queue,/unitMode\?"unit-call":"call"/);
 assert.match(queue,/unitMode\?"unit-recall":"recall"/);
 const source=queue.slice(queue.indexOf("export function renderStaffQueue("))
   .replace("export function renderStaffQueue","function renderStaffQueue");
 const dependencies=["routeState","sharedUiState","staffHistoryState","staffState","serviceUnitsState",
   "box","btn","esc","formatTaipeiCreated","queueSessionName","selectedItemsHtml",
   "staffDeletePicker","staffStatusPicker","stat","tag","numberSettingsPanel","staffListPage","unitNameForSession","queueCallAvailability","canUndoStaffChange","staffQueueActiveSession","staffSessionCurrent","staffTicketCurrent","Date"];
 const factory=new Function(...dependencies,source+";return renderStaffQueue;");
 const c=(id,status,session,name)=>({id,status,service_session_id:session,number:id,name,
   day:"2026-11-11",party:1,created_at:"2026-11-11T02:00:00Z"});
 const working=c("w1","WAITING","session-a","等待客戶");
 const older=c("old","PASSED","session-previous","跨場次客戶");
 const currentlyCalled=c("current","CALLED","session-a","已叫號客戶");
 const finished=c("d1","COMPLETED","session-a","已完成客戶");
 const cancelled=c("c1","CANCELLED","session-previous","已取消客戶");
 const deleted={...c("x1","COMPLETED","session-a","已刪除客戶"),deleted_at:"2026-11-11T02:00:00Z"};
 const state={mode:false,unitStaffSession:"",unitConfig:{sessions:[
   {id:"session-a",name:"上午場",start:"09:00",end:"12:00",date:"2026-11-11",active:true}]}};
 const data={staff:{active_tickets:[{...working,service_session_id:null},older,{...currentlyCalled,service_session_id:null}],processed_tickets:[finished,cancelled],
   deleted_tickets:[deleted],queue_session:{code:"MORNING"}}};
 const closing=Date.parse("2026-11-11T12:00:00+08:00");
 let time=closing-1;
 const boundaryClock={now:()=>time++,parse:Date.parse};
 const selector=read("saas/app/staff/undo-status.js").match(/export function staffQueueActiveSession[^}]+}/)[0];
 const selectSession=new Function("serviceUnitsState",selector.replace("export ","")+"; return staffQueueActiveSession;")(state);
 const ui=factory({slug:"test-store"},{
   route:()=>"?view=staff&merchant=test-store",lastStaffChange:{slug:"test-store"}
 },{staffHistoryDays:30},data,{unitEnabled:()=>state.mode,
   get unitConfig(){return state.unitConfig},get unitStaffSession(){return state.unitStaffSession},set unitStaffSession(id){state.unitStaffSession=id}},
   (heading,inner)=>"<section><h2>"+heading+"</h2>"+inner+"</section>",
   (label,action,style="",attrs="")=>'<button data-act="'+action+'" '+attrs+'>'+label+'</button>',
   x=>String(x??""),x=>x||"無",x=>x||"早場",()=>"",
   (_,item)=>'<status data-ticket="'+item.id+'">'+item.status+'</status>',
   (_,item)=>'<delete data-ticket="'+item.id+'"></delete>',
   (label,value)=>label+"="+value,
   status=>"<tag>"+status+"</tag>",
   ()=>"NUMBER SETTINGS",
   (items,key,render)=>items.map(render).join(""),
   ()=>"一般場次",queueCallAvailability,()=>true,
   selectSession,(session,now=boundaryClock.now())=>staffSessionCurrent(session,now),
   (ticket,sessions,unitMode,now=boundaryClock.now())=>staffTicketCurrent(ticket,sessions,unitMode,now),boundaryClock);
 const plain=ui({isManager:true,t:{modules:{calling:true}},html:""});
 assert.match(plain,/取號場次管理/);
 assert.match(plain,/NUMBER SETTINGS/);
 assert.match(plain,/<button data-act="call" (?!disabled)/);
 assert.match(plain,/已處理號碼牌/);
 assert.match(plain,/已完成客戶/);
 assert.match(plain,/已取消客戶/);
 assert.match(plain,/已刪除客戶/);
 state.mode=true;
 data.staff.active_tickets=[working,older,currentlyCalled,c("in-service","SERVING","session-a","服務中顧客")];
 time=closing-1;
 const multi=ui({isManager:true,t:{modules:{calling:true}},html:""});
 assert.equal(state.unitStaffSession,"session-a","entry without a load pins the displayed queue");
 assert.match(multi,/按場次獨立叫號/);
 assert.match(multi,/<button data-act="unit-call" (?!disabled)/);
 assert.match(multi,/data-act="unit-recall"/);
 assert.match(multi,/本隊列看板/);
 assert.match(multi,/已處理號碼牌/);
 assert.match(multi,/已完成客戶/);
 assert.match(multi,/已取消客戶/);
 assert.match(multi,/跨場次客戶/);
 assert.match(multi,/已刪除客戶/);
 assert.match(multi,/data-act="undo-staff"/);
 assert.doesNotMatch(multi,/NUMBER SETTINGS/);
 assert.equal(time,closing,"one render reads the clock once, even at the session cutoff");
 assert.equal((multi.match(/等待客戶/g)||[]).length,1,"ticket is not simultaneously current and expired");
 const elapsed=ui({isManager:true,t:{modules:{calling:true}},html:""});
 assert.match(elapsed,/data-act="unit-call" disabled/);
 assert.match(elapsed,/已結束場次未結案紀錄/);
 assert.doesNotMatch(elapsed,/<status data-ticket="w1"/);
 state.unitConfig.sessions.push({id:"session-b",name:"下午場",start:"12:00",end:"15:00",date:"2026-11-11",active:true});
 data.staff.active_tickets.push(c("w2","WAITING","session-b","另一場次客戶"));
 const expiredWithAlternative=ui({isManager:true,t:{modules:{calling:true}},html:""});
 assert.match(expiredWithAlternative,/請選擇操作場次/);
 assert.match(expiredWithAlternative,/data-act="unit-call" disabled/);
 assert.doesNotMatch(expiredWithAlternative,/data-session="session-b"/);
 state.unitStaffSession="session-b";
 const reselected=ui({isManager:true,t:{modules:{calling:true}},html:""});
 assert.match(reselected,/data-act="unit-call" +data-session="session-b"/);
 assert.match(reselected,/board\.html\?merchant=test-store&session=session-b/);
 state.unitConfig.sessions=[];
 const closed=ui({isManager:true,t:{modules:{calling:true}},html:""});
 assert.match(closed,/沒有可操作的場次/);
 assert.match(closed,/已完成客戶/,"closing a session never hides its history");
 const actions=read("saas/app/actions/staff-queue-actions.js");
 const form=read("saas/app/form-events.js");
 assert.match(actions,/export function ticketStatusRpc\(id\)/);
 assert.match(actions,/ticketStatusRpc\(previous\.id\)/);
 assert.match(form,/ticketStatusRpc\(id\)/);
 assert.doesNotMatch(form,/unitRelated\?"so_unit_set_ticket_status"/);
});


test("booking variants reuse one contact field and idempotency payload implementation",()=>{
 const customer=read("saas/app/customer-booking.js");
 const unit=read("saas/app/service-units.js");
 const ordinaryAction=read("saas/app/actions/booking-submit.js");
 const unitAction=read("saas/app/actions/service-unit-actions.js");
 assert.match(customer,/export function bookingContactFields\(mode="standard"\)/);
 assert.match(customer,/bookingContactFields\(\)\+/);
 assert.match(unit,/bookingContactFields\("unit"\)\+/);
 assert.match(unit,/import \{bookingContactFields,/);
 assert.match(ordinaryAction,/const details=bookingRequestDetails\(time,party,items\);[\s\S]*?const requestId=await customerBookingRequestId\(details\);/);
 assert.match(ordinaryAction,/p_slug:details.merchant,p_date:details.date,p_time:details.time/);
 assert.match(unitAction,/const details=bookingRequestDetails\(s\.id,party,items\);[\s\S]*?const requestId=await customerBookingRequestId\(details\);/);
 assert.match(unitAction,/p_slug:details.merchant,p_session_id:details.time/);
 assert.match(ordinaryAction,/p_request_id:requestId/);
 assert.match(unitAction,/p_request_id:requestId/);
 const state={bookingContactName:"陳測試",bookingContactPhone:"0912345678"};
 const fields=customer.match(/export function bookingContactFields\(mode="standard"\)\{[\s\S]*?\n\}/)?.[0];
 assert.ok(fields);
 const makeFields=new Function("bookingState","field",fields.replace("export ","")+";return bookingContactFields;");
 const draw=makeFields(state,(label,id,value,type,attrs)=>label+" | "+id+" | "+type+" | "+attrs);
 const normal=draw(),session=draw("unit");
 assert.match(normal,/預約姓名（現場核對）/);
 assert.match(normal,/maxlength="80"/);
 assert.match(normal,/0912345678 或 \+886912345678/);
 assert.match(normal,/資料供本次預約店家聯繫使用/);
 assert.match(session,/預約姓名 \| customer-book-name/);
 assert.match(session,/maxlength="60"/);
 assert.doesNotMatch(session,/資料供本次預約店家聯繫使用/);
 const body=customer.match(/export function bookingRequestDetails\(time,party,items\)\{[\s\S]*?\n\}/)?.[0];
 assert.ok(body);
 const makeDetails=new Function("routeState","bookingState","normalizeBookingPhone",body.replace("export ","")+";return bookingRequestDetails;");
 const details=makeDetails({slug:"unit-test",day:"2026-11-11"},state,x=>x);
 assert.deepEqual(details("session-1",2,["service-a"]),{
  merchant:"unit-test",date:"2026-11-11",time:"session-1",party:2,
  name:"陳測試",phone:"0912345678",items:["service-a"]
 });
});


test("legacy settings tabs route to the one settings page, with no duplicate units renderer",()=>{
 const view=read("saas/app/staff-view.js");
 const settings=read("saas/app/staff/settings.js");
 const manifest=read("tests/helpers/application-sources.json");
 assert.match(view,/if\(\["units","menu","branches"\]\.includes\(staffState\.staffTab\)\)/);
 assert.match(view,/staffState\.staffTab="settings"/);
 assert.match(settings,/if\(section==="operations"\)\{/);
 assert.match(settings,/html\+=unitSettingsPanel\(isManager\)/);
 assert.match(settings,/if\(section==="catalog"\)\{\s*html=renderStaffMenu/);
 assert.match(settings,/if\(section==="profile"\)html=renderStaffBranches/);
 assert.doesNotMatch(view,/renderStaffUnits|renderStaffMenu|renderStaffBranches/);
 assert.doesNotMatch(manifest,/app\/staff\/units\.js/);
});

test("established sessions permit changing their window and schedule without dropping records",()=>{
 const ui=read("saas/app/service-units.js");
 const actions=read("saas/app/actions/service-unit-actions.js");
 const migration=read("supabase/migrations/20261111145500_allow_edit_session_fields_and_move_window.sql");
 assert.match(ui,/id="unit-admin-unit"/);
 assert.doesNotMatch(ui,/editing\?'disabled':'/);
 assert.match(ui,/field\("場次日期","unit-session-date"/);
 assert.match(actions,/date=val\("unit-session-date"\)/);
 assert.match(actions,/unit_id:unitId,date/);
 assert.match(migration,/update public\.so_service_sessions set unit_id=v_unit,session_date=v_day/);
 assert.match(migration,/update public\.so_reservations set service_unit_id=v_unit/);
 assert.match(migration,/update public\.so_tickets set service_unit_id=v_unit,business_date=v_day/);
 assert.doesNotMatch(migration,/既有場次不能更換服務窗口，請另建場次/);
});
