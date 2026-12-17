import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../saas/app/actions/queue-settings.js',import.meta.url),'utf8');
const block=s.slice(s.indexOf('  if(a==="announcement-toggle")'),s.indexOf('  if(a==="save-booking-confirmation")'));
const run=new Function('a','b','id','routeState','authState','confirm','act','rpc','return (async()=>{'+block+'})()');
test('announcement update must use original shop and acknowledge the exact requested state',async()=>{
 for(const type of ['ok','detached','pre-switch','post-switch','wrong-id','wrong-state']){
  let result='',calls=0;
  const route={slug:'A',view:'staff'},auth={session:{user:{id:'owner'}}},button={isConnected:type!=='detached',dataset:{active:'true'}};
  await run('announcement-toggle',button,'announcement-a',route,auth,()=>true,
   async fn=>{if(type==='pre-switch')route.slug='B';try{result=await fn()}catch(e){result=e.message}},
   async(name,args)=>{calls++;assert.equal(name,'so_set_announcement_active');assert.equal(args.p_slug,'A');assert.equal(args.p_active,false);
    if(type==='post-switch')route.slug='B';return {id:type==='wrong-id'?'other':'announcement-a',active:type==='wrong-state'};});
  assert.equal(calls,['detached','pre-switch'].includes(type)?0:1);
  assert.equal(result==='公告公開狀態已更新',type==='ok');
 }
});
