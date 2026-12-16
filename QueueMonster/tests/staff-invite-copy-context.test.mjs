import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../saas/app/actions/merchant-admin.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replace(/^export /gm,'');
for(const [name,mode,expected] of [
 ['active copy','success',['copy','feedback']],
 ['active fallback','fail',['copy','prompt']],
 ['late rejection after shop switch','switch',['copy']],
 ['late success after account switch','account',['copy']],
 ['withdrawn while copying','withdraw',['copy']],
 ['unprivileged view','role',['feedback']]
])test(name,async()=>{
 const routeState={slug:'original',view:'staff'},staffState={staffTab:'members',staff:{role:'OWNER',invites:[{id:'id1',email:'qa@example.test',role:'STAFF'}]}},authState={session:{user:{id:'owner'}}},calls=[];
 if(mode==='role')staffState.staff.role='STAFF';
 const bindings={routeState,staffState,authState,location:{href:'https://fixture.invalid/booking/?merchant=original'},
  navigator:{clipboard:{writeText:async(url)=>{calls.push(['copy',url]);if(mode==='switch')routeState.slug='other';
   if(mode==='account')authState.session.user.id='new';if(mode==='withdraw')staffState.staff.invites=[];
   if(mode==='fail'||mode==='switch')throw Error('blocked');}}},
  window:{prompt:(m,url)=>calls.push(['prompt',url])},showActionFeedback:(m)=>calls.push(['feedback',m])};
 const fn=new Function(...Object.keys(bindings),src+';return handleMerchantAdmin;')(...Object.values(bindings));
 await fn(null,{isConnected:true},'copy-staff-invite','id1');
 assert.deepEqual(calls.map(x=>x[0]),expected);
 if(expected.includes('copy'))assert.equal(new URL(calls[0][1]).searchParams.get('staff_invite'),'id1');
});
