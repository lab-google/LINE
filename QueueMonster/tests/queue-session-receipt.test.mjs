import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export const code=readFileSync(new URL('../saas/app/actions/queue-settings.js',import.meta.url),'utf8')
 .split('\n').filter(l=>!l.startsWith('import ')).join('\n').replace('export async function','async function');
export async function run(mode){
 const route={slug:'shop-a',view:'staff'}, auth={session:{user:{id:'a'}}};
 const button={dataset:{sessionCode:'REST'},isConnected:true}, calls=[];
 let settle;const pending=new Promise(ok=>settle=ok);
 // Record the result produced by the actual action callback without running app reloads.
 let outcome;
 const wrapped=new Function('routeState','authState','queueSessionName','confirm','act','rpc',code+'\nreturn handleQueueSettings;')(
  route,auth,x=>x,()=>true,async fn=>{try{outcome=await fn()}catch(e){outcome=e.message}},(name,args)=>{calls.push([name,args]);return pending;});
 const done=wrapped(null,button,'set-queue-session');
 if(mode==='switch')route.slug='shop-b';
 if(mode==='detached')button.isConnected=false;
 settle(mode==='wrong'?{session:'EVENING',queue_open:true}:mode==='missing'?null:mode==='inconsistent'?{session:'REST',queue_open:true}:{session:'REST',queue_open:false});
 await done;
 return {calls,outcome};
}
for(const mode of ['valid','wrong','missing','inconsistent','switch','detached'])test(mode,async()=>{
 const {calls,outcome}=await run(mode);
 assert.deepEqual(calls,[['so_set_queue_session',{p_slug:'shop-a',p_session:'REST'}]]);
 assert.equal(outcome.startsWith('已切換為'),mode==='valid');
});
