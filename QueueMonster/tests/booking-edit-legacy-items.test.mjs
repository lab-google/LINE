import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src=fs.readFileSync(process.env.EDIT_TEST_SOURCE||new URL('../saas/app/booking-edit.js',import.meta.url),'utf8');
const body=src.slice(src.indexOf('export async function beginBookingEdit'),src.indexOf('export function editBookingForm')).replace('export async','async');
test('rescheduling a legacy booking filters missing IDs and keeps its valid selections',async()=>{
 const bookingState={},routeState={customerTab:'detail'};let reads=0;
 const customerState={customer:{my_reservations:[{id:'bk',status:'CONFIRMED',day:'2030-01-02',time:'11:30',party:2,selected_items:[null,{title:'only historical label'},{id:'   '},{id:'valid-a'},false,{id:'valid-b'},{id:'valid-a'}]}]}};
 const run=new Function('bookingState','routeState','customerState','fetchBookingEditSlots',body+'return beginBookingEdit;')(bookingState,routeState,customerState,async()=>{reads++});
 await run('bk');
 assert.deepEqual(bookingState.editChosenItems,['valid-a','valid-b']);
 assert.equal(bookingState.manageMode,'edit');
 assert.equal(bookingState.editParty,2);
 assert.equal(routeState.customerTab,'detail');
 assert.equal(reads,1);
});
