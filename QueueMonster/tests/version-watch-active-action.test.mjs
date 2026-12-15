import {readFileSync} from "node:fs";import assert from "node:assert/strict";import {test} from "node:test";
const data=readFileSync(new URL("../saas/app/data-loading.js",import.meta.url),"utf8");
const act=data.slice(data.indexOf("export async function act"),data.indexOf("export function checked")).replace(/^export /,"");
const watch=readFileSync(new URL("../saas/version-watch.js",import.meta.url),"utf8");
async function setup({holdPage=false}={}){
 const old="1".repeat(40),next="2".repeat(40),events=[],notices=[],reloads=[],checks=[],listeners={};
 let now=0,done,finishPage;const el=()=>({style:{},setAttribute(){},append(...children){this.children=children},addEventListener(k,f){this[k]=f;}});
 const doc={hidden:false,baseURI:"https://example.invalid/booking/",documentElement:{dataset:{}},querySelector:()=>({getAttribute:()=>old}),querySelectorAll:()=>[],addEventListener:(k,fn)=>listeners[k]=fn,dispatchEvent:e=>listeners[e.type]?.(e),createElement:el,body:{append:n=>notices.push(n)}};
 const args={Date:class extends Date{static now(){return now;}},document:doc,
 location:{href:doc.baseURI,search:"",replace:url=>reloads.push(url)},window:{addEventListener(){}},setInterval:fn=>checks.push(fn),setTimeout:()=>{},confirm:()=>true,
 fetch:async url=>url.pathname.endsWith("release.json")?{ok:true,json:async()=>({build:next})}:new Promise(resolve=>{
   finishPage=()=>resolve({ok:true,headers:{get:()=>"text/html"},text:async()=>'<meta name="line-saas-build" content="'+next+'">'});
   if(!holdPage)finishPage();}),feedbackState:{},showActionFeedback:m=>events.push(m),customerFacingError:e=>e.message,render(){},load:async()=>{}};
 const run=new Function(...Object.keys(args),act+"\n"+watch+"\nreturn act;")(...Object.values(args));
 return {doc,notices,reloads,events,checks,idle:(advance=25000)=>now+=advance,run:()=>run(()=>new Promise(resolve=>done=resolve)),finish:()=>done("ok"),page:()=>finishPage()};
}
const tick=()=>new Promise(setImmediate);
test("active operation blocks automatic and manual reload until save settles",async()=>{
 const f=await setup(),wait=f.run();f.idle();f.checks[0]();await tick();
 const first=f.reloads.length;if(f.notices.length)f.notices[0].children[1].click();
 await tick();const second=f.reloads.length;f.finish();await wait;f.checks[1]();await tick();const after=f.reloads.length;f.idle(20000);f.checks[1]();await tick();
 assert.equal(first,0);assert.equal(second,0);assert.equal(after,0);assert.equal(f.reloads.length,1);assert.equal(f.doc.documentElement.dataset.lineSaasActionPending,undefined);
});
test("operation starting while HTML freshness check is in flight blocks a queued reload",async()=>{
 const f=await setup({holdPage:true});f.idle();f.checks[0]();await tick();
 const wait=f.run();f.page();await tick();const before=f.reloads.length;f.finish();await wait;
 assert.equal(before,0);
});
