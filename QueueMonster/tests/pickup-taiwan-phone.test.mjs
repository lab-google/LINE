import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {isValidTaiwanPhone,normalizeTaiwanPhone,pickupPhoneInputValue} from "../saas/app/tw-phone.js";

const valid=[
 "0912345678","0987654321","02-23456789","03-2123456","037-234567",
 "04-22345678","04-7123456","049-2345678","05-2345678","06-2345678",
 "07-2345678","08-4123456","082-234567","0826-61234","0836-21234",
 "089-234567","+886 912345678","+886(2)23456789"
];
const invalid=[
 "1","0912","091234567","09123456789","123456789","0800-123456",
 "02-12345678","02-2345678","03-1234567","04-2234567",
 "04-5234567","037-123456","05-1234567","08-2234567",
 "0826-21234","0836-11234","+12345678901","09abcdefgh"
];

test("Taiwan mobile and geographical landline numbers obey their exact numbering plans",()=>{
 for(const n of valid)assert.equal(isValidTaiwanPhone(n),true,n);
 for(const n of invalid)assert.equal(isValidTaiwanPhone(n),false,n);
 assert.equal(normalizeTaiwanPhone("+886(2)23456789"),"0223456789");
 assert.equal(normalizeTaiwanPhone("0912-345-678"),"0912345678");
});

test("pickup UI and SQL boundary both use Taiwan-specific validation, not generic 8-15 digits",()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
 const ui=readFileSync(path.join(root,"saas/app/pickup-mode.js"),"utf8");
 const review=readFileSync(path.join(root,"saas/app/pickup-checkout-review.js"),"utf8");
 const sql=readFileSync(path.join(root,"supabase/migrations/20261112120500_pickup_taiwan_phone_validation.sql"),"utf8");
 assert.match(ui,/validPickupContactPhone\(\)/);
 assert.match(ui,/normalizeTaiwanPhone\(pickupContactPhone\(pickupState\)\)/);
 assert.match(review,/normalizeTaiwanPhone\(pickupContactPhone\(state\)\)/);
 assert.match(review,/input\.closest\("\.content"\)\?\.querySelector\("\[data-pickup-review-controls\]"\)/);
 assert.doesNotMatch(review,/\brender\(\)/);
 assert.match(sql,/private\.so_valid_tw_phone\(v_phone\)/);
 assert.match(sql,/private\.so_normalize_tw_phone\(p_customer_phone\)/);
 assert.doesNotMatch(ui,/pickup-customer-name|取餐姓名|p_customer_name:pickupState/);
 assert.doesNotMatch(ui,/8～15 位數字/);
 assert.doesNotMatch(sql,/8～15 位數字/);
});

test("phone type switch validates exact Taiwan mobile and area-based landline local length",async()=>{
 const {TW_LANDLINE_AREAS,getTaiwanLandlineHint,isValidTaiwanPhoneParts}=await import("../saas/app/tw-phone.js");
 assert.deepEqual(TW_LANDLINE_AREAS,["02","03","037","04","049","05","06","07","08","082","0826","0836","089"]);
 for(const area of TW_LANDLINE_AREAS)assert.ok(getTaiwanLandlineHint(area).example.length>0,area);
 for(const good of [["mobile","0912345678","",""],["landline","","02","23456789"],["landline","","03","2123456"],["landline","","037","234567"],["landline","","04","22345678"],["landline","","04","7123456"],["landline","","0826","61234"]])
  assert.equal(isValidTaiwanPhoneParts(...good),true,good.join(","));
 for(const bad of [["mobile","0223456789","",""],["mobile","091234567","",""],["mobile","09123456789","",""],["landline","","02","2345678"],["landline","","08","2234567"],["landline","","08","223456"],["landline","","037","2345678"],["landline","","04","5234567"],["landline","","09","12345678"],["landline","","0826","6123"]])
  assert.equal(isValidTaiwanPhoneParts(...bad),false,bad.join(","));
});

test("pickup editor accepts formatted and full-width phones without weakening validation",()=>{
 for(const x of ["+886 912-345-678","＋８８６（９１２）３４５－６７８","０９１２－３４５－６７８"])
  assert.equal(pickupPhoneInputValue(x,"mobile"),"0912345678");
 assert.equal(pickupPhoneInputValue("２３４５－６７８９","landline"),"23456789");
 for(const x of ["+886 9123456789","+886 23456789","+1 912345678"])
  assert.match(pickupPhoneInputValue(x,"mobile"),/^\+/);
});

test("invalid pasted contact is never transformed into a different valid number",async()=>{
 const {isValidTaiwanPhoneParts}=await import("../saas/app/tw-phone.js");
 for(const input of ["09123456789","0912345678 分機2","0912345678x","0912-345-6789"]){
  assert.equal(isValidTaiwanPhoneParts("mobile",pickupPhoneInputValue(input,"mobile")),false,input);
 }
 for(const input of ["234567899","2345-6789#","2345-6789 分機2"]){
  assert.equal(isValidTaiwanPhoneParts("landline","", "02",pickupPhoneInputValue(input,"landline")),false,input);
 }
});
