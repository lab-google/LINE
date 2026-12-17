import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
const src=readFileSync(new URL('../saas/app/actions/service-unit-actions.js',import.meta.url),'utf8');
const block=src.slice(src.indexOf(' if(a==="unit-save")'),src.indexOf(' if(a==="unit-session-edit")'));
const id='11111111-1111-4111-8111-111111111111';
const run=new Function('a','b','routeState','authState','serviceUnitsState','val','act','rpc','unitBookingReceiptId','showActionFeedback','return (async()=>{'+block+'})()');
function fixture({before,after,missing=false}={}){
 const fields={'unit-name':{value:'一號窗口'},'unit-group':{value:''},'unit-order':{value:'2'},'unit-active':{checked:true}};
 Object.values(fields).forEach(x=>x.isConnected=true);if(missing)delete fields['unit-active'];
 const state={unitEditingId:id},route={view:'staff',slug:'a',$:key=>fields[key]},calls=[],out=[];
 return {fields,state,calls,out,go:()=>run('unit-save',{isConnected:true},route,{session:{user:{id:'staff'}}},state,key=>fields[key]?.value,
 async cb=>{before?.(fields);out.push(await cb());},async(...args)=>{calls.push(args);after?.(fields);return {ok:true,id};},
 /^[a-f0-9-]{36}$/i,(...args)=>out.push(args[0]))};
}
test('missing or replaced controls or edited values cannot issue write',async()=>{
 const m=fixture({missing:true});await m.go();assert.equal(m.calls.length,0);assert.match(m.out[0],/未送出/);
 for(const before of [f=>f['unit-active']={checked:true,isConnected:true},f=>f['unit-name'].value='新名稱']){
  const x=fixture({before});await assert.rejects(x.go(),/未送出/);assert.equal(x.calls.length,0);
 }
});
test('complete matching controls submit exactly the captured values',async()=>{
 const x=fixture();await x.go();
 assert.equal(x.calls.length,1);assert.equal(x.calls[0][1].p_data.name,'一號窗口');
 assert.equal(x.calls[0][1].p_data.active,true);
 assert.equal(x.state.unitEditingId,'');
});
