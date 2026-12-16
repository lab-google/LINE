import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
const src=readFileSync(new URL("../saas/app/actions/queue-settings.js",import.meta.url),"utf8");
const block=src.slice(src.indexOf('  if(a==="announcement-save"){'),src.indexOf('  if(a==="announcement-toggle"){'));
const run=Object.getPrototypeOf(async()=>{}).constructor("a","b","routeState","authState","staffState","lineState","merchantBrandState","rpc","val","act",block);
function fixture(){
 const writes=[],errors=[],keys=[];
 let release, active=true;
 const waiting=new Promise(r=>release=r);
 const route={slug:"shop-a",view:"staff",$:id=>id==="announcement-active"?{checked:active}:{files:[{name:"sample.png",type:"image/png",size:6},{name:"sample2.png",type:"image/png",size:6}]}};
 const auth={session:{user:{id:"account-a"}}}, staff={announcementEditId:"first"};
 const bucket={async upload(key){keys.push(key);await waiting;return {data:{path:key}}},getPublicUrl:path=>({data:{publicUrl:"https://fixture.invalid/"+path}})};
 const doSave=()=>run("announcement-save",{isConnected:true},route,auth,staff,{supa:{storage:{from:()=>bucket}}},{},async(...a)=>writes.push(a),id=>id==="announcement-title"?"公告":"",async f=>{try{await f()}catch(e){errors.push(e.message)}});
 return {doSave,route,auth,staff,writes,keys,errors,release,hide:()=>active=false};
}
for(const [key,change] of [["shop",x=>x.route.slug="shop-b"],["account",x=>x.auth.session.user.id="account-b"],["draft",x=>x.staff.announcementEditId="second"]]){
 test("photo upload stops on "+key+" switch",async()=>{
  let x=fixture();let p=x.doSave();change(x);x.release();await p;
  assert.equal(x.writes.length,0);assert.equal(x.keys.length,1);assert.match(x.errors[0],/已停止儲存/);
 });
}
test("same context stores the original form and both photos once",async()=>{
 let x=fixture();let p=x.doSave();x.hide();x.release();await p;
 assert.equal(x.keys.length,2);assert.equal(x.writes.length,1);
 assert.equal(x.writes[0][1].p_slug,"shop-a");assert.equal(x.writes[0][1].p_id,"first");
 assert.equal(x.writes[0][1].p_active,true);assert.equal(x.staff.announcementEditId,"");
});
