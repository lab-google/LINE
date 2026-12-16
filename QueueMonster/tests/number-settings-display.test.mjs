import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const src=readFileSync(new URL("../saas/app/number-settings.js",import.meta.url),"utf8")
 .replace(/^import .*$/m,"").replace("export function","function");
const display=new Function("box","btn","esc","field",src+";return numberSettingsPanel")(
 (_,body)=>body,()=>"",String,()=>"");

test("initial next number is not labelled as already issued",()=>{
 const html=display("booking",{booking_prefix:"BK",booking_last_number:0,queue_last_number:25},false);
 assert.match(html,/serial-value">—/);assert.match(html,/第一筆為 BK1/);
});
test("exhausted counter does not advertise invalid next number",()=>{
 const html=display("queue",{queue_prefix:"Q",queue_last_number:"9999999"},true);
 assert.match(html,/serial-value">Q9999999/);assert.match(html,/已達上限/);
 assert.doesNotMatch(html,/10000000/);
});
test("invalid values are not mistaken for an untouched counter",()=>{
 for(const value of [undefined,null,"",NaN,-1,1.5,10000000]){
  assert.match(display("queue",{queue_last_number:value},false),/無法確認流水號/);
 }
 assert.match(display("queue",{queue_last_number:7,queue_prefix:"Q"},false),/下一筆號碼：Q8/);
});
