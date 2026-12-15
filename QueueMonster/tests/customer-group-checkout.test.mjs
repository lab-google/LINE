import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

const loads=file=>readFileSync(new URL("../saas/app/"+file,import.meta.url),"utf8");
const draftCode=loads("pickup-group-draft.js").replace(/^import .*\n/gm,"").replace(/^export /gm,"");
const pickup=loads("pickup-mode.js");
const action=pickup.slice(pickup.indexOf(' if(a==="pickup-group-submit"){'),pickup.indexOf(' if(a==="pickup-refresh")'));
const id="abcdef01-1234-4567-8234-abcdefabcdef";

function fixture(qty=2){
 const state={groupId:id,groupData:{owner:true},cart:{a:{id,qty}},note:"原草稿",method:"scheduled",day:"2026-12-20",slot:"12:00"};
 const seen={calls:[],pending:[],messages:[],confirmations:0,result:{id,number:"P00001"}};
 const draft=runInNewContext(draftCode+`
 ready=true;scope=keyFor(state.groupId);baseline=signature({a:{id:state.groupId,qty:1}});
 ({pickupGroupDraftReceipt,shift:()=>{sequence++;}});
 `,{
  state,authState:{session:{user:{id:"QA"}}},routeState:{view:"customer",slug:"qa"},lineState:{lineLinkStatus:"linked"},
  pickupEntries:Object.values,pickupGroupFromUrl:()=>id,pickupCartKey:x=>x,location:{href:"https://example.test/"}
 });
 const submit=runInNewContext("async()=>{const a='pickup-group-submit';"+action+"}",{
  pickupGroupDraftReceipt:draft.pickupGroupDraftReceipt,pickupState:state,pickupSelectedSlotOpen:()=>true,
  validPickupContactPhone:()=>true,normalizeTaiwanPhone:x=>x,pickupContactPhone:()=>"0912345678",
  window:{confirm(){seen.confirmations++;return true;}},pickupOrderId:/^[a-f0-9-]{36}$/i,
  act:async f=>{if(seen.beforeAct)seen.beforeAct();try{seen.messages.push(await f());}catch(e){seen.messages.push(e.message);}},
  rpc:async(...args)=>{seen.calls.push(args);return seen.result;},showActionFeedback:message=>seen.messages.push(message)
 });
 return {state,seen,draft,submit};
}

test("owner cannot confirm or post uncommitted local changes",async()=>{
 const f=fixture();
 assert.equal(f.draft.pickupGroupDraftReceipt(f.state).unsaved,true);
 await f.submit();
 assert.equal(f.seen.confirmations,0);assert.equal(f.seen.calls.length,0);
 assert.match(f.seen.messages[0],/先儲存/);
});

test("change after confirmation needs a fresh check",async()=>{
 const f=fixture(1);f.seen.beforeAct=()=>{f.state.note="別的備註";};
 await f.submit();assert.equal(f.seen.calls.length,0);
 assert.match(f.seen.messages[0],/重新確認/);
});

test("verified existing group never promises a fresh cancellation window",async()=>{
 const f=fixture(1);f.seen.result.existing=true;
 await f.submit();assert.equal(f.seen.calls.length,1);assert.equal(f.state.note,"");
 assert.match(f.seen.messages[0],/先前已送出/);assert.doesNotMatch(f.seen.messages[0],/15 秒/);
});
