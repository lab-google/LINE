import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const read=p=>readFileSync(new URL("../saas/app/"+p,import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const code=read("active-unit-ticket.js")+"\n"+read("service-units.js")+"\n"+read("actions/service-unit-actions.js");
const ticket="87654321-aaaa-bbbb-cccc-876543218765";
function fixture(choice,result={id:ticket,number:"B-19"}){

 const day="2026-12-16",units=[{id:"u-a",active:true,name:"A 診間"},{id:"u-b",active:true,name:"B 診間"}];
 const sessions=units.map((u,i)=>({id:["a","b"][i],unit_id:u.id,active:true,date:day,start:"12:00",end:"16:00",name:u.name}));
 const route={slug:"demo",view:"customer",customerTab:"queue"},state={unitConfig:{units,sessions},unitSessionChoice:choice};
 let party="2";const calls=[],messages=[],notices=[],urls=[];
 const args={Date:class extends Date{static now(){return Date.parse("2026-12-16T13:00:00+08:00")}},taipei:()=>day,routeState:route,serviceUnitsState:state,bookingState:{},customerState:{},authState:{session:{user:{id:"actor"}}},crossStoreState:{crossCurrentStore:true},resetQueueProgress:()=>{},queueState:{queuePartySize:2,queueChosenItems:[]},lineState:{lineLinkStatus:"linked"},
  box:(_x,h)=>h,btn:(l,a,c,attr="")=>'<button data-act="'+a+'" '+attr+'>'+l+'</button>',esc:String,field:()=>"",menuChoiceReady:()=>true,menuSelectSection:()=>"",
  act:async j=>{try{messages.push(await j())}catch(e){messages.push(e.message)}},handleScheduleAction:async()=>false,
  rpc:async (_,p)=>{calls.push(p);return typeof result==="function"?result():result},location:{href:"https://example.invalid/"},history:{pushState(...x){urls.push(x[2]);}},sendTicketReply:async id=>{notices.push(id);return ""},customerNoticeSuffix:()=>"",val:()=>party};
 const impl=new Function(...Object.keys(args),code+"\nreturn {unitQueuePanel,handleServiceUnitActions};")(...Object.values(args));
 return {customer:args.customerState,render:impl.unitQueuePanel,click:id=>impl.handleServiceUnitActions(null,{dataset:{session:id},isConnected:true},"unit-take",""),sessions,state,calls,messages,route,auth:args.authState,queue:args.queueState,notices,urls,setParty:x=>{party=x}};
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

test("malformed or lost clinic receipt preserves draft and never navigates or hands off LINE",async()=>{
 for(const result of [null,{id:"undefined",number:"B-19"},{id:ticket,number:" "},()=>{throw Error("lost");}]){
  const x=fixture("a",result);x.queue.queueChosenItems=["item-a"];await x.click("a");
  assert.deepEqual(x.queue.queueChosenItems,["item-a"]);assert.equal(x.route.customerTab,"queue");
  assert.equal(x.calls.length,1);assert.deepEqual(x.urls,[]);assert.deepEqual(x.notices,[]);
  assert.match(x.messages[0],/不要直接重送/);
 }
});
test("a late valid clinic receipt cannot redirect a new merchant, actor, session, or changed draft",async()=>{
 for(const change of [x=>x.route.slug="other",x=>x.auth.session.user.id="new",x=>x.state.unitSessionChoice="b",
                      x=>{x.setParty("4");x.queue.queueChosenItems.push("item-b");}]){
  let release;const f=fixture("a",new Promise(r=>release=r));f.queue.queueChosenItems=["item-a"];const pending=f.click("a");
  while(!f.calls.length)await Promise.resolve();change(f);release({id:ticket,number:"B-19"});await pending;
  assert.deepEqual(f.calls[0].p_items,["item-a"]);assert.equal(f.route.customerTab,"queue");
  assert.ok(f.queue.queueChosenItems.includes("item-a"));assert.deepEqual(f.notices,[]);assert.deepEqual(f.urls,[]);
 }
});
test("a valid in-scope clinic receipt navigates to that ticket for the original merchant",async()=>{
 const f=fixture("a");await f.click("a");assert.equal(f.route.customerTab,"progress");assert.equal(f.queue.progressTicketId,ticket);
 assert.deepEqual(f.notices,[ticket]);assert.deepEqual(f.urls,["/?view=customer&merchant=demo&tab=progress&ticket="+ticket]);
});

test("a known active ticket replaces only the selected room's intake form with its own progress",()=>{
 const f=fixture("a");f.customer.customer={my_tickets:[{id:ticket,number:"C1-16",session_id:"a",status:"WAITING"}]};
 assert.match(f.render(),/查看 C1-16 的候位進度/);
 assert.doesNotMatch(f.render(),/data-act="unit-take"/);
 f.state.unitSessionChoice="b";assert.match(f.render(),/data-act="unit-take"/);
});
