import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../saas/app/actions/queue-settings.js',import.meta.url),'utf8');
const block=src.slice(src.indexOf(' if(a==="save-hold-policy")'),src.indexOf('  if(a==="save-customer-flags")'));
const run=new Function('a','b','routeState','authState','act','val','rpc','return (async()=>{'+block+'})()');
test('a blank limit never writes; an explicit zero only succeeds with the same-store receipt',async()=>{
 for(const [limit,reply,change,expected,calls] of [
 ['',{hold_minutes:20,max_holds:0,return_mode:'END'},false,/請設定有效/,0],
 ['0',{hold_minutes:20,max_holds:0,return_mode:'END'},false,/已儲存/,1],
 ['0',null,false,/無法確認/,1],
 ['0',{hold_minutes:20,max_holds:1,return_mode:'END'},false,/無法確認/,1],
 ['0',{hold_minutes:20,max_holds:0,return_mode:'END'},true,/切換/,1]]){
  const route={slug:'store-a',view:'staff'},auth={session:{user:{id:'owner'}}};let writes=0,status='';
  await run('save-hold-policy',{isConnected:true},route,auth,async fn=>{try{status=await fn()}catch(e){status=e.message}},
   key=>({'hold-minutes':'20','hold-limit':limit,'hold-return-mode':'END'})[key],async(name,params)=>{
    assert.equal(name,'so_set_queue_hold_policy');assert.equal(params.p_slug,'store-a');writes++;
    if(change)route.slug='store-b';return reply;
   });
  assert.match(status,expected);assert.equal(writes,calls);
 }
});
