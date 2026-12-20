import assert from "node:assert/strict";
import test from "node:test";
import {bookingEstimateLabel,trialBookingEstimateLabel} from "../saas/app/booking-estimate.js";

test("pre-booking estimate sums the selected services once with exact cents",()=>{
 assert.equal(bookingEstimateLabel([{price:500},{price:"1200"}]),"NT$ 1,700");
 assert.equal(bookingEstimateLabel([{price:"0.10"},{price:0.2}]),"NT$ 0.3");
 assert.equal(bookingEstimateLabel([{price:0}]),"NT$ 0");
});

test("no amount is shown for an absent or incomplete price list",()=>{
 for(const price of [null,undefined,""," ","待報價",-1,Infinity,NaN,true,[],{},1.251,"7.2e4",1e20]){
  assert.equal(bookingEstimateLabel([{price:500},{price}]),null);
 }
 assert.equal(bookingEstimateLabel([]),null);
 assert.equal(bookingEstimateLabel(),null);
});

test("only the trial salon's own stored items supply a later estimate",()=>{
 const services=[{price:500},{price:1200}];
 const receipt={preview_salon_estimate:true,party:2,selected_items:structuredClone(services)};
 services[0].price=0;
 assert.equal(trialBookingEstimateLabel(receipt),"NT$ 1,700");
 assert.equal(trialBookingEstimateLabel({...receipt,preview_salon_estimate:false}),null);
 assert.equal(trialBookingEstimateLabel({...receipt,selected_items:[]}),null);
 assert.equal(trialBookingEstimateLabel({price:1700}),null);
});
