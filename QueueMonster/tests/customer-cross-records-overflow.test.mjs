import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
import {bookingHistoryDestination} from "../saas/app/booking-destination.js";
const source=readFileSync(new URL("../saas/app/cross-store.js",import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const fixture=(type,count)=>Array.from({length:count},(_,i)=>({id:type+"-"+(i+1),number:type.toUpperCase()+"-"+(i+1),slug:"demo-"+((i%2)+1),shop_name:"合成店家"}));
function render(count){
 const tools={bookingHistoryDestination,customerState:{customer:null},routeState:{slug:"demo-1"},crossStoreState:{customerActivity:{reservations:fixture("booking",count),tickets:fixture("ticket",count),orders:fixture("order",count)}},box:(label,body)=>label+body,esc:String,pickupStatusLabel:String,tag:String,formatTaipeiCreated:String,btn:String};
 return new Function(...Object.keys(tools),source+"\nreturn crossRecords();")(...Object.values(tools));
}
test("entry #81 can still be opened in each history group, with original merchant and ID",()=>{
 const result=render(81);
 for(const [label,action,attr,id] of [["預約","open-cross-booking","data-id","booking"],["取號","open-cross-ticket","data-ticket","ticket"],["訂單","open-cross-order","data-id","order"]]){
 assert.match(result,new RegExp("顯示其餘 1 筆"+label));
 assert.match(result,new RegExp('data-act="'+action+'" data-merchant="demo-1" '+attr+'="'+id+'-81"'));
 }
 assert.equal((result.match(/<details /g)||[]).length,3);
});
test("80 returned entries remains unchanged; no duplicate rows or overflow for empty groups",()=>{
 for(const count of [0,80]){
 const result=render(count);assert.doesNotMatch(result,/<details|顯示其餘/);
 assert.equal((result.match(/customer-history-entry"/g)||[]).length,count*3);
 }
});
test("entire returned bounds are represented without duplicate records",()=>{
 const result=render(150);assert.equal((result.match(/customer-history-entry"/g)||[]).length,450);
 for(const type of ["booking","ticket","order"])assert.equal((result.match(new RegExp('="'+type+'-150"',"g"))||[]).length,1);
});
