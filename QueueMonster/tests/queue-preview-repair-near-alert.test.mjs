import assert from "node:assert/strict";
import test from "node:test";
import {captureTrialRepairNearAlerts as scan} from "../saas/assets/queue-preview/repair-near-alert.js";

const wait=(id,own=false)=>({id,status:"WAITING",own});
test("3-group threshold is inclusive and ignores called, held, hidden and later tickets",()=>{
 const guest=wait("a",true), seen=new Map(), thresholds={a:3};
 const excluded=[{id:"called",status:"CALLED"},{id:"held",status:"HOLD"},{...wait("hidden"),deleted_at:"now"}];
 const first=[wait("1"),wait("2"),wait("3"),wait("4")];
 scan([...excluded,...first,guest,wait("later")],thresholds,seen);
 assert.equal(seen.size,0);
 scan([...excluded,...first.slice(0,3),guest,wait("later")],thresholds,seen);
 assert.deepEqual([...seen],[["a",{threshold:3,ahead:3}]]);
});
test("5-group threshold stays one event after settings change and re-entry",()=>{
 const guest=wait("a",true),seen=new Map(),thresholds={a:5};
 const first=Array.from({length:6},(_,i)=>wait(String(i+1)));
 scan([...first,guest],thresholds,seen);
 assert.equal(seen.size,0);
 scan([...first.slice(1),guest],thresholds,seen);
 thresholds.a=3;
 scan([{...guest,status:"HOLD"}],thresholds,seen);
 scan([guest],thresholds,seen);
 assert.deepEqual([...seen],[["a",{threshold:5,ahead:5}]]);
});
test("no alert is shared with another owner, hidden ticket, unopted new ticket, or unrecognized preference",()=>{
 const seen=new Map(),thresholds={foreign:3,old:3,fresh:0,bad:4,disabled:0};
 scan([wait("foreign"),{...wait("old",true),deleted_at:"now"},wait("fresh",true),wait("bad",true),wait("disabled",true)],thresholds,seen);
 assert.equal(seen.size,0);
 thresholds.fresh=3;scan([wait("fresh",true)],thresholds,seen);
 assert.deepEqual([...seen],[["fresh",{threshold:3,ahead:0}]]);
});
