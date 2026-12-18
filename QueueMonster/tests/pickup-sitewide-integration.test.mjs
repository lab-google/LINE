import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {fileURLToPath} from "node:url";
import path from "node:path";

const root=path.resolve(fileURLToPath(new URL("../",import.meta.url)));
const source=(file)=>readFileSync(path.join(root,file),"utf8");

test("pickup uses the original merchant settings, menu, tenant and live customer service controller",()=>{
 const pickup=source("saas/app/pickup-mode.js"),staff=source("saas/app/staff/settings.js");
 assert.match(pickup,/so_pickup_place/);
 assert.match(pickup,/so_pickup_staff/);
 const pickupHistory=source("saas/app/staff/pickup-order-history.js");
 assert.match(pickupHistory,/rpc\("so_pickup_history",\{p_slug:routeState.slug,p_page:target,p_filter:requestedFilter\}/);
 assert.match(pickupHistory,/activeRequest!==request\|\|historyScope\(\)!==scope/);
 assert.match(pickup,/loadPickupOrderHistory\(\{initialRender:false\}\)/);
 assert.match(pickup,/so_pickup_save_capacity_settings/);
 assert.match(staff,/set-service-pickup/);
 assert.match(source("saas/app/actions/merchant-admin.js"),/so_set_all_merchant_services/);
 assert.match(source("saas/app/startup.js"),/createStoreLiveSync/);
 assert.match(source("saas/app/main.js"),/initializePickupMode/);
});

test("customer, directory, headquarters, dashboard and branches expose pickup",()=>{
 const checks=[
  ["saas/app/customer-booking.js",["tab=\"order\"","renderCustomerPickup"]],
  ["saas/assets/directory/main.js",["services.pickup","orderHref","點餐"]],
  ["saas/directory.html",["value=\"點餐\""]],
  ["saas/app/staff/dashboard.js",["待接單","待取餐","orders"]],
  ["saas/app/staff/analytics.js",["訂餐分析","有效訂單金額","daily"]],
  ["saas/app/staff/branches.js",["today_orders","today_order_amount"]],
  ["saas/app/platform-view.js",["today_pending_orders","pickup_enabled","today_order_amount"]],
  ["saas/app/cross-store.js",["customerActivity?.orders","訂餐紀錄（"]],
  ["saas/app/shared-ui.js",["nav(\"訂餐\""]],
 ];
 for(const [file,values] of checks)
   for(const token of values)assert.ok(source(file).includes(token),file+" missing "+token);
});

test("pickup analytics and public search are backed by additive tenant-isolated SQL",()=>{
 const sql=source("supabase/migrations/20261111170500_pickup_sitewide_integration.sql");
 for(const token of [
  "so_staff_analytics","so_platform_overview","so_my_business_groups",
  "so_customer_cross_store_overview","so_public_store_search","so_public_directory",
  "so_pickup_history","private.so_role(v_tenant.id)","pickup_enabled",
  "today_orders","order_amount", "status not in ('REJECTED','CANCELLED')"
 ])assert.ok(sql.includes(token),"missing "+token);
 const catalog=source("supabase/migrations/20261111161500_pickup_orders_scheduled_slots.sql");
 assert.match(catalog,/public\.so_menu_items/);
 assert.match(catalog,/public\.so_tenants/);
 const toggle=source("supabase/migrations/20261111171500_pickup_atomic_services_and_popular.sql");
 assert.match(toggle,/so_set_all_merchant_services/);
 assert.match(toggle,/so_public_popular_stores/);
});

test("disabling orders preserves history and every correction retains expected status",()=>{
 const ui=source("saas/app/pickup-mode.js");
 assert.match(ui,/尚未開放線上點餐/);
 assert.match(ui,/既有訂單仍可查看/);
 assert.match(ui,/pickup-history-page/);
 assert.match(ui,/pickup-history-filter/);
 assert.match(ui,/updateStaffPickupOrder\(pickupState,loadPickupData,/);
 assert.match(source("saas/app/staff/pickup-order-status.js"),/p_expected:expected/);
 const sql=source("supabase/migrations/20261111161500_pickup_orders_scheduled_slots.sql");
 assert.match(sql,/unique\(tenant_id,user_id,request_id\)/);
 assert.match(sql,/insert into public\.so_audit/);
});

test("LINE pickup notifications reuse outbox, verified order status and push deduplication",()=>{
 const sql=source("supabase/migrations/20261111172000_pickup_line_outbox.sql");
 const edge=source("supabase/functions/line-bridge/index.ts");
 for(const token of ["so_pickup_notice_events","so_pickup_orders","so_line_notice_outbox","so_line_push_log","so_pickup_enqueue_notice"])
   assert.ok(sql.includes(token),"missing notification SQL "+token);
 for(const token of ["job.event_kind === \"PICKUP_EVENT\"","PICKUP_EVENT_SUPERSEDED","PICKUP_EVENT_OLDER_THAN_LATEST","pushNotice(db, tenant, order.user_id","liffPickupLink"])
   assert.ok(edge.includes(token),"missing secure LINE notification handler "+token);
});

test("pickup calendar queries all scheduled orders by date with tenant ACL and server pagination",()=>{
 const sql=source("supabase/migrations/20261111173500_pickup_calendar.sql");
 const query=source("saas/app/booking-calendar.js");
 const view=source("saas/app/staff/calendar.js");
 const handler=source("saas/app/actions/staff-calendar.js");
 for(const token of ["so_pickup_calendar","private.so_role(t.id)","p_start date","p_end date","limit 100 offset","p_page"])
  assert.ok(sql.includes(token),"pickup calendar SQL missing "+token);
 for(const token of ["rpc(\"so_pickup_calendar\"","pickupCalendarPage","pickupCalendarPeriod"])
  assert.ok(query.includes(token),"calendar loader missing "+token);
 assert.match(view,/pickupCalendarResult/);
 assert.match(view,/pickup-calendar-prev/);
 assert.match(view,/pickup-calendar-next/);
 assert.match(handler,/pickup-calendar-prev/);
 assert.match(handler,/pickup-calendar-next/);
 assert.doesNotMatch(view,/pickupState\.staff/);
});

test("cross-store pickup history filters authorized LINE identity before order limits",()=>{
 const sql=source("supabase/migrations/20261111174000_pickup_cross_store_history_bound.sql");
 assert.match(sql,/linked0\.line_sub=v_line_sub/);
 assert.match(sql,/linked0\.user_id=o0\.user_id/);
 assert.match(sql,/linked0\.tenant_id=o0\.tenant_id/);
 assert.match(sql,/limit 150/);
});

test("operating statistics CSV includes pickup volume and order amount",()=>{
 const analytics=source("saas/app/actions/staff-calendar.js");
 assert.ok(analytics.includes("有效訂餐筆數"));
 assert.ok(analytics.includes("有效訂餐金額（NTD）"));
 assert.ok(analytics.includes("d.order_amount"));
});

test("pickup menu availability is independent from booking menu and server-checks sold-out items",()=>{
 const sql=source("supabase/migrations/20261111180500_pickup_menu_crm_capacity_contact.sql");
 const ui=source("saas/app/staff/menu.js");
 const actions=source("saas/app/actions/merchant-settings.js");
 for(const token of ["pickup_enabled","pickup_sold_out","so_pickup_menu_control","p_item_id",
  "m.pickup_enabled and not m.pickup_sold_out","pickup_sold_out=false","so_menu_items"])
  assert.ok(sql.includes(token),"pickup availability missing "+token);
 assert.ok(ui.includes("pickup-menu-enabled"));
 assert.ok(ui.includes("pickup-menu-sold-out"));
 assert.ok(actions.includes('rpc("so_pickup_menu_control"'));
});

test("pickup customer uses validated contact, summary confirmation and private order snapshots",()=>{
 const sql=source("supabase/migrations/20261111180500_pickup_menu_crm_capacity_contact.sql");
 const ui=source("saas/app/pickup-mode.js");
 for(const token of ["so_pickup_place_contact","p_customer_name","p_customer_phone","customer_phone","customer_name",
   "p_request_id","auth.uid()"])
  assert.ok(sql.includes(token),"pickup contact SQL missing "+token);
 for(const token of ["pickup-phone-type","pickup-customer-phone","pickup-customer-area","pickup-customer-local",
   "pickup-review-back","pickup-review","pickup-submit","so_pickup_place_phone"])
  assert.ok(ui.includes(token),"pickup customer UI missing "+token);
 assert.doesNotMatch(ui,/pickup-customer-name|p_customer_name:pickupState/);
 assert.match(source("supabase/migrations/20261112123500_pickup_phone_only.sql"),/so_pickup_place_phone/);
});

test("quantity-based capacity is consistently checked by slot availability, placing and restoring",()=>{
 const sql=source("supabase/migrations/20261111180500_pickup_menu_crm_capacity_contact.sql");
 for(const token of ["capacity_basis","'ORDERS','ITEMS'","v_used+v_count>s.slot_capacity",
   "o.items","so_pickup_save_capacity_settings"])
  assert.ok(sql.includes(token),"capacity check missing "+token);
 const ui=source("saas/app/pickup-mode.js");
 assert.match(ui,/pickup-capacity-basis/);
 assert.match(ui,/so_pickup_save_capacity_settings/);
});

test("pickup staff permissions block unauthorized access at all three read and write RPCs",()=>{
 const sql=source("supabase/migrations/20261111181500_pickup_staff_permissions.sql");
 for(const token of ["so_pickup_permissions","row level security","private.so_role","so_pickup_staff",
  "so_pickup_update","so_pickup_history","so_pickup_calendar","so_pickup_set_staff_permissions","'42501'"])
  assert.ok(sql.includes(token),"pickup staff ACL missing "+token);
 assert.match(source("saas/app/pickup-mode.js"),/pickup-staff-permissions-save/);
});

test("pickup analytics combines shared merchant KPIs with item popularity and actual ready audit timestamps",()=>{
 const sql=source("supabase/migrations/20261111183000_pickup_analytics_detail.sql");
 for(const token of ["so_pickup_analytics","popular_items","pickup_hours","so_audit","first_ready",
    "private.so_role","on_time"])
  assert.ok(sql.includes(token),"pickup advanced analytics missing "+token);
 const ui=source("saas/app/staff/analytics.js");
 assert.ok(ui.includes("熱門餐點排行"));
 assert.ok(ui.includes("取餐尖峰時段"));
 assert.ok(ui.includes("準時待取率"));
});

test("customer full pickup history is user-scoped, paginated and survives service disablement",()=>{
 const sql=source("supabase/migrations/20261111183500_pickup_customer_full_history.sql");
 for(const token of ["so_pickup_my_orders","o.user_id=v_uid","l.user_id=v_uid",
   "o.tenant_id=v_tenant","limit 25 offset","private"])
  if(token!=="private")assert.ok(sql.includes(token),"pickup customer history missing "+token);
 const ui=source("saas/app/pickup-mode.js");
 assert.match(ui,/pickup-customer-history-page/);
 assert.match(ui,/so_pickup_my_orders/);
});

test("public pickup board is readonly, shares realtime fallback and never contains customer personal data",()=>{
 const sql=source("supabase/migrations/20261111182500_pickup_public_board.sql");
 const html=source("saas/pickup-board.html");
 const js=source("saas/assets/pickup-board/main.js");
 for(const token of ["so_pickup_public_board","realtime.send","queue-board:","so_pickup_live_invalidate"])
  assert.ok(sql.includes(token),"pickup board missing "+token);
 for(const forbidden of ["customer_name","customer_phone","user_id","line_sub","items',o.items"])
  assert.ok(!sql.includes(forbidden),"pickup public board exposes "+forbidden);
 assert.match(html,/version-watch\.js/);
 assert.match(js,/createStoreLiveSync/);
 assert.match(js,/fallbackMs:5000/);
 assert.match(sql,/找不到門市' using errcode='22023'/);
 assert.match(js,/error\.code==="22023"&&String\(error\.message\|\|""\)\.trim\(\)==="找不到門市"/);
 assert.match(js,/function stopUnavailableBoard\(\)\{[\s\S]*?sync\?\.stop\(\)[\s\S]*?renderList\(\$\("ready"\),\[\]/);
 assert.match(js,/request!==refreshRequest\|\|boardState==="closed"/);
 assert.match(source("../.github/scripts/build-line-saas.mjs"),/pickup-board\.html/);
});

test("HQ pickup filter and self-hosted QR code sharing work with existing merchant settings",()=>{
 assert.match(source("saas/app/platform-view.js"),/platform-pickup-filter/);
 assert.match(source("saas/app/form-events.js"),/platform-pickup-filter/);
 assert.match(source("saas/app/staff/settings.js"),/pickup-board\.html/);
 assert.match(source("saas/app/staff/settings.js"),/show-service-qr/);
 assert.match(source("saas/app/actions/account-platform.js"),/show-service-qr/);
 assert.match(source("../.github/scripts/build-line-saas.mjs"),/vendor\/qrcode\.min\.js/);
 assert.match(source("saas/vendor/QR-CODE-LICENSE"),/MIT License/);
});

test("public store search and pickup links do not wait on optional LINE config",()=>{
 const directory=source("saas/assets/directory/main.js");
 const section=directory.slice(directory.indexOf("async function load(){"));
 assert.ok(section.includes('sb.rpc("so_public_directory"'),"directory RPC remains");
 assert.ok(section.includes('sb.rpc("so_public_popular_stores"'),"pickup-aware popular ranking remains");
 assert.ok(section.includes("void confPromise.then("),"LINE config is optional for public discovery");
 assert.doesNotMatch(section,/\}else\{\s*const conf=await confPromise;/,
   "public store loading must not await optional LINE config");
 assert.ok(section.includes("if(all.length||popular.length||searchResults.length)render();"),
   "late LINE config refreshes existing customer service links");
});


test("pickup item availability controls reach the merchant handler and editing stays discoverable",()=>{
 const dispatch=source("saas/app/click-actions.js");
 const pickup=source("saas/app/pickup-mode.js");
 const merchant=source("saas/app/actions/merchant-settings.js");
 const menu=source("saas/app/staff/menu.js");
 assert.match(dispatch,/handlePickupAction,handleAccountPlatform,handleMerchantSettings/);
 const start=pickup.indexOf("export async function handlePickupAction");
 const end=pickup.indexOf("export function initializePickupMode",start);
 assert.ok(start>=0&&end>start,"pickup action handler exists");
 assert.match(pickup.slice(start,end),/return false;\s*\}/,
  "unhandled pickup-* actions must pass to later handlers");
 assert.match(merchant,/if\(a==="pickup-menu-enabled"\|\|a==="pickup-menu-sold-out"\)/);
 assert.match(merchant,/rpc\("so_pickup_menu_control"/);
 assert.match(menu,/id="menu-edit-panel"/);
 assert.match(merchant,/scrollIntoView\(\{behavior:"smooth",block:"start"\}\)/);
});


test("pickup upgrades: variant editor, server repricing, daily stock and history reorder",async()=>{
 const {parsePickupOptions,pickupOptionsText,pickupAdd,pickupCartAmount,pickupCartCount,pickupRemove}=
  await import("../saas/app/pickup-upgrades.js");
 const variants=parsePickupOptions("甜度*：正常=0、半糖=0\n加料+：珍珠=10、布丁=15");
 assert.equal(variants[0].name,"甜度");
 assert.equal(variants[0].required,true);
 assert.equal(variants[1].multiple,true);
 assert.equal(variants[1].choices[1].price,15);
 assert.deepEqual(parsePickupOptions(pickupOptionsText(variants)),variants);
 assert.throws(()=>parsePickupOptions("亂寫的設定"),/規格格式/);
 const item={id:"p1",name:"珍珠奶茶",price:50,pickup_options:variants};
 const cart={};
 pickupAdd(cart,"p1",[{group:0,choice:0}],1);
 pickupAdd(cart,"p1",[{group:0,choice:0},{group:1,choice:0}],1);
 assert.equal(pickupCartCount(cart),2);
 assert.equal(pickupCartAmount(cart,[item]),110);
 pickupRemove(cart,"p1");
 assert.equal(pickupCartCount(cart),1);
 const ui=source("saas/app/pickup-mode.js");
 const menu=source("saas/app/staff/menu.js");
 const schema=source("supabase/migrations/20261117172000_qm_pickup_ordering_upgrade_options_stock_groups_customers.sql");
 const priceSql=source("supabase/migrations/20261117173500_qm_pickup_server_priced_options_availability.sql");
 for(const token of ["pickup-option-add","pickup-repeat","pickup-extras-save","daily_remaining"])assert.ok(ui.includes(token),token);
 assert.match(menu,/pickup-extras-text/);
 assert.match(schema,/qm_pickup_daily_stock_guard/);
 assert.match(schema,/pg_advisory_xact_lock/);
 assert.match(priceSql,/v_row.pickup_options/);
 assert.match(priceSql,/v_row.price\+v_extra/);
});

test("pickup upgrades: collaborative checkout has tenant ACL and finalized group locking",()=>{
 const schema=source("supabase/migrations/20261117172000_qm_pickup_ordering_upgrade_options_stock_groups_customers.sql");
 const fix=source("supabase/migrations/20261117181000_qm_pickup_group_concurrent_edit_lock.sql");
 for(const token of ["so_pickup_group_create","so_pickup_group_view","so_pickup_group_save",
   "so_pickup_group_submit","qm_pickup_group_authorize","owner_user_id<>auth.uid()",
   "ENABLE ROW LEVEL SECURITY","REVOKE ALL ON public.qm_pickup_groups"])
   assert.ok(schema.includes(token),"group order guard missing "+token);
 assert.match(fix,/FOR UPDATE/);
 assert.match(fix,/g.submitted_order_id IS NOT NULL/);
 const ui=source("saas/app/pickup-mode.js");
 for(const token of ["pickup-group-copy","pickup-group-save","pickup-group-submit"])
   assert.ok(ui.includes(token));
});

test("pickup upgrades: sound, kitchen, loyal customers and merchant-ready notifications",()=>{
 const pickup=source("saas/app/pickup-mode.js");
 const staff=source("saas/app/staff-view.js");
 const css=source("saas/booking-theme.css");
 const notifications=source("supabase/functions/line-bridge/index.ts");
 for(const token of ["pickup-sound-toggle","pickup-kitchen-toggle","pickup-kitchen-fullscreen",
   "renderPickupLoyalCustomers","so_pickup_repeat_customers","pickup-refresh"])
   assert.ok(pickup.includes(token),"pickup operation missing "+token);
 assert.match(staff,/renderPickupLoyalCustomers/);
 assert.match(css,/\.qm-kitchen-grid/);
 assert.match(notifications,/READY:"餐點可取餐"/);
 assert.match(notifications,/MERCHANT_OA_NOT_CONNECTED/);
 assert.match(notifications,/qm_line_notice_outbox|PICKUP_EVENT/);
});


test("pickup customer coupons are merchant-scoped, protected, and priced by the server",()=>{
 const schema=source("supabase/migrations/20261117184500_qm_pickup_customer_coupon_redemption.sql");
 const guard=source("supabase/migrations/20261117190000_qm_pickup_coupon_idempotent_checkout.sql");
 const frontend=source("saas/app/pickup-coupons.js");
 const pickup=source("saas/app/pickup-mode.js");
 for(const token of ["CREATE TABLE IF NOT EXISTS public.qm_pickup_coupons",
   "CREATE TABLE IF NOT EXISTS public.qm_pickup_coupon_uses",
   "ENABLE ROW LEVEL SECURITY","REVOKE ALL ON public.qm_pickup_coupons",
   "so_pickup_coupon_preview","so_pickup_coupon_save","so_pickup_coupon_admin",
   "so_pickup_place_with_coupon","FOR UPDATE","v_order.total-c_discount"])
   if(token!=="v_order.total-c_discount")assert.ok(schema.includes(token),"coupon server missing "+token);
 assert.match(schema,/total=v_order.total-v_discount/);
 assert.match(guard,/request_id=p_request_id/);
 assert.match(guard,/existing',true/);
 for(const token of ["pickup-coupon-preview","pickup-coupon-save","renderCouponAdmin","renderCouponCustomer"])
   assert.ok(frontend.includes(token),"coupon UI missing "+token);
 assert.match(pickup,/so_pickup_place_with_coupon/);
 assert.match(frontend,/estimated_payable/);
});

test("pickup regression: LINE group invitation, shared live socket and multi-variant stock",async()=>{
 const {pickupGroupFromUrl,pickupGroupShareUrl,pickupGroupLeaveUrl,pickupRestoreOrder,
   pickupCartCount,pickupCartAmount,pickupCatalogDate}=await import("../saas/app/pickup-upgrades.js");
 const group="1b6331cb-992a-4a0d-aee0-290834ab1b11";
 const liff="https://lab-google.github.io/LINE/booking/?view=customer&liff.state="+
   encodeURIComponent("/booking/?merchant=qa-shop&tab=order&group="+group);
 assert.equal(pickupGroupFromUrl(liff),group,"LIFF callback retains group code");
 assert.equal(pickupGroupFromUrl(pickupGroupLeaveUrl(liff).href),"","leave clears nested LIFF invitation");
 const shared=pickupGroupShareUrl(liff,group);
 assert.equal(shared.searchParams.get("tab"),"order");
 assert.equal(shared.searchParams.get("group"),group);
 assert.equal(pickupGroupFromUrl(liff+"&group=bad"),"","invalid explicit code is not accepted");
 const item={id:"d1",price:65,pickup_options:[{name:"甜度",required:true,multiple:false,choices:[
   {name:"正常",price:0},{name:"半糖",price:10}]}],daily_remaining:1};
 const normal={id:"d1",qty:1,options:[{group:0,choice:0,group_name:"甜度",choice_name:"正常"}]};
 const half={id:"d1",qty:1,options:[{group:0,choice:1,group_name:"甜度",choice_name:"半糖"}]};
 const restored=pickupRestoreOrder([normal,half],[item]);
 assert.equal(pickupCartCount(restored.cart),1,"two variants cannot exceed aggregate item stock");
 assert.equal(restored.skipped,1);
 const stale={...half,options:[{group:0,choice:1,group_name:"甜度",choice_name:"改過的名稱"}]};
 assert.equal(pickupCartCount(pickupRestoreOrder([stale],[{...item,daily_remaining:20}]).cart),0,
   "old names cannot silently map to a different current variant");
 const valid=pickupRestoreOrder([half],[{...item,daily_remaining:20}]);
 assert.equal(pickupCartAmount(valid.cart,[item]),75,"reorder uses current catalogue price");
 const pickup=source("saas/app/pickup-mode.js");
 assert.doesNotMatch(pickup,/\.channel\("queue-board:/,
   "pickup must not create a second Realtime socket");
 assert.match(source("saas/app/startup.js"),/createStoreLiveSync/,
   "existing store live-sync remains the only socket");
 const groupDraft=source("saas/app/pickup-group-draft.js");
 assert.match(groupDraft,/pickupGroupFromUrl\(location\.href\)/);
 assert.match(pickup,/await loadPickupGroupDraft\(pickupState\)/);
 assert.match(groupDraft,/data\.participants\.filter\(row=>row\?\.mine===true\)/);
 assert.match(groupDraft,/request===sequence&&scope===key&&keyFor\(groupIdFromPage\(\)\)===key/);
 assert.equal(pickupCatalogDate("immediate","2026-11-19","2026-11-17"),"2026-11-17",
   "immediate orders should show today's remaining inventory");
 assert.equal(pickupCatalogDate("scheduled","2026-11-19","2026-11-17"),"2026-11-19");
 const catalog=source("saas/app/pickup-catalog.js");
 assert.match(catalog,/day=pickupCatalogDate\(method,state.day,taipei\(\)\)/);
 assert.match(catalog,/read\("so_pickup_public",\{p_slug:scope.slug,p_date:day\}\)/);
 assert.match(catalog,/pending===request&&catalogScope\(state\)\?\.key===scope.key/);
 assert.doesNotMatch(pickup,/rpc\("so_pickup_public"/,"all loader consumers share the scoped receipt");

});

function analyticsHarness(){
 const env={
  routeState:{view:"staff",slug:"qa-store-a"},
  authState:{session:{user:{id:"qa-merchant"}}},
  staffState:{staffTab:"analytics",staff:{role:"OWNER"},analyticsDays:7},
  authReady:()=>true,render:()=>{}
 };
 const calls=[];
 env.rpc=(name,params)=>new Promise(resolve=>calls.push({name,params,resolve}));
 const mod=source("saas/app/staff/analytics.js").replace(/^import .*;$/gm,"").replace(/\bexport /g,"");
 const f=runInNewContext(mod+"\n;({loadStaffAnalytics,readyStaffAnalytics});",env);
 return {env,calls,...f};
}

test("analytics snapshots cannot leak across merchant or account changes and require correct range receipts",async()=>{
 const {env,calls,loadStaffAnalytics,readyStaffAnalytics}=analyticsHarness();
 const pickup={popular_items:[],pickup_hours:[],ready_recorded:0,on_time:0};
 const summary=(days,n)=>({days,reservations:{total:0,cancelled:0,no_show:0},queue:{total:0,completed:0,avg_wait_minutes:null},orders:{total:0,valid:0,rejected:0,pending:0,accepted:0,preparing:0,ready:0,picked_up:0,amount:0},daily:[{date:"2026-12-07",reservations:n,tickets:0,orders:0,order_amount:0}]});
 const old=loadStaffAnalytics();
 assert.equal(readyStaffAnalytics(),null,"in-flight report is never exportable");
 env.routeState.slug="qa-store-b";
 const next=loadStaffAnalytics();
 assert.equal(calls[2].params.p_slug,"qa-store-b");
 assert.equal(calls[3].params.p_days,7);
 calls[2].resolve(summary(7,12));calls[3].resolve(pickup);await next;
 assert.equal(readyStaffAnalytics().slug,"qa-store-b");
 calls[0].resolve(summary(7,99));calls[1].resolve(pickup);await old;
 assert.equal(readyStaffAnalytics().data.daily[0].reservations,12);
 env.authState.session={user:{id:"qa-other-merchant"}};
 assert.equal(readyStaffAnalytics(),null,"changing the verified account invalidates an otherwise matching report");
 const mismatched=loadStaffAnalytics();
 calls[4].resolve(summary(30,99));calls[5].resolve(pickup);await mismatched;
 assert.equal(env.staffState.staffAnalytics.status,"error");
 assert.equal(readyStaffAnalytics(),null);
 env.staffState.staff.role="STAFF";
 await loadStaffAnalytics();
 assert.equal(calls.length,6,"ordinary staff must not initiate report requests");
});

test("merchant service toggles cannot persist an unknown pickup status as disabled",()=>{
 const pickup=source("saas/app/pickup-mode.js"),settings=source("saas/app/staff/settings.js"),actions=source("saas/app/actions/merchant-admin.js");
 assert.match(pickup,/staffPickupActor===actor&&pickupState\.staffSlug===routeState\.slug\s*\?pickupState\.staff:null/);
 assert.match(pickup,/const value=currentStaffPickupSnapshot\(\)\?\.settings\?\.enabled;\s*return typeof value==="boolean"\?value:null/);
 assert.match(pickup,/const snapshot=await rpc\("so_pickup_staff",[\s\S]*?if\(!isCurrent\(\)\)return;\s*pickupState\.staff=snapshot;staffPickupActor=actor/);
 assert.match(settings,/pickupEnabled===null\?[\s\S]*?reload-service-modes[\s\S]*?set-service-pickup/);
 assert.match(actions,/if\(a==="save-service-modes"\)\{await act\(async\(\)=>\{\s*if\(currentStaffPickupEnabled\(\)===null\)throw Error\([^\n]+\);[\s\S]*?rpc\("so_set_all_merchant_services"/);
});

test("a rejected concurrent pickup status reloads only data and never repeats the update",()=>{
 const actions=source("saas/app/staff/pickup-order-status.js");
 const ui=source("saas/app/pickup-mode.js");
 assert.equal([...actions.matchAll(/rpc\("so_pickup_update"/g)].length,1);
 assert.match(actions,/error\?\.message\?\.trim\(\)!==pickupOrderConflict\|\|!currentStaffOrderScope\(\)/);
 assert.match(actions,/state\.staff=null;\s*await refresh\(\);/);
 assert.match(actions,/清單已更新，請依最新狀態操作/);
 assert.match(ui,/目前無法讀取取餐訂單[\s\S]*?btn\("重新讀取取餐訂單","pickup-refresh"/);
});

test("C08 repeat ordering skips malformed historical options without losing current available items",async()=>{
 const {pickupRestoreOrder,pickupCartCount,pickupSpecsLabel}=await import("../saas/app/pickup-upgrades.js");
 const items=[{id:"tea",pickup_options:[{name:"甜度",choices:[{name:"無糖"}]}]},
  {id:"bun",daily_remaining:4}];
 const valid={id:"bun",qty:2,options:[]};
 for(const options of [{},[null],[{group:null,choice:0}],[{group:"",choice:0}]]){
  const old={id:"tea",qty:1,options};
  const restored=pickupRestoreOrder([old,valid],items);
  assert.equal(restored.skipped,1);
  assert.equal(pickupCartCount(restored.cart),2);
  assert.equal(pickupSpecsLabel(old),"");
 }
 assert.equal(pickupSpecsLabel({options:[null,{choice_name:"無糖"}]}),"（無糖）");
 assert.equal(pickupCartCount(pickupRestoreOrder([{id:"tea",qty:1,options:[{group:"0",choice:0}]}],items).cart),1);
});


test("merchant pickup history recovers the last valid page when filtered records shrink",async()=>{
 await (async (assert,source)=>{
 const scenarios=[
   {totals:[20,20],expected:[3,1],page:1,length:20,status:"ready"},
   {totals:[0,0],expected:[3,1],page:1,length:0,status:"ready"},
   {totals:[80],expected:[3],page:3,length:25,status:"ready"},
   {totals:[40,20],expected:[3,2],page:1,length:undefined,status:"error"},
   {totals:[20],expected:[3],page:1,length:undefined,status:"idle",switchStore:true}
 ];
 for(const {totals,expected,page,length,status,switchStore} of scenarios){
  const pages=[],route={slug:"fixture-shop",view:"staff"},
   staff={staffTab:"orders",staff:{tenant:{slug:route.slug},role:"owner"}},
   auth={session:{user:{id:"fixture-operator"}}};
  const rpc=async (name,args)=>{
   assert.equal(name,"so_pickup_history");
   assert.equal(args.p_slug,"fixture-shop");
   assert.equal(args.p_filter,"closed");
   const total=totals[pages.length];
   pages.push(args.p_page);
   if(switchStore)route.slug="another-fixture";
   return {orders:Array.from({length:Math.min(25,Math.max(0,total-25*(args.p_page-1)))},(_,index)=>({id:"fixture-order-"+index})),total,page:args.p_page,page_size:25};
  };
  const {loadPickupOrderHistory,pickupOrderHistory}=new Function(
   "authState","routeState","staffState","rpc","render",source.split("\n")
    .filter(line=>!line.startsWith("import ")).join("\n").replaceAll("export ","")+
    "\nreturn {loadPickupOrderHistory,pickupOrderHistory};")(auth,route,staff,rpc,()=>{});
  await loadPickupOrderHistory({page:3});
  const result=pickupOrderHistory();
  assert.deepEqual(pages,expected);
  assert.equal(result.page,page);
  assert.equal(result.data?.orders?.length,length);
  assert.equal(result.status,status);
 }
})(assert,source("saas/app/staff/pickup-order-history.js"));
});


test("merchant coupon list distinguishes read failure and discards replies after changing stores",async()=>{
 await (async (assert,source)=>{
 const route={view:"staff",slug:"fixture-a"};
 const staff={staffTab:"customers", staff:{tenant:{slug:"fixture-a"},role:"OWNER"}};
 const auth={session:{user:{id:"fixture-owner"}}};
 const pending=[];
 const f=()=>{};
 const {loadCouponAdmin,renderCouponAdmin,handleCouponAction}=new Function(
  "routeState","staffState","authState","rpc","act","box","btn","esc","field","render","console",
  source.split("\n").filter(line=>!line.startsWith("import ")).join("\n").replaceAll("export ","")+
  "\nreturn {loadCouponAdmin,renderCouponAdmin,handleCouponAction};"
 )(route,staff,auth,(name,args)=>new Promise((resolve,reject)=>pending.push({name,args,resolve,reject})),f,
  (_title,html)=>html,(label,action)=>label+" "+action,String,()=>"",f,{warn:f});
 const a=loadCouponAdmin();
 assert.match(renderCouponAdmin(),/正在讀取/);
 pending.shift().reject(Error("fixture outage"));await a;
 assert.match(renderCouponAdmin(),/暫時無法讀取優惠碼/);
 assert.doesNotMatch(renderCouponAdmin(),/目前還沒有建立優惠碼/);
 const retry=handleCouponAction("pickup-coupon-admin-retry",{});
 assert.match(renderCouponAdmin(),/正在讀取/);
 pending.shift().resolve([]);await retry;
 assert.match(renderCouponAdmin(),/目前還沒有建立優惠碼/);
 const before=loadCouponAdmin();
 const first=pending.shift();
 route.slug=staff.staff.tenant.slug="fixture-b";
 assert.doesNotMatch(renderCouponAdmin(),/A-CODE/);
 const after=loadCouponAdmin();
 const second=pending.shift();
 assert.equal(first.args.p_slug,"fixture-a");assert.equal(second.args.p_slug,"fixture-b");
 second.resolve([{code:"B-CODE"}]);await after;
 first.resolve([{code:"A-CODE"}]);await before;
 assert.match(renderCouponAdmin(),/B-CODE/);
 assert.doesNotMatch(renderCouponAdmin(),/A-CODE/);
 auth.session.user.id="other-fixture";
 assert.doesNotMatch(renderCouponAdmin(),/B-CODE/);
})(assert,source("saas/app/pickup-coupons.js"));
});


test("merchant pickup status acknowledges only a matching changed receipt and never replays an uncertain update",async()=>{
 const check=async (source,receipt,readFails=false)=>{
 const auth={session:{user:{id:"qa-actor"}}},route={slug:"qa-shop",view:"staff"},staff={staffTab:"orders",staff:{role:"OWNER"}};
 const state={staff:{can_update:true},staffSlug:"qa-shop"};
 let writes=0,reads=0,message="",failed=false;
 const update=new Function("authState","routeState","staffState","act","rpc","pickupStatusLabel","confirm",
  source.split("\n").filter(l=>!l.startsWith("import ")).join("\n").replaceAll("export ","")+
  "\nreturn updateStaffPickupOrder;")(auth,route,staff,async fn=>{message=await fn();},async()=>{writes++;return receipt;},String,()=>true);
 try{await update(state,async()=>{reads++;if(!readFails)state.staff={can_update:true};},
  {id:"qa-order",expected:"PREPARING",desired:"READY"});}catch(e){failed=true;message=e.message;}
 return {writes,reads,failed,hidden:!state.staff,message};
};
 const js=source("saas/app/staff/pickup-order-status.js");
 const ok=await check(js,{changed:true,status:"READY"});
 assert.deepEqual(ok,{writes:1,reads:0,failed:false,hidden:false,message:"訂單狀態已更新為：READY"});
 for(const wrong of [null,{changed:true,status:"PREPARING"},{changed:false,status:"READY"}]){
  const result=await check(js,wrong);
  assert.deepEqual([result.writes,result.reads,result.failed,result.hidden],[1,1,true,false]);
  assert.match(result.message,/已重新讀取清單.*未自動重送/);
 }
 const offline=await check(js,null,true);
 assert.deepEqual([offline.writes,offline.reads,offline.failed,offline.hidden],[1,1,true,true]);
 assert.match(offline.message,/請重新讀取取餐訂單/);
});

test("repeat pickup skips malformed quantity and inventory instead of adding ghost meals",async()=>{
 const {pickupRestoreOrder,pickupCartCount}=await import("../saas/app/pickup-upgrades.js");
 const item={id:"meal",daily_remaining:20};
 for(const qty of [null,"",true,0,-3,1.5,"2.5"]){
  const result=pickupRestoreOrder([{id:item.id,qty}],[item]);
  assert.equal(pickupCartCount(result.cart),0);
  assert.equal(result.skipped,1);
 }
 for(const daily_remaining of ["",false,"unknown",1.5,-1]){
  const result=pickupRestoreOrder([{id:item.id,qty:2}],[{...item,daily_remaining}]);
  assert.equal(pickupCartCount(result.cart),0);
  assert.equal(result.skipped,1);
 }
 const valid=pickupRestoreOrder([{id:item.id,qty:"24"}],[{...item,daily_remaining:"50"}]);
 assert.equal(pickupCartCount(valid.cart),20);
 assert.equal(valid.skipped,1);
 const limited=pickupRestoreOrder([{id:item.id,qty:3}],[{...item,daily_remaining:"2"}]);
 assert.equal(pickupCartCount(limited.cart),2);
 assert.equal(limited.skipped,1);
});
