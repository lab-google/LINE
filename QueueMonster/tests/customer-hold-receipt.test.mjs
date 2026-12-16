import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const read = f => readFileSync(new URL('../saas/app/'+f, import.meta.url),'utf8');
const strip = s => s.replace(/^import .*;$/gm,'').replace(/^export /gm,'');
const logic = [read('queue-progress.js'),read('actions/queue-line-actions.js')].map(strip).join('\n');

async function fixture(status,reply) {
  const routeState = {view:'customer', customerTab:'progress',slug:'fixture-shop'};
  const queueState = {progressTicketId:'ticket-one',queueNearAlertSettings:{'ticket-one':0}};
  let reads = 0, writes = 0, message = '', success = false;
  const args = {
    authState:{session:{user:{id:'fixture-user'}}}, routeState,queueState,
    customerState:{},lineState:{lineLinkStatus:'linked'},navigator:{onLine:true},
    rpc: async name => {
      if(name==='so_queue_live'){reads++;return {mine:{id:'ticket-one',status}};}
      if(name==='so_customer_hold_ticket'){writes++;return await reply(routeState);}
      throw Error('Unexpected mock request');
    },
    confirm:()=>true,
    render(){},
    showActionFeedback(value){message=value;},
    async act(fn){try{message=await fn();success=true;}catch(e){message=e.message;}}
  };
  const api=new Function(...Object.keys(args),logic+'\nreturn {refreshQueueProgress,handleQueueLineActions};')(...Object.values(args));
  await api.refreshQueueProgress();
  await api.handleQueueLineActions(null,null,status==='WAITING'?'hold-my-number':'resume-my-number','ticket-one');
  return {reads,writes,message,success};
}

test('hold and resume accept only matching ticket and resulting status, with one confirming read on uncertainty',async()=>{
  for(const [before,bad] of [['WAITING',{id:'ticket-other',status:'HOLD'}],['HOLD',{id:'ticket-one',status:'HOLD'}],['WAITING',null]]) {
    const out=await fixture(before,()=>bad);
    assert.equal(out.success,false);
    assert.equal(out.writes,1);
    assert.equal(out.reads,2);
    assert.match(out.message,/無法確認候位狀態/);
  }
  for(const [old,next] of [['WAITING','HOLD'],['HOLD','WAITING']]){
    const out=await fixture(old,()=>({id:'ticket-one',status:next}));
    assert.equal(out.success,true);
    assert.equal(out.writes,1);
  }
});

test('a late receipt does not signal a successful update in the new shop or read that shop',async()=>{
  const out=await fixture('WAITING',route=>{
    route.slug='another-shop';
    return {id:'ticket-one',status:'HOLD'};
  });
  assert.equal(out.success,false);
  assert.equal(out.writes,1);
  assert.equal(out.reads,1);
  assert.match(out.message,/畫面已切換/);
});
