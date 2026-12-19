import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export const code=readFileSync(new URL('../saas/app/actions/queue-settings.js',import.meta.url),'utf8')
 .split('\n').filter(l=>!l.startsWith('import ')).join('\n').replace('export async function','async function');
export async function run(mode){
 const route={slug:'shop-a',view:'staff'}, auth={session:{user:{id:'a'}}};
 const staff={staff:{tenant:{slug:mode==='stale'?'shop-old':'shop-a'}}};
 const button={dataset:{sessionCode:'REST'},isConnected:true}, calls=[];
 let settle;const pending=new Promise(ok=>settle=ok);
 // Record the result produced by the actual action callback without running app reloads.
 let outcome;
 const wrapped=new Function('routeState','authState','staffState','showActionFeedback','queueSessionName','queueSessionChangePrompt','confirm','act','rpc',code+'\nreturn handleQueueSettings;')(
  route,auth,staff,msg=>{outcome=msg},x=>x,x=>"confirm "+x,()=>mode!=="declined",async fn=>{try{outcome=await fn()}catch(e){outcome=e.message}},(name,args)=>{calls.push([name,args]);return pending;});
 const done=wrapped(null,button,'set-queue-session');
 if(mode==='cached-replaced')staff.staff.tenant.slug='shop-old';
 if(mode==='switch')route.slug='shop-b';
 if(mode==='detached')button.isConnected=false;
 settle(mode==='wrong'?{session:'EVENING',queue_open:true}:mode==='missing'?null:mode==='inconsistent'?{session:'REST',queue_open:true}:{session:'REST',queue_open:false});
 await done;
 return {calls,outcome};
}
for(const mode of ['valid','wrong','missing','inconsistent','switch','detached','cached-replaced'])test(mode,async()=>{
 const {calls,outcome}=await run(mode);
 assert.deepEqual(calls,[['so_set_queue_session',{p_slug:'shop-a',p_session:'REST'}]]);
 assert.equal(outcome.startsWith('已切換為'),mode==='valid');
});

test('cached staff from a different store is rejected before writing',async()=>{
 const {calls,outcome}=await run('stale');
 assert.deepEqual(calls,[]);
 assert.match(outcome,/目前門市資料尚未載入/);
});

test('declining a session switch does not write',async()=>{
 const {calls,outcome}=await run('declined');
 assert.deepEqual(calls,[]);
 assert.equal(outcome,undefined);
});
