import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';
const root=fileURLToPath(new URL('../../saas/',import.meta.url)),origin='https://merchant-fixture.invalid';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const failures=[];
try{
 for(const [width,height] of [[390,844],[1366,768]]){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block',acceptDownloads:true});
  try{
  const page=await ctx.newPage(), errors=[];page.setDefaultTimeout(6000);page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'export const createClient=()=>{throw Error("network client not permitted")}'});
   if(u.origin!==origin)return r.abort();
   const file=path.resolve(root,'.'+u.pathname);
   if(!file.startsWith(root))return r.abort();
   if(u.pathname==='/index.html'){
    const doc=await readFile(file,'utf8');return r.fulfill({contentType:'text/html',body:doc.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
   }
   const types={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
   try{return await r.fulfill({contentType:types[path.extname(file)]||'application/octet-stream',body:await readFile(file)})}catch{return r.abort()}
  });
  await page.goto(origin+'/index.html?view=staff&merchant=fixture-shop&tab=queue');
  await page.evaluate(async()=>{
   const mod=async name=>import('./app/'+name+'.js');
   for(const [file,fn] of [['route-state','initializeRouteState'],['service-units','initializeServiceUnits'],['shared-ui','initializeSharedUi'],['merchant-brand','initializeMerchantBrand'],['staff-list','initializeStaffView'],['staff-layout','initializeStaffLayout'],['click-actions','initializeClickActions'],['form-events','initializeFormEvents']])(await mod(file))[fn]();
   const {authState}=await mod('state/authState'),{staffState}=await mod('state/staffState'),{sharedUiState}=await mod('state/sharedUiState');
   const {routeState}=await mod('state/routeState'),{render}=await mod('staff-layout'),{canUndoStaffChange}=await mod('staff/undo-status');
   const slug='fixture-shop',account={id:'staff-a',email:'owner@example.invalid'};
   authState.session={user:account};authState.context={memberships:[{slug,role:'OWNER'}]};
   staffState.staff={role:'OWNER',tenant:{slug,name:'QA 測試門市',onboarding_complete:true,modules:{reservation:true,queue:true,calling:true}}};
   staffState.staffTab='queue';
   const original={kind:'ticket',id:'test-ticket',label:'QA-005',slug,day:routeState.day,before:'WAITING',after:'CALLED',
     operatorScope:JSON.stringify([slug,routeState.day,'queue','staff-a','OWNER'])};
   window.switchStaff=(user,role='OWNER')=>{authState.session={user:{...account,id:user}};staffState.staff.role=role;render();return canUndoStaffChange();};
   sharedUiState.lastStaffChange=original;render();
  });
  const undo=page.locator('#root').getByRole('button',{name:'還原上一步'});
  await undo.waitFor();
  assert.equal(await page.evaluate(()=>window.switchStaff('staff-b')),false,'same-store next operator must not inherit undo');
  assert.equal(await undo.count(),0);
  if(process.env.EVIDENCE_PREFIX)await page.screenshot({path:process.env.EVIDENCE_PREFIX+width+'.png',fullPage:true});
  assert.equal(await page.evaluate(()=>window.switchStaff('staff-a','MANAGER')),false,'changed role must not inherit undo');
  assert.equal(await page.evaluate(()=>window.switchStaff('staff-a')),true,'original operator retains same-view undo');
  await undo.waitFor();
  assert.equal(errors.length,0,errors.join('; '));
  console.log(width+'x'+height+' PASS');
  }catch(e){failures.push(e);console.error(width+'x'+height+' FAIL:',e.message)}
  finally{await ctx.close()}
 }
}finally{await browser.close()}
if(failures.length)process.exitCode=1;
