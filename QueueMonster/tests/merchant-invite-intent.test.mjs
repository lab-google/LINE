import {readFileSync} from "node:fs";import {test} from "node:test";import assert from "node:assert/strict";
const src=readFileSync(new URL("../saas/assets/merchant-register/main.js",import.meta.url),"utf8");
const chunks=[src.slice(src.indexOf("const returnToLogin"),src.indexOf("\nconst returnToReset")),
 src.slice(src.indexOf("async function prepare"),src.indexOf('$("login-form").onsubmit')),
 src.slice(src.indexOf('$("email-link-login").onclick'),src.indexOf('$("forgot-pass").onclick'))].join("\n");
const requested="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222";
function node(){return {children:[],append(...x){this.children.push(...x)},prepend(...x){this.children.unshift(...x)},replaceChildren(){this.children=[]},addEventListener(k,f){this[k]=f},classList:{toggle(){}},querySelector(){return node()}};}
async function fixture({invited=true,include=false}={}){
 const ws=node(),get=(id)=>elements[id]??=node(),elements={workspace:ws,"login-email":{value:"qa@example.invalid"}};
 const context={memberships:[{slug:"current-shop",name:"目前店家",role:"STAFF",member_count:1}],invitations:[{id:other,tenant:"其他店家",role:"STAFF",slug:"other-shop"},...(include?[{id:requested,tenant:"指定店家",role:"STAFF",slug:"target-shop"}]:[])]};
 const calls=[],routes=[];let action;
 const args={active:"login",invited,invitedId:requested,document:{createElement:node,querySelector:node},$ :get,location:{href:"https://example.invalid/booking/merchant-register.html",assign:x=>routes.push(x)},showAuth:()=>{},hasEmailCredential:()=>true,needsInitialPassword:()=>false,
 rpc:async (name,params)=>{if(name==="so_my_context")return context;calls.push([name,params]);return {accepted:true};},
 sb:{auth:{getSession:async()=>({data:{session:{}}}),getUser:async()=>({data:{user:{}}}),signInWithOtp:async({options})=>{calls.push(["otp",options]);return {};}}},
 execute:(fn)=>action=fn(),msg(){}};
 const prep=new Function(...Object.keys(args),chunks+"\nreturn prepare;")(...Object.values(args));
 await prep();const flatten=n=>[n,...n.children.flatMap(flatten)];
 return {ws,calls,routes,list:()=>flatten(ws),clickOtp:async()=>{get("email-link-login").onclick();await action;},finish:async()=>await action};
}
test("wrong account with another membership cannot accept an unrelated invite via this link",async()=>{
 const f=await fixture();assert.ok(f.list().some(x=>x.textContent?.includes("不是受邀信箱")));
 assert.equal(f.list().filter(x=>x.textContent==="接受企業邀請").length,0);assert.ok(f.list().some(x=>x.textContent==="查看這個帳號的其他邀請"));
 assert.deepEqual(f.calls,[]);
});
test("direct link accepts only its target; regular login still lists other available invitations",async()=>{
 const f=await fixture({include:true});const accepts=f.list().filter(x=>x.textContent==="接受企業邀請");assert.equal(accepts.length,1);
 accepts[0].click();await f.finish();assert.deepEqual(f.calls,[["so_accept_invite",{p_invite_id:requested}]]);
 assert.deepEqual(f.routes,["./?view=staff&merchant=target-shop"]);
 const regular=await fixture({invited:false,include:true});assert.equal(regular.list().filter(x=>x.textContent==="接受企業邀請").length,2);
});
test("email-link login retains intended invite across redirect without creating an account",async()=>{
 const f=await fixture();await f.clickOtp();const [_,options]=f.calls[0];assert.equal(options.shouldCreateUser,false);
 assert.equal(new URL(options.emailRedirectTo).searchParams.get("staff_invite"),requested);
 const regular=await fixture({invited:false});await regular.clickOtp();assert.equal(new URL(regular.calls[0][1].emailRedirectTo).searchParams.get("from"),"queue-monster");
});
