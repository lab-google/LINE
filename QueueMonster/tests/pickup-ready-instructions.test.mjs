import {readFile} from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import {kitchenPickupLabel,pickupReadyInstruction,pickupStatusLabel} from "../saas/app/customer-service-status.js";

test("same pickup minute can have different fulfilment intent without changing READY state",()=>{
 assert.equal(kitchenPickupLabel(true),"指定時間取餐");
 assert.equal(kitchenPickupLabel(false),"立即取餐");
 assert.match(pickupReadyInstruction(true),/原訂取餐時間/);
 assert.match(pickupReadyInstruction(false),/請前往店家取餐/);
 assert.equal(pickupStatusLabel("READY"),"已完成待取");
});

test("an unverifiable method is not labelled or treated as immediate",()=>{
 for(const absent of [null,undefined,"false",0,1]){
  assert.equal(kitchenPickupLabel(absent),"取餐");
  assert.match(pickupReadyInstruction(absent),/確認原訂取餐時間/);
 }
});

test("the two order views use one READY instruction and kitchen uses the stored method",async()=>{
 const file=name=>readFile(new URL("../saas/app/"+name+".js",import.meta.url),"utf8");
 const [list,detail]=await Promise.all([file("pickup-mode"),file("customer-detail")]);
 assert.match(list,/pickupReadyInstruction\(o\.scheduled\)/);
 assert.match(detail,/pickupReadyInstruction\(order\.scheduled\)/);
 assert.match(list,/qm-kitchen-time[^+]*\+kitchenPickupLabel\(o\.scheduled\)/);
});
