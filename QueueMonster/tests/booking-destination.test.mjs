import test from "node:test";
import assert from "node:assert/strict";
import {bookingDestination,bookingHistoryDestination} from "../saas/app/booking-destination.js";

test("a booking retains its own normalized destination without borrowing a room from a session",()=>{
 assert.equal(bookingDestination({unit:" 第二診間  ",session:" 門診 "}),"第二診間 ・ 門診");
 assert.equal(bookingDestination({unit:"第一診間"}),"第一診間");
 for(const row of [undefined,{}, {unit:" ",session:"門診"}, {unit:42,session:"門診"}])assert.equal(bookingDestination(row),"");
});
test("history enrichment requires the same tenant plus exact appointment id",()=>{
 const records=new Map([["old",{unit:"第一診間",session:"門診"}],["new",{unit:"第二診間",session:"門診"}]]);
 const lookup=(row,slug="current",loadedTenant="current")=>bookingHistoryDestination(row,slug,loadedTenant,records);
 assert.equal(lookup({slug:"current",id:"new"}),"第二診間 ・ 門診");
 assert.equal(lookup({slug:"current",id:"missing",session:"門診"}),"");
 assert.equal(lookup({slug:"elsewhere",id:"new"}),"");
 assert.equal(lookup({slug:"current",id:"new"},"current","stale"),"");
 assert.equal(lookup({slug:"elsewhere",id:"new",unit:"該店自己的窗口"}),"該店自己的窗口");
});
