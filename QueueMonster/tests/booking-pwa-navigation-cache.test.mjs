import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";
import {test} from "node:test";
const worker=readFileSync(new URL("../saas/pwa-sw.js",import.meta.url),"utf8");
const scope="https://example.invalid/booking/";
function setup(connected){
 const handles={},calls=[];
 runInNewContext(worker,{
  self:{location:{origin:new URL(scope).origin},registration:{scope},addEventListener:(k,fn)=>handles[k]=fn}, URL, Response,
  fetch:async(request,options)=>{calls.push(request.url);if(options?.cache!=="no-store")return "STALE_PERSONAL_FIXTURE";if(connected)return "CURRENT";throw Error("Offline");},
  caches:{open:async()=>({match:async r=>r==="./offline.html"?"GENERIC_OFFLINE":r.url?.endsWith("booking-theme.css")?"STATIC_CSS":null})}
 });
 return {calls,render:(path,mode="navigate")=>{let output;handles.fetch({request:{method:"GET",mode,url:new URL(path,scope).href},respondWith:r=>output=r});return output;}};
}
test("failed app, account and callback navigations show only the generic shell, even if browser HTTP cache has a stale response",async()=>{
 const w=setup(false);
 for(const path of ["my-records.html","?view=customer&merchant=qa&tab=mine","?code=synthetic-callback"])assert.equal(await w.render(path),"GENERIC_OFFLINE");
 assert.equal(w.calls.length,3);
});
test("connected app navigation comes from the network; static shell stays cacheable and API and external fetches are not intercepted",async()=>{
 const w=setup(true);
 assert.equal(await w.render("my-records.html"),"CURRENT");
 assert.equal(await w.render("booking-theme.css","cors"),"STATIC_CSS");
 assert.equal(w.render("api","cors"),undefined);
 assert.equal(w.render("https://outside.invalid/"),undefined);
 assert.equal(w.calls.length,1);
});
