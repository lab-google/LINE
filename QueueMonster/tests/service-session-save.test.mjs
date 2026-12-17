import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../saas/app/actions/service-unit-actions.js',import.meta.url),'utf8');
const block=source.slice(source.indexOf(' if(a==="unit-session-save")'),source.indexOf(' if(a==="unit-call"'));
assert.match(block,/unit-session-save/);
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const run=new Function("a","b","routeState","authState","serviceUnitsState","val","act","rpc","unitBookingReceiptId","showActionFeedback","confirm","return (async()=>{"+block+"})()");
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
function fixture({editId='',receipt={ok:true,id:A},before=()=>{},after=()=>{},existing=null,end='11:00',confirm=()=>true}={}){
 const scope={slug:'shop-a',view:'staff',$:()=>({checked:true})},auth={session:{user:{id:'staff'}}},b={isConnected:true};
 const state={unitEditingSession:editId,showSessionForm:true,unitConfig:{sessions:existing?[existing]:[]}},calls=[],messages=[];
 const val=id=>({'unit-session-date':'2030-01-02','unit-session-capacity':'12','unit-session-name':'早班','unit-session-start':'09:00','unit-session-end':end,'unit-admin-unit':''}[id]);
 const f={scope,auth,state,b,calls,messages,go:()=>run('unit-session-save',b,scope,auth,state,val,async cb=>{before(f);messages.push(await cb());},async(...args)=>{calls.push(args);after(f);return receipt;},uuid,()=>assert.fail('unexpected validation'),confirm)};
 return f;
}
test('create and edit use exact scope and accept matching session receipts',async()=>{
 for(const editId of ['',A]){
  const f=fixture({editId});await f.go();
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0][1].p_slug,'shop-a');
  assert.equal(f.calls[0][1].p_data.id,editId||null);
  assert.equal(f.state.showSessionForm,false);
 }
});
test('shop or login changed before save prevents the RPC',async()=>{
 for(const before of [f=>f.scope.slug='shop-b', f=>f.auth.session.user.id='other']){
  const f=fixture({before});await assert.rejects(f.go(),/已切換/);
  assert.deepEqual(f.calls,[]);assert.equal(f.state.showSessionForm,true);
 }
});
test('late receipt cannot close another shop or editor',async()=>{
 for(const after of [f=>f.scope.slug='shop-b', f=>f.state.unitEditingSession=B, f=>f.b.isConnected=false]){
  const f=fixture({editId:A,after});await assert.rejects(f.go(),/已切換/);
  assert.equal(f.calls.length,1);assert.deepEqual(f.messages,[]);assert.equal(f.state.showSessionForm,true);
 }
});
test('unknown or mismatched receipts preserve the form without a second write',async()=>{
 for(const receipt of [null,{ok:false,id:A},{ok:true,id:'not-a-uuid'},{ok:true,id:B}]){
  const f=fixture({editId:A,receipt});await assert.rejects(f.go(),/先重新查詢/);
  assert.equal(f.calls.length,1);assert.deepEqual(f.messages,[]);assert.equal(f.state.showSessionForm,true);
 }
});
test('equivalent time formats do not prompt to notify existing customers',async()=>{
 const existing={id:A,unit_id:null,date:'2030-01-02',start:'09:00:00',end:'11:00:00',capacity:12,active:true,booked:1};
 let confirmations=0;
 const options={editId:A,existing,confirm:()=>{confirmations++;return false}};
 const same=fixture(options);await same.go();
 assert.equal(confirmations,0);assert.equal(same.calls.length,1);
 const changed=fixture({...options,end:'11:15'});await changed.go();
 assert.equal(confirmations,1);assert.equal(changed.calls.length,0);
});
