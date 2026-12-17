import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {test} from "node:test";
const source=readFileSync(new URL("../saas/app/actions/merchant-settings.js",import.meta.url),"utf8");
const action=source.slice(source.indexOf('if(a==="save-customer-homepage")'),source.indexOf(' if(a==="toggle-oa-visibility")'));
export const handler='return async (a,b)=>{'+action+'}';
for(const mode of ['valid','null','network','wrong-store','switch','detached','no-fields']){
 test('homepage: '+mode,async()=>{
  const fields=Object.fromEntries(['title','subtitle','label','show-intro','show-label'].map(k=>['homepage-'+k,{isConnected:true,checked:true,value:'測試'}]));
  const routeState={slug:'a',view:'staff',$:k=>fields[k]},staffState={staff:{role:'OWNER',tenant:{slug:mode==='wrong-store'?'b':'a'}}},authState={session:{user:{id:'u'}}};
  if(mode==='no-fields')delete fields['homepage-label'];
  let message,calls=0;
  const button={isConnected:mode!=='detached'};
  const params=['routeState','staffState','authState','showActionFeedback','val','rpc','act'];
  const run=Function(...params,handler)(routeState,staffState,authState,(m)=>message=m,k=>fields[k]?.value??'',async(name,body)=>{
   assert.equal(name,'so_set_customer_homepage');
   assert.equal(body.p_slug,'a');calls++;
   if(mode==='switch')routeState.slug='b';
   if(mode==='network')throw Error('disconnected');
   return mode==='null'?null:{saved:true};
  },async f=>{try{message=await f()}catch(e){message=e.message}});
  await run('save-customer-homepage',button);
  if(mode==='valid')assert.match(message,/已儲存$/);
  else if(['network','null'].includes(mode))assert.match(message,/不要直接重送/);
  else assert.match(message,/請回原門市確認/);
  assert.equal(calls,['wrong-store','detached','no-fields'].includes(mode)?0:1);
 });
}
