import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const source=readFileSync(new URL("../saas/assets/board/main.js",import.meta.url),"utf8").replace(/^\s*import .*;$/gm,"");
const A="11111111-1111-4111-8111-111111111111", B="22222222-2222-4222-8222-222222222222";
async function loadBoard(session){
 const elements=new Map(),calls=[];
 function node(){return {style:{setProperty(){}},dataset:{},classList:{add(){},toggle(){}},addEventListener(){},replaceChildren(){this.children=[]},appendChild(x){(this.children??=[]).push(x)},append(...x){(this.children??=[]).push(...x)},setAttribute(){}};}
 const byId=id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id)};
 let units={multi:false,shop:"測試門市",sessions:[{id:A,current:"A19",next:["A20"]}]},run;
 const f=new Function("location","window","document","navigator","setInterval","safeMerchantLogoUrl","createStoreLiveSync","SUPABASE_URL","SUPABASE_PUBLISHABLE_KEY","createClient","installBoardFullscreenFit",source);
 const window={};window.parent=window;
 f(new URL("https://example.invalid/board.html?merchant=qa-demo"+(session?"&session="+session:"")),window,
 {getElementById:byId,createElement:node,addEventListener(){},documentElement:node()},{onLine:true},()=>{},()=>null,
 opts=>{run=opts.refresh;return {start(){}}},"","",()=>({rpc:async (n,p)=>{calls.push([n,p]);return n==="so_unit_public_board"?{data:units}:{data:{shop_name:"測試門市",current:"F99",upcoming:["F100"]}}}}),()=>({schedule(){}}));
 await new Promise(setImmediate);
 return {calls,byId,refresh:async mod=>{units={...units,...mod};await run({reconcile:true});}};
}
test("a pinned display stays closed when multi-unit is off, reopens only its own session, and closes again",async()=>{
 const b=await loadBoard(A);
 assert.equal(b.byId("current").textContent,"場次未開放");
 assert.equal(b.byId("board-session-nav").hidden,false);
 await b.refresh({multi:true,sessions:[{id:B,current:"B87",next:["B88"]},{id:A,current:"A19",next:["A20"]}]});
 assert.equal(b.byId("current").textContent,"A19");
 await b.refresh({multi:true,sessions:[{id:B,current:"B87",next:["B88"]}]});
 assert.equal(b.byId("current").textContent,"場次未開放");
 await b.refresh({multi:false});
 assert.equal(b.byId("current").textContent,"場次未開放");
 assert.deepEqual(b.calls.map(([n,p])=>[n,p.p_session_id]),Array(4).fill(["so_unit_public_board",A]));
 assert.doesNotMatch(b.byId("upcoming").children.map(x=>x.textContent).join(" "),/B88|F100/);
});
test("without a pinned session the ordinary store queue remains available",async()=>{
 const b=await loadBoard(null);
 assert.equal(b.byId("current").textContent,"F99");
 assert.deepEqual(b.calls.map(([n])=>n),["so_unit_public_board","so_public_board"]);
});
