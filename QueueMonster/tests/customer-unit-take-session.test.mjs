import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const read=p=>readFileSync(new URL("../saas/app/"+p,import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const code=read("service-units.js")+"\n"+read("actions/service-unit-actions.js");
function fixture(choice){
 const day="2026-12-16",units=[{id:"u-a",active:true,name:"A 診間"},{id:"u-b",active:true,name:"B 診間"}];
 const sessions=units.map((u,i)=>({id:["a","b"][i],unit_id:u.id,active:true,date:day,start:"12:00",end:"16:00",name:u.name}));
 const route={slug:"demo",view:"customer",customerTab:"queue"},state={unitConfig:{units,sessions},unitSessionChoice:choice};
 let party="2";const calls=[],messages=[];
 const args={Date:class extends Date{static now(){return Date.parse("2026-12-16T13:00:00+08:00")}},taipei:()=>day,routeState:route,serviceUnitsState:state,bookingState:{},customerState:{},queueState:{queuePartySize:2,queueChosenItems:[]},lineState:{lineLinkStatus:"linked"},
  box:(_x,h)=>h,btn:(l,a,c,attr="")=>'<button data-act="'+a+'" '+attr+'>'+l+'</button>',esc:String,field:()=>"",menuChoiceReady:()=>true,menuSelectSection:()=>"",
  act:async j=>{try{messages.push(await j())}catch(e){messages.push(e.message)}},handleScheduleAction:async()=>false,
  rpc:async (_,p)=>{calls.push(p);return {id:"fake",number:"B-19"}},location:{href:"https://example.invalid/"},history:{pushState(){}},sendTicketReply:async()=>"",customerNoticeSuffix:()=>"",val:()=>party};
 const impl=new Function(...Object.keys(args),code+"\nreturn {unitQueuePanel,handleServiceUnitActions};")(...Object.values(args));
 return {render:impl.unitQueuePanel,click:id=>impl.handleServiceUnitActions(null,{dataset:{session:id}},"unit-take",""),sessions,state,calls,messages,setParty:x=>{party=x}};
}
test("A becomes unavailable after explicit selection; B is not silently substituted",async()=>{
 const f=fixture("a");f.sessions[0].active=false;
 assert.match(f.render(),/原場次已不可取號/);assert.match(f.render(),/data-act="unit-take"[^>]*disabled/);
 await f.click("a");assert.deepEqual(f.calls,[]);
 f.state.unitSessionChoice="b";await f.click("b");assert.equal(f.calls[0].p_session_id,"b");
});
test("default visible A becomes unavailable between paint and click, so no B ticket is created",async()=>{
 const f=fixture("");assert.match(f.render(),/data-session="a"/);f.sessions[0].active=false;await f.click("a");
 assert.deepEqual(f.calls,[]);assert.match(f.messages[0],/原場次/);
});
test("invalid parties do not send a request; valid party retains exact shown session",async()=>{
 const f=fixture("a");for(const value of ["","0","21","2.5"]){f.setParty(value);await f.click("a");}
 assert.deepEqual(f.calls,[]);f.setParty("2");await f.click("a");
 assert.deepEqual(f.calls,[{p_slug:"demo",p_session_id:"a",p_party:2,p_items:[]}]);
});
