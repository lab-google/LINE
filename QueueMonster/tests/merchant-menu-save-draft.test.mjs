import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const code=readFileSync(new URL("../saas/app/actions/merchant-settings.js",import.meta.url),"utf8");
const block=code.slice(code.indexOf(' if(a==="menu-save"){'),code.indexOf(' if(a==="pickup-menu-enabled"'));
function fixture(){
 const routeState={slug:"qa",view:"staff",$:id=>forms[id]};
 const authState={session:{user:{id:"member"}}};
 const itemId="abcdef01-1234-4567-8234-abcdefabcdef";
 const staffState={staff:{role:"OWNER",menu_items:[{id:itemId}]}};
 const bookingState={editingMenuItemId:""},feedbackState={busy:false};
 const forms=Object.fromEntries(Object.entries({"menu-name":"測試餐點","menu-kind":"MENU","menu-description":"原草稿","menu-price":"45","menu-order":"2"}).map(([k,value])=>[k,{value}]));
 forms["menu-active"]={checked:true};
 const q={routeState,staffState,bookingState,forms,calls:[],itemId,messages:[]};
 q.result={id:itemId,name:"測試餐點",active:true};
 q.save=runInNewContext("async()=>{const a='menu-save';"+block+"}",{
  authState,routeState,staffState,bookingState,feedbackState,
  rpc:async(...args)=>{q.calls.push(args);if(q.error)throw Error(q.error);return q.result;},
  act:async fn=>{try{q.messages.push(await fn());}catch(e){q.messages.push(e.message);}},
  showActionFeedback:message=>q.messages.push(message)
 });
 return q;
}

test("invalid sort order does not post or destroy the editor",async()=>{
 const f=fixture();f.forms["menu-order"].value="4.5";await f.save();
 assert.equal(f.calls.length,0);assert.match(f.messages[0],/整數/);
 assert.equal(f.forms["menu-description"].value,"原草稿");
});
test("known valid create clears only its draft and reports submitted name",async()=>{
 const f=fixture();await f.save();
 assert.equal(f.calls.length,1);assert.equal(f.calls[0][1].p_item_id,null);
 assert.equal(f.bookingState.menuEditDraft,null);assert.equal(f.messages[0],"「測試餐點」已儲存");
});
test("wrong edit receipt and transport failure keep the draft and block resend",async()=>{
 for(const error of [null,"disconnected"]){
  const f=fixture();f.bookingState.editingMenuItemId=f.itemId;f.error=error;
  f.result={...f.result,id:"bbbbbbbb-1234-4567-8234-abcdefabcdef"};
  await f.save();await f.save();
  assert.equal(f.calls.length,1);assert.match(f.messages[0],/無法確認/);
  assert.equal(f.bookingState.menuEditDraft.description,"原草稿");
  assert.equal(f.bookingState.menuEditDraft.uncertain,true);
 }
});
