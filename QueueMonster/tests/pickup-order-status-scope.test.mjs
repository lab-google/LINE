import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('../saas/app/staff/pickup-order-status.js',import.meta.url),'utf8')
 .replace(/^import .*\n/gm,'').replace('export async','async');

test('merchant pickup mutations reject cached orders loaded for a different storefront',async()=>{
 const calls=[];
 const update=new Function('authState','routeState','staffState','act','rpc','pickupStatusLabel',source+'\nreturn updateStaffPickupOrder;')(
  {session:{user:{id:'actor'}}},{view:'staff',slug:'new'},{staffTab:'orders',staff:{role:'OWNER'}},
  fn=>fn(),async(_name,args)=>{calls.push(args);return {changed:true,status:'READY'};},s=>s);
 const next={id:'old-order',desired:'READY',expected:'ACCEPTED'};
 await update({staff:{},staffSlug:'old'},()=>{},next);
 assert.deepEqual(calls,[]);
 await update({staff:{},staffSlug:'new'},()=>{},{...next,id:'new-order'});
 assert.deepEqual(calls,[{p_slug:'new',p_order_id:'new-order',p_expected:'ACCEPTED',p_status:'READY'}]);
});
