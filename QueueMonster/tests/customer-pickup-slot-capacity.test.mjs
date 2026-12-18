import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../saas/app/pickup-checkout-review.js",import.meta.url),"utf8");
const exact=source.slice(source.indexOf("function "+(source.includes("function selectedSlotRemaining")?"selectedSlotRemaining":"pickupSelectedSlotOpen")),source.indexOf("export function individualPickupOrderDraft")).replaceAll("export ","");
const {pickupSelectedSlotOpen,pickupCapacityProblem}=new Function("pickupCartCount",exact+";return {pickupSelectedSlotOpen,pickupCapacityProblem};")(()=>0);

function state(...values){
 return {method:"scheduled",slot:"12:00",customer:{
  slots:values.map(left=>({time:"12:00",left})),settings:{capacity_basis:"ORDERS"}},cart:[]};
}
test("only one intact integer capacity row is usable",()=>{
 for(const values of [[Infinity],[1.5],[true],["1e2"],[""],[8,0],[8,8],[]]){
  const s=state(...values);
  assert.equal(pickupSelectedSlotOpen(s),false,JSON.stringify(values));
  assert.match(pickupCapacityProblem(s),/無法確認/);
 }
});
test("valid remaining order capacity still works, and real zero is distinguished",()=>{
 for(const n of [1,"1"]){assert.equal(pickupSelectedSlotOpen(state(n)),true);assert.equal(pickupCapacityProblem(state(n)),"");}
 assert.match(pickupCapacityProblem(state(0)),/目前無法接新單/);
 assert.equal(pickupSelectedSlotOpen({...state(true),method:"immediate"}),true);
});
