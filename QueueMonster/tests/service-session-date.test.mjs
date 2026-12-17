import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../saas/app/actions/service-unit-actions.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replace(/^export /gm,'');
test("session save requires an explicit real date and keeps the form open on failure", async()=>{
 const writes=[], errors=[], values={"unit-session-date":"","unit-session-name":"下午場","unit-session-capacity":"5","unit-session-start":"13:00","unit-session-end":"14:00"};
 const state={unitAdminDate:"2026-12-16",showSessionForm:true,unitConfig:{sessions:[]}};
 const args={serviceUnitsState:state,authState:{session:{user:{id:"test-staff"}}},routeState:{slug:"fixture",view:"staff", $:()=>({checked:true})},
  val:k=>values[k]||"",act:async f=>f(),handleScheduleAction:async()=>false,
  rpc:async(n,a)=>{writes.push(a.p_data);return {ok:true,id:"11111111-1111-4111-8111-111111111111"};},showActionFeedback:m=>errors.push(m)};
 const run=new Function(...Object.keys(args),code+';return handleServiceUnitActions;')(...Object.values(args));
 for(const d of ["","2027-02-29","2027-13-01"]){values["unit-session-date"]=d;await run(null,{isConnected:true},"unit-session-save");}
 assert.equal(writes.length,0);assert.equal(errors.length,3);
 assert.equal(state.showSessionForm,true);assert.equal(state.unitAdminDate,"2026-12-16");
 values["unit-session-date"]="2028-02-29";await run(null,{isConnected:true},"unit-session-save");
 assert.deepEqual(writes.map(x=>x.date),["2028-02-29"]);assert.equal(writes[0].name,"下午場");
});
