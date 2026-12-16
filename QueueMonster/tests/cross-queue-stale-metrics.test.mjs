import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../saas/app/cross-store.js',import.meta.url),'utf8');
const fn=src.slice(src.indexOf('function crossTicketCards'),src.indexOf('export function crossRecords'));
const draw=new Function('crossStoreState','routeState','navigator','esc','formatTaipeiCreated','btn','tag',fn+'\nreturn crossTicketCards();');
test('cross-store cards mask stale remote counts without losing the guest ticket',()=>{
 const rec={slug:'store',status:'WAITING',number:'A99',current:'A96',ahead:3,shop_name:'測試門市'};
 const state={customerActivity:{tickets:[rec]},crossFilter:'active',crossPageSize:20,crossLastSuccessShop:'store',crossLastSuccessAt:'12:30'};
 const render=(onLine)=>draw(state,{slug:'store'},{onLine},x=>String(x),x=>x??'',()=>'',()=> '');
 assert.match(render(true),/A96/);assert.match(render(true),/3 組/);
 for(const [online,error] of [[false,''],[true,'同步失敗']]){
  state.customerActivityError=error;const html=render(online);
  assert.match(html,/A99/);assert.match(html,/12:30/);assert.doesNotMatch(html,/A96|3 組/);
 }
 state.customerActivityError='';assert.match(render(true),/A96/);
});
