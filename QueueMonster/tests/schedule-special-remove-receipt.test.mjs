import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../saas/app/schedule-settings.js",import.meta.url),"utf8");
const action=source.slice(source.indexOf(' if(a==="schedule-special-remove"){'),source.lastIndexOf(' return false;'));
const setup=()=>{
 const routeState={view:"staff",slug:"branch-a"},authState={session:{user:{id:"owner-a"}}},staffState={staff:{role:"owner"}},effects=[];
 const boot=new Function("routeState","authState","staffState","act","rpc","confirm","clearPlanDraft",
  "return async (a,b)=>{"+action+"}");
 let answer;let confirmEffect=()=>true;
 const run=boot(routeState,authState,staffState,async cb=>{try{effects.push(["success",await cb()]);}catch(e){effects.push(["error",e.message]);}},
   async(name,d)=>{effects.push([name,d]);return await answer;},()=>confirmEffect(),()=>effects.push(["draft-cleared"]));
 return {effects,routeState,getAnswer:value=>{answer=value;},onConfirm:fn=>{confirmEffect=fn;},
   invoke:()=>run("schedule-special-remove",{dataset:{start:"2026-12-23",end:"2026-12-24"}})};
};
test("confirmed special-date removal preserves unrelated weekly draft",async()=>{
 const f=setup();f.getAnswer({ok:true});await f.invoke();
 assert.deepEqual(f.effects,[["so_schedule_manage",{p_slug:"branch-a",p_action:"exception_delete",p_data:{start:"2026-12-23",end:"2026-12-24"}}],
 ["success","已移除特殊日期設定，恢復每週規則"]]);
});
test("missing receipt cannot report success; cancel confirmation remains no-op",async()=>{
 const f=setup();f.getAnswer(null);await f.invoke();assert.equal(f.effects.at(-1)[0],"error");
 f.onConfirm(()=>false);await f.invoke();assert.equal(f.effects.length,2);
});
test("changing branch after confirmation or during the request cannot report success for the new branch",async()=>{
 const f=setup();f.onConfirm(()=>{f.routeState.slug="branch-b";return true;});await f.invoke();
 assert.deepEqual(f.effects.map(x=>x[0]),["error"]);
 const g=setup();let done;g.getAnswer(new Promise(r=>done=r));
 const pending=g.invoke();g.routeState.slug="branch-b";done({ok:true});await pending;
 assert.deepEqual(g.effects.map(x=>x[0]),["so_schedule_manage","error"]);assert.equal(g.effects[0][1].p_slug,"branch-a");
});
