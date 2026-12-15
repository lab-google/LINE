import test from "node:test";
import assert from "node:assert/strict";
import fs from "./helpers/source-fs.mjs";
import path from "node:path";
import {bookingRetryStorageKey,createBookingRequestTracker,pickupOrderRetryStorageKey,createPickupOrderRequestTracker} from "../saas/app/booking-request-tracker.js";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const sql=read("supabase/migrations/20261104_customer_booking_idempotency_request.sql");
const ui=read("saas/index.html");

test("existing reservations stay intact while client request IDs become unique",()=>{
 assert.match(sql,/add column if not exists client_request_id uuid/i);
 assert.match(sql,/create unique index if not exists so_reservation_customer_request_once/i);
 assert.match(sql,/on public\.so_reservations \(tenant_id,user_id,client_request_id\)/);
 assert.match(sql,/where client_request_id is not null/);
 assert.doesNotMatch(sql,/drop table|truncate|delete from|alter column .* not null/i);
});

test("booking retry is server-authorized, serialized, and reuses the exact booking",()=>{
 assert.match(sql,/create or replace function public\.so_book_with_items_once\(/i);
 assert.match(sql,/v_user uuid := auth\.uid\(\)/);
 assert.match(sql,/for update;/i);
 assert.match(sql,/r\.client_request_id=p_request_id/);
 assert.match(sql,/v_existing\.booking_date is distinct from p_date/);
 assert.match(sql,/v_existing\.party_size is distinct from p_party/);
 assert.match(sql,/public\.so_book_with_items\(/);
 assert.match(sql,/return v_result \|\| jsonb_build_object\('replayed',false\)/);
 assert.match(sql,/revoke all on function public\.so_book_with_items_once[\s\S]*from public,anon;/i);
 assert.match(sql,/grant execute on function public\.so_book_with_items_once[\s\S]*to authenticated;/i);
});

test("LINE first customer UI retries the same request without repeating side effects",()=>{
 assert.match(ui,/createBookingRequestTracker\(\)/);
 assert.match(ui,/customerBookingRequestId\(/);
 assert.match(ui,/await customerBookingRequestId\(details\)/);
 assert.match(ui,/rpc\("so_book_with_contact_once"/);
 assert.match(ui,/p_request_id:requestId/);
 assert.match(ui,/if\(typeof result\?\.id!=="string"\|\|!bookingReceiptId\.test\(result\.id\)[^\n]*\)throw Error\([^\n]+\);[\s\S]*?clearCustomerBookingRequest\(requestId\)/);
 assert.match(ui,/if\(result\.replayed\)return/);
 const scripts=[...ui.matchAll(/<script\b[^>]*type=["']module["'][^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);
 const parsed=spawnSync(process.execPath,["--input-type=module","--check"],{input:scripts[0][1],encoding:"utf8"});
 assert.equal(parsed.status,0,parsed.stderr);
});


const sample={merchant:"qa-shop",date:"2026-12-08",time:"15:00",party:2,name:"測試姓名",phone:"0912345678",items:[]};
const identity="qa-verified-guest";
function memoryStorage(){
 const entries=new Map();
 return {entries,getItem:key=>entries.get(key)||null,setItem:(key,value)=>entries.set(key,value),removeItem:key=>entries.delete(key)};
}

test("a pending booking survives another draft and a tab reload, without storing name or phone",async()=>{
 const storage=memoryStorage();
 const a=createBookingRequestTracker(()=>storage);
 const changed={...sample,time:"16:00"};
 const id=await a.idFor(sample,identity);
 const other=await a.idFor(changed,identity);
 assert.notEqual(id,other);
 const b=createBookingRequestTracker(()=>storage);
 assert.equal(await b.idFor(sample,identity),id);
 assert.equal(await b.idFor(changed,identity),other);
 assert.notEqual(await b.idFor(sample,"another-guest"),id);
 const saved=storage.getItem(bookingRetryStorageKey);
 for(const sensitive of [sample.name,sample.phone,sample.merchant,identity])assert.ok(!saved.includes(sensitive),sensitive);
 b.clear(other);
 assert.equal(await b.idFor(sample,identity),id);
 assert.notEqual(await b.idFor(changed,identity),other);
});

test("matching previous release ID migrates without retaining its raw contact data",async()=>{
 const storage=memoryStorage(),legacyKey="line-saas-customer-booking-submission-v1";
 const id="00000000-0000-4000-8000-000000000011";
 storage.setItem(legacyKey,JSON.stringify({createdAt:100,fingerprint:JSON.stringify(sample),id}));
 const tracker=createBookingRequestTracker(()=>storage,{now:()=>200});
 await tracker.idFor({...sample,party:3},identity);
 assert.ok(storage.getItem(legacyKey), "another draft must not erase the pending legacy record");
 assert.equal(await tracker.idFor(sample,identity),id);
 assert.equal(storage.getItem(legacyKey),null);
 assert.ok(!storage.getItem(bookingRetryStorageKey).includes(sample.phone));
});

test("memory-only storage failure remains deduplicated in the current tab; old IDs expire",async()=>{
 let time=100;
 const tracker=createBookingRequestTracker(()=>{throw Error("fixture blocked");},{now:()=>time});
 const a=await tracker.idFor(sample,identity);
 await tracker.idFor({...sample,party:3},identity);
 assert.equal(await tracker.idFor(sample,identity),a);
 time+=86400000;
 assert.notEqual(await tracker.idFor(sample,identity),a);
 await assert.rejects(tracker.idFor(sample,""),/LINE 身分驗證/);
});

test("pending pickup order retries are distinct from bookings, other stores, identities and coupons",async()=>{
 const storage=memoryStorage();
 const intent={p_slug:"qa-order-shop",p_immediate:true,p_items:[{id:"qa-order-item",qty:2,options:[]}],
  p_note:"測試不要加辣",p_customer_phone:"0912345678",p_coupon_code:"SAVE20"};
 const order=createPickupOrderRequestTracker(()=>storage);
 const id=await order.idFor(intent,identity);
 const changedNote={...intent,p_note:"不同草稿"};
 const sku=await order.idFor(changedNote,identity);
 assert.notEqual(id,sku);
 assert.notEqual(id,await order.idFor({...intent,p_slug:"other-shop"},identity));
 assert.notEqual(id,await order.idFor({...intent,p_coupon_code:"SAVE99"},identity));
 assert.notEqual(id,await order.idFor(intent,"another-guest"));
 const booking=createBookingRequestTracker(()=>storage);
 assert.notEqual(await booking.idFor(intent,identity),id);
 const reopened=createPickupOrderRequestTracker(()=>storage);
 assert.equal(await reopened.idFor(intent,identity),id);
 assert.equal(await reopened.idFor(changedNote,identity),sku);
 const saved=storage.getItem(pickupOrderRetryStorageKey);
 for(const sensitive of [intent.p_slug,intent.p_note,intent.p_customer_phone,intent.p_coupon_code,identity])assert.ok(!saved.includes(sensitive),sensitive);
 assert.ok(storage.getItem(bookingRetryStorageKey),"clearing an order must never clear a booking");
 reopened.clear(id);
 assert.notEqual(await reopened.idFor(intent,identity),id);
 assert.equal(await reopened.idFor(changedNote,identity),sku);
 assert.ok(storage.getItem(bookingRetryStorageKey));
});


test("looking up a capacity-blocked pickup retry creates no ID and accepts only the exact pending intent",async()=>{
 const storage=memoryStorage();
 let time=Date.parse("2026-12-07T03:00:00Z");
 const tracker=createPickupOrderRequestTracker(()=>storage,{now:()=>time});
 const draft={p_slug:"qa-order-shop",p_date:"2026-12-07",p_time:"11:00",p_items:[{id:"qa-item",qty:2,options:[]}],p_note:"原草稿"};
 assert.equal(await tracker.existingIdFor(draft,identity),null);
 assert.equal(storage.getItem(pickupOrderRetryStorageKey),null,"checking capacity cannot mint an order request ID");
 const original=await tracker.idFor(draft,identity);
 const snapshot=storage.getItem(pickupOrderRetryStorageKey);
 assert.equal(await tracker.existingIdFor(draft,identity),original);
 for(const other of [{...draft,p_slug:"different-shop"},{...draft,p_time:"13:00"},
  {...draft,p_note:"不同備註"},{...draft,p_items:[{id:"qa-item",qty:1,options:[]}]}])
  assert.equal(await tracker.existingIdFor(other,identity),null);
 assert.equal(await tracker.existingIdFor(draft,"other-guest"),null);
 time+=86400000;
 assert.equal(await tracker.existingIdFor(draft,identity),null);
 assert.equal(storage.getItem(pickupOrderRetryStorageKey),snapshot,"lookup never changes stored receipt IDs");
});

test("pickup dispatch reserves only after the final capacity check, and only sent IDs can be recovered",async()=>{
 const storage=memoryStorage(),tracker=createPickupOrderRequestTracker(()=>storage);
 const claim=await tracker.prepareIdForDispatch(sample,identity);
 assert.equal(storage.getItem(pickupOrderRetryStorageKey),null);
 assert.equal(claim(false),null);
 assert.equal(await tracker.existingIdFor(sample,identity),null);
 const id=claim(true);
 assert.equal((await tracker.prepareIdForDispatch(sample,identity))(false),id);
 assert.equal((await tracker.prepareIdForDispatch({...sample,party:17},identity))(false),null);
});


test("reservation dispatch and receipt remain on the original shop, identity and exact draft",async()=>{
 const testCase=async (source,mode)=>{
 const booking={chosenSlot:"13:00",bookingParty:2,bookingChosenItems:[]};
 const customer={customer:{booking_confirmation_required:false}};
 const route={view:"customer",customerTab:"reserve",slug:"shop-a"},auth={session:{user:{id:"a"}}};
 const counts={rpc:0,clear:0,detail:0,reply:0},stub=()=>{};
 let result,err,busy=false;
 const handle=new Function("authState","bookingState","customerState","lineState","routeState","act","validBookingContact","currentBookingSlots","availableForParty","bookingRequestDetails","bookingConfirmationFingerprint","customerBookingRequestId","rpc","clearCustomerBookingRequest","selectCustomerDetail","sendBookingReply","customerNoticeSuffix",
 source.split("\n").filter(x=>!x.startsWith("import ")).join("\n").replaceAll("export ","")+"\nreturn handleBookingSubmit;")(
 auth,booking,customer,{lineLinkStatus:"linked"},route,async fn=>{if(busy)return;busy=true;try{result=await fn();}catch(e){err=e.message;}finally{busy=false;}},
 ()=>true,()=>[{time:"13:00"}],()=>true,()=>({merchant:"shop-a",date:"2026-12-17",time:"13:00",party:2,items:[]}),()=>JSON.stringify(booking),
 async()=>{if(mode==="before-dispatch")route.slug="shop-b";return "request-id";},
 async(_name,args)=>{if(args.p_slug!=="shop-a"||args.p_request_id!=="request-id")throw Error("wrong tenant or request id");counts.rpc++;if(mode==="after-dispatch"){route.slug="shop-b";booking.chosenSlot="14:00";}return {id:mode==="bad-receipt"?"not-a-uuid":"11111111-1111-4111-8111-111111111111",status:"CONFIRMED",replayed:mode==="replayed"};},
 id=>{if(id!=="request-id")throw Error("incorrect retry key cleanup");counts.clear++;},()=>{counts.detail++;return true;},async()=>{counts.reply++;return null;},()=>"");
 await (mode==="double-click"?Promise.all([handle(null,null,"book"),handle(null,null,"book")]):handle(null,null,"book"));
 return {counts,draft:booking.chosenSlot,result,err};
};
 const source=fs.readFileSync(path.join(root,"saas/app/actions/booking-submit.js"),"utf8");
 const before=await testCase(source,"before-dispatch");
 assert.deepEqual(before.counts,{rpc:0,clear:0,detail:0,reply:0});
 assert.equal(before.draft,"13:00");
 const late=await testCase(source,"after-dispatch");
 assert.deepEqual(late.counts,{rpc:1,clear:1,detail:0,reply:0});
 assert.equal(late.draft,"14:00");assert.match(late.result,/原店家/);
 const bad=await testCase(source,"bad-receipt");
 assert.deepEqual(bad.counts,{rpc:1,clear:0,detail:0,reply:0});
 assert.match(bad.err,/相同資料重試/);
 const replay=await testCase(source,"replayed");
 assert.deepEqual(replay.counts,{rpc:1,clear:1,detail:1,reply:0});
 const double=await testCase(source,"double-click");
 assert.deepEqual(double.counts,{rpc:1,clear:1,detail:1,reply:1});
});
