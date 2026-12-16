import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../saas/app/actions/service-unit-actions.js',import.meta.url),'utf8')
 .replace(/^import .*;$/gm,'').replace(/^export /gm,'');
function fixture(receipt,{initialEdit='target',switchBefore=false,switchAfter=false}={}){
 const routeState={view:'staff',slug:'original'};
 const authState={session:{user:{id:'owner'}}};
 const serviceUnitsState={unitConfig:{sessions:[{id:'target',name:'隔離下午場',start:'13:00',end:'14:00'}]},unitEditingSession:initialEdit,showSessionForm:true};
 const writes=[],notices=[];
 const args={routeState,authState,serviceUnitsState,handleScheduleAction:async()=>false,
  confirm:()=>{if(switchBefore)routeState.slug='other';return true;},
  act:async f=>{try{notices.push(await f());}catch(e){notices.push(e.message);}},
  rpc:async(n,p)=>{writes.push(p);if(switchAfter){routeState.slug='other';serviceUnitsState.unitEditingSession='other-draft';}return receipt;}};
 const handler=new Function(...Object.keys(args),source+';return handleServiceUnitActions;')(...Object.values(args));
 return {run:()=>handler(null,{isConnected:true},'unit-session-delete','target'),writes,notices,state:serviceUnitsState};
}
test('uncertain receipt keeps original edit and asks to check before retry',async()=>{
 for(const receipt of [null,{ok:true,id:'wrong'},{ok:false,id:'target'}]){
  const f=fixture(receipt);await f.run();assert.equal(f.writes.length,1);
  assert.match(f.notices[0],/無法確認/);assert.equal(f.state.unitEditingSession,'target');
 }
});
test('confirmed deletion closes only editor for the same session',async()=>{
 for(const initialEdit of ['target','another-draft']){
  const f=fixture({ok:true,id:'target'},{initialEdit});await f.run();
  assert.equal(f.writes[0].p_slug,'original');assert.match(f.notices[0],/場次已刪除/);
  assert.equal(f.state.unitEditingSession,initialEdit==='target'?'':initialEdit);
 }
});
test('store switch prevents sending or modifying the new store editor',async()=>{
 const item={ok:true,id:'target'};
 const a=fixture(item,{switchBefore:true});await a.run();assert.equal(a.writes.length,0);
 const b=fixture(item,{switchAfter:true});await b.run();
 assert.equal(b.writes[0].p_slug,'original');assert.equal(b.state.unitEditingSession,'other-draft');
 assert.match(b.notices[0],/原門市/);
});
