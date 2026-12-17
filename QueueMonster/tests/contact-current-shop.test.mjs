import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const src=readFileSync(new URL("../saas/app/actions/booking-record-actions.js",import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
function scenario(kind,loaded="old",view="customer"){
 const calls=[],overlay={contactBookingId:"A",contactScope:{actor:"customer",merchant:"new"},contactSaving:false,remove:()=>calls.push("closed")};
 const fixture={
  routeState:{slug:"new",view,$:()=>null},authState:{session:{user:{id:"customer"}}},
  customerState:{customer:{tenant:{slug:loaded},my_reservations:[{id:"A",status:"CONFIRMED",name:"A"}]}},
  document:{querySelectorAll:()=>[],activeElement:null,getElementById:()=>overlay,body:{insertAdjacentHTML:()=>calls.push("opened")}},
  esc:String,btn:()=>"",field:()=>"",showActionFeedback:(m)=>calls.push(m),normalizeBookingPhone:x=>x,val:()=>{calls.push("read fields");return "";},
 };
 const handler=new Function(...Object.keys(fixture),src+";return handleBookingRecordActions")(...Object.values(fixture));
 return handler(null,{},kind,"A").then(()=>calls);
}
test("stale reservation cannot open an editor under the other store",async()=>{
 assert.deepEqual(await scenario("edit-book-contact"),["門市已切換或預約尚未載入，請重新整理後再修改。"]);
});
test("an open modal blocks a stale payload or a noncustomer view before reading fields",async()=>{
 for(const [shop,view] of [["old","customer"],["new","merchant"]]){
  assert.deepEqual(await scenario("save-book-contact",shop,view),["closed","請重新開啟目前門市的有效預約。"]);
 }
});
test("a current customer modal still reaches existing validation",async()=>{
 assert.deepEqual(await scenario("save-book-contact","new"),["read fields","read fields","請填寫有效的預約姓名與台灣手機號碼"]);
});
