import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../saas/app/pickup-coupons.js',import.meta.url),'utf8');
const body=source.slice(source.indexOf('function couponExpiry('),source.indexOf('export async function handleCouponAction'));
const expires=new Function(body+';return couponExpiry')();
test('rejects invalid date and does not silently move expiry to next month',()=>{
 const now=new Date('2027-01-01T00:00:00Z');
 for(const date of ['2027-02-29','2027-02-30','2027-04-31','2027-13-01','2027-2-01',''])assert.equal(expires(date,now),null,date);
 assert.equal(expires('2028-02-29',now).toISOString(),'2028-02-29T15:59:59.000Z');
});
test('keeps Taipei end of day, rejects at deadline',()=>{
 assert.equal(expires('2027-02-28',new Date('2027-02-28T15:59:58Z')).toISOString(),'2027-02-28T15:59:59.000Z');
 assert.equal(expires('2027-02-28',new Date('2027-02-28T15:59:59Z')),null);
 assert.match(source,/const ends=couponExpiry\(date\);/);
});
