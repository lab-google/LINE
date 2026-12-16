import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {test} from "node:test";
const src=readFileSync(new URL("../saas/app/actions/account-platform.js",import.meta.url),"utf8").replace(/^import .*;$/gm,"").replace(/^export /gm,"");
const A="https://example.invalid/booking/?merchant=demo-a&tab=booking",B="https://example.invalid/booking/board.html?merchant=demo-b";
function fixture(){
 const window={}, overlays=[], scripts=[], drawn=[], error=[];
 function node(){return {style:{},handlers:{},children:[],addEventListener(k,fn){this.handlers[k]=fn},setAttribute(){},append(...items){this.children.push(...items)},focus(){},remove(){const index=overlays.indexOf(this);if(index>=0)overlays.splice(index,1)}}}
 const document={body:{append:x=>overlays.push(x)},head:{append:s=>scripts.push(s)},createElement:node,getElementById:id=>overlays.find(x=>x.id===id)};
 const route={slug:"demo-a",view:"staff"},auth={session:{user:{id:"qa-owner"}}};
 const run=new Function("window","document","routeState","authState","showActionFeedback",src+"\nreturn handleAccountPlatform;")(window,document,route,auth,m=>error.push(m));
 const open=(url,b={dataset:{url},isConnected:true})=>run(null,b,"show-service-qr","");
 function resolve(){
   window.QRCode=class {static CorrectLevel={M:1};constructor(el,options){drawn.push(options.text)}};
   scripts.slice().reverse().forEach(x=>x.onload());
 }
 return {open,route,auth,overlays,scripts,drawn,error,resolve};
}
test("rapid service switch loads module once and only the latest QR survives",async()=>{
 const f=fixture(),first=f.open(A);const second=f.open(B);f.resolve();await Promise.all([first,second]);
 assert.equal(f.scripts.length,1);assert.equal(f.overlays.length,1);assert.deepEqual(f.drawn,[B]);
});
test("old store response cannot reopen a QR in another store",async()=>{
 const f=fixture(),pending=f.open(A);f.route.slug="demo-b";f.resolve();await pending;
 assert.equal(f.overlays.length,0);assert.deepEqual(f.drawn,[]);
 await f.open(B);assert.equal(f.overlays.length,1);assert.deepEqual(f.drawn,[B]);
});
test("sign out or detached opener suppress stale QR",async()=>{
 for(const off of ["auth","detached"]){
  const f=fixture(),b={dataset:{url:A},isConnected:true},pending=f.open(A,b);
  if(off==="auth")f.auth.session=null;else b.isConnected=false;
  f.resolve();await pending;assert.deepEqual(f.drawn,[]);
 }
});
test("failed lazy load can be retried",async()=>{
 const f=fixture(),pending=f.open(A);f.scripts[0].onerror();await pending;assert.equal(f.error.length,1);
 const retry=f.open(A);f.resolve();await retry;assert.deepEqual(f.drawn,[A]);assert.equal(f.overlays.length,1);
});

test("QR dialogue keeps keyboard focus and restores its own opener on Escape",async()=>{
 const f=fixture();let restored=0;
 const p=f.open(A,{dataset:{url:A},isConnected:true,focus:()=>restored++});f.resolve();await p;
 const [overlay]=f.overlays,[panel]=overlay.children;
 const event=(key,shiftKey=false)=>({key,shiftKey,blocked:false,preventDefault(){this.blocked=true},stopPropagation(){}});
 for(const backwards of [false,true]){
  const tab=event("Tab",backwards);panel.handlers.keydown(tab);assert.equal(tab.blocked,true);
 }
 const esc=event("Escape");panel.handlers.keydown(esc);
 assert.equal(esc.blocked,true);assert.equal(f.overlays.length,0);assert.equal(restored,1);
});
test("closing a QR from a stale shop will not refocus its opener",async()=>{
 const f=fixture();let restored=0;
 const p=f.open(A,{dataset:{url:A},isConnected:true,focus:()=>restored++});f.resolve();await p;
 const [overlay]=f.overlays,[panel]=overlay.children;
 f.route.slug="demo-b";panel.children.at(-1).handlers.click();
 assert.equal(f.overlays.length,0);assert.equal(restored,0);
});
