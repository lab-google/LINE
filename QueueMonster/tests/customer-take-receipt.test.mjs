import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../saas/app/actions/cross-store-actions.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replace(/^export /gm,'');
const ticket='12345678-1234-4567-890a-1234567890ab';
const valid={id:ticket,number:'Q-17',party:2};
function make(result,moved=false,loaded='original'){
 const queueState={queueChosenItems:['sample']},routeState={slug:'original',view:'customer',customerTab:'queue'},calls=[];
 const fixture={queueState,routeState,authState:{session:{user:{id:'customer'}}},customerState:{customer:{tenant:{slug:loaded}}},lineState:{lineLinkStatus:'linked'},crossStoreState:{},
  val:()=>2,act:async f=>{try{calls.push(['feedback',await f()]);}catch(e){calls.push(['feedback',e.message]);}},
  rpc:async(n,p)=>{calls.push(['rpc',p.p_slug]);if(moved)routeState.slug='other';return result;},
  history:{pushState:(a,b,url)=>calls.push(['url',url])},location:{href:'https://fixture.invalid/?merchant=original'},
  resetQueueProgress:()=>{},sendTicketReply:async id=>{calls.push(['notice',id]);},customerNoticeSuffix:()=>''};
 const fn=new Function(...Object.keys(fixture),src+';return handleCrossStoreActions;')(...Object.values(fixture));
 return {queueState,routeState,calls,run:()=>fn(null,{isConnected:true},'take','')};
}
test('uncertain ticket receipt cannot clear draft or notify',async()=>{
 for(const receipt of [null,{...valid,id:'bad'},{...valid,party:3},{...valid,number:' '}]) {
  const f=make(receipt);await f.run();assert.match(f.calls.at(-1)[1],/先查看原門市/);
  assert.deepEqual(f.queueState.queueChosenItems,['sample']);
  assert.deepEqual(f.calls.map(x=>x[0]),['rpc','feedback']);
 }
});
test('valid receipt follows the original store; a late store switch does not navigate',async()=>{
 const f=make(valid);await f.run();assert.deepEqual(f.calls.map(x=>x[0]),['rpc','url','notice','feedback']);
 assert.match(f.calls[1][1],/merchant=original/);
 const g=make(valid,true);await g.run();assert.deepEqual(g.calls.map(x=>x[0]),['rpc','feedback']);
 assert.equal(g.routeState.customerTab,'queue');assert.deepEqual(g.queueState.queueChosenItems,['sample']);
});

test('taking a number is blocked until the current store data has loaded',async()=>{
 const f=make(valid,false,'other');await f.run();
 assert.deepEqual(f.calls.map(x=>x[0]),['feedback']);
 assert.match(f.calls[0][1],/目前門市資料尚未載入/);
 assert.deepEqual(f.queueState.queueChosenItems,['sample']);
});
