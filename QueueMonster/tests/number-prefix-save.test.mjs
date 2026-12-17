import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../saas/app/actions/merchant-settings.js",import.meta.url),"utf8");
const block=source.slice(source.indexOf(' if(a==="save-number-prefix")'),source.indexOf('  if(a==="reset-serial")'));
const run=new Function("a","b","document","routeState","authState","staffState","act","rpc","showActionFeedback",
 "return (async()=>{"+block+"})()");
function setup({value="",input=true,kind="booking",before=()=>{},after=()=>{},receipt={prefix:value}}={}){
 const f={button:{dataset:{kind},isConnected:true},route:{view:"staff",slug:"store-a"},
  staff:{staff:{role:"MANAGER",tenant:{slug:"store-a"}}},auth:{session:{user:{id:"admin"}}},calls:[],success:[],errors:[]};
 f.save=()=>run("save-number-prefix",f.button,{getElementById:()=>input?{value}:null},f.route,f.auth,f.staff,
  async fn=>{before(f);f.success.push(await fn());},async (...args)=>{f.calls.push(args);after(f);return receipt;},x=>f.errors.push(x));
 return f;
}
test("valid supplementary characters fit; both names save separately and empty clears",async()=>{
 for(const [kind,value] of [["booking","𠮷😀Ａ"],["queue","Q"],["booking",""]]){
  const f=setup({kind,value});await f.save();
  assert.deepEqual(f.calls,[[`so_set_${kind}_prefix`,{p_slug:"store-a",p_prefix:value}]]);
  assert.equal(f.success.length,1);
 }
 const panel=readFileSync(new URL("../saas/app/number-settings.js",import.meta.url),"utf8");
 assert.doesNotMatch(panel,/maxlength="3"/);
});
test("missing input, over-three code points and control characters never submit",async()=>{
 for(const data of [{input:false},{value:"a\u0301bc"},{value:"A\u0085"},{value:"ABCD"}]){
  const f=setup(data);await f.save();
  assert.deepEqual(f.calls,[]);assert.equal(f.errors.length,1);
 }
});
test("shop or actor changes before write prevents the request",async()=>{
 for(const before of [f=>f.route.slug="store-b",f=>f.auth.session.user.id="second"]){
  const f=setup({before});await assert.rejects(f.save(),/已切換/);assert.deepEqual(f.calls,[]);
 }
});
test("late or ambiguous write receipts cannot report success or trigger retry",async()=>{
 for(const options of [{after:f=>f.route.slug="store-b"},{after:f=>f.button.isConnected=false},{receipt:null},{receipt:{}},{receipt:{prefix:"wrong"}}]){
  const f=setup({value:"K",...options});
  await assert.rejects(f.save(),/已切換|先重新查詢/);
  assert.equal(f.calls.length,1);assert.deepEqual(f.success,[]);
 }
});
