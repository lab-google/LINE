import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../saas/app/actions/queue-line-actions.js',import.meta.url),'utf8');
const block=src.slice(src.indexOf(' if(a==="queue-line-reply")'),src.indexOf('if(a==="save-queue-near-alert")'));
const go=new Function('a','id','act','lineReplyHandoff','location','queueHoldScope','queueProgressUnavailable','return (async()=>{'+block+'})()');
test('delayed LINE handoff cannot open after the customer leaves the ticket or becomes offline',async()=>{
 for(const variant of ['same','other','offline','none']){
  let scope=variant==='none'?null:'A', offline=false,navigated=0,requests=0,error='',resolve;
  const operation=go('queue-line-reply','mock-ticket',async fn=>{try{await fn()}catch(e){error=e.message}},
    async(type,id)=>{assert.equal(type,'ticket');assert.equal(id,'mock-ticket');requests++;return new Promise(r=>resolve=r);},
    {assign(){navigated++;}},()=>scope,()=>offline);
  if(variant==='other')scope='B';if(variant==='offline')offline=true;
  resolve?.({oaMessageUrl:'https://example.invalid'});
  await operation;
  assert.equal(requests,variant==='none'?0:1);assert.equal(navigated,variant==='same'?1:0);
  if(variant==='other'||variant==='offline')assert.match(error,/無法確認/);
 }
});
