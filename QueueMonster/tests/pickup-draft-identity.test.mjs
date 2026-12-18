import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../saas/app/pickup-mode.js',import.meta.url),'utf8');
const start=source.indexOf('export async function loadPickupData(){');
const code=source.slice(start,source.indexOf('    const historyRead=readCustomerPickupHistory();',start)).replace('export ','')+'}}';
for(const [actor,slug,reset] of [['A','next',true],['B','origin',true],['A','origin',false]]){
 test('pickup draft scope '+actor+'/'+slug,async()=>{
  const pickupState={day:'2026-12-18',customerSlug:'origin',cart:{last:1},note:'舊店草稿',configuringItemId:'old-item'};
  const routeState={view:'customer',slug};
  const f=new Function('pickupState','routeState','authState',`
    const customerState={customer:true},couponState={};
    let customerPickupActor='A',customerHistoryScope=null,customerHistoryRead=0;
    function invalidatePickupCatalog(){}
    ${code}
    return loadPickupData();`);
  await f(pickupState,routeState,{session:{user:{id:actor}}});
  assert.deepEqual(pickupState.cart,reset?{}:{last:1});
  assert.equal(pickupState.note,reset?'':'舊店草稿');
  assert.equal(pickupState.configuringItemId,reset?'':'old-item');
 });
}
