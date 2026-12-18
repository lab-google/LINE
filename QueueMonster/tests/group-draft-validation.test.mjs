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
