import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {pickupAdd,pickupCartKey} from '../saas/app/pickup-upgrades.js';
const raw=readFileSync(new URL('../saas/app/pickup-group-draft.js',import.meta.url),'utf8');
const parse=new Function('pickupAdd','pickupCartKey',raw.slice(raw.indexOf('const itemId='),raw.indexOf('function groupIdFromPage'))+raw.slice(raw.indexOf('function cartFromLines('),raw.indexOf('export function rememberCreatedGroupDraft'))+'return cartFromLines;')(pickupAdd,pickupCartKey);
const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
test('reject duplicate group lines instead of clipping the summed quantity',()=>{
 assert.throws(()=>parse([{id,qty:12},{id:id.toUpperCase(),qty:12}]),/唯一/);
 assert.equal(Object.values(parse([{id,qty:20}]))[0].qty,20);
});
test('reject coerced values but retain digit-string compatibility and distinct specifications',()=>{
 for(const line of [null,{id,qty:true},{id,qty:'1e1'},{id,qty:1,options:[{group:'',choice:1}]}])assert.throws(()=>parse([line]),/完整/);
 assert.equal(Object.keys(parse([{id,qty:'2',options:[{group:'0',choice:0}]},{id,qty:1,options:[{group:0,choice:1}]}])).length,2);
});
test('group draft note cannot travel to another invitation or individual order',async()=>{
 for(const next of ['group-a','group-b','']){
  const state={customer:true,phone:'0912345678'};
  const scope={id:'group-a'};
  const code=raw.replace(/^import .*$/gm,'').replace(/export /g,'');
  const load=new Function('fixtureScope',`const authState={session:{user:{id:'qa'}}},lineState={lineLinkStatus:'linked'},routeState={view:'customer',slug:'same'};
    const location={get href(){return fixtureScope.id;}},pickupGroupFromUrl=x=>x,pickupEntries=x=>Object.values(x);
    const rpc=async()=>({id:fixtureScope.id,participants:[]});${code};return loadPickupGroupDraft;`)(scope);
  await load(state);state.note='上一團的備註';
  scope.id=next;await load(state);
  assert.equal(state.note,next==='group-a'?'上一團的備註':'');
  assert.equal(state.phone,'0912345678');
 }
});
