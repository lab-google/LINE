import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../saas/app/booking-edit.js',import.meta.url),'utf8');
const start=source.indexOf('     const units=new Map',source.indexOf('export async function fetchBookingEditSlots'));
const branch=source.slice(start,source.indexOf('   }else{',start));
const originalDay='2200-02-01';
const row=(over={})=>({id:'original',active:true,unit_id:'u',name:'午餐',date:originalDay,start:'11:30',end:'18:00',capacity:8,booked:5,...over});
function slots(sessions,lookup=originalDay){
 const bookingState={};
 vm.runInNewContext(branch,{lookup,bookingState,
  record:{day:originalDay,session_id:'original',party:2},
  viewData:{units:[{id:'u',active:true,name:'測試'}],sessions}});
 return Array.from(bookingState.editSlots,s=>s.available);
}
test('same day and session reuses seats already held in that session',()=>assert.deepEqual(slots([row()]),[5]));
test('null occupancy never becomes zero',()=>assert.throws(()=>slots([row({booked:null})]),/名額資料不完整/));
test('negative occupancy cannot increase availability',()=>assert.throws(()=>slots([row({booked:-1})]),/名額資料不完整/));
test('duplicate session identities do not create selectable slot rows',()=>assert.throws(()=>slots([row(),row()]),/名額資料不完整/));
test('capacity dropped below reservations does not report seats',()=>assert.deepEqual(slots([row({capacity:2})]),[0]));
test('same id on another day does not credit original party',()=>assert.deepEqual(slots([row({date:'2200-02-02'})],'2200-02-02'),[3]));
test('original occupancy must include the original party',()=>assert.throws(()=>slots([row({booked:1})]),/名額資料不完整/));
test('confirmed zero occupancy independent slot remains fully available',()=>assert.deepEqual(slots([row({id:'other',booked:0})]),[8]));
