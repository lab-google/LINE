import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from '../../../.github/frontend/node_modules/playwright/index.mjs';

const root=path.resolve(process.env.SAAS_ROOT||fileURLToPath(new URL('../../saas/',import.meta.url))),origin='https://directory-fixture.invalid';
const screenshots=process.env.SCREENSHOT_DIR;
if(screenshots)await mkdir(screenshots,{recursive:true});
const cdn='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{})});
const cases=['shrunk-to-first','shrunk-to-second','temporarily-failed','stale-recovery','became-empty','category-fallback'];
const failures=[];
const shop={slug:'fixture-hub',name:'QA 多服務店',category:'餐飲',address:'台北市測試地址',description:'全為虛構',
 modules:{reservation:true,queue:true,calling:true,pickup:true},oa_mode:'PLATFORM',popularity_rank:1};
const upcoming=await readFile(path.join(root,'directory.html'),'utf8');
const entry=/assets\/directory\/main(?:-[a-zA-Z0-9]+)?\.js/;
const listing=upcoming.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>entry.test(tag)?tag:'');
assert.match(listing,entry);
try{
 for(const [width,height] of [[390,844],[1366,768]])for(const scenario of cases){
  const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});
  try{
   const page=await ctx.newPage(),errors=[];page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.message));
   await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.href===cdn)return r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:`
      const store=${JSON.stringify(shop)};
      const scenario=new URLSearchParams(location.search).get('fixture');
      let count=0;
      const results=(page,total,label)=>({data:{items:label?[{...store,name:label}]:[],total,page,page_size:50}});
      export const createClient=()=>({rpc:async(name,args={})=>{
       if(['so_public_directory','so_public_popular_stores'].includes(name))return {data:[store]};
       if(name!=='so_public_store_search')throw Error('unexpected public fixture RPC '+name);
       window.qaCalls??=[];window.qaCalls.push({...args});
       const page=args.p_page;
       if(args.p_query==='新條件')return results(1,1,'新條件門市');
       if(scenario==='category-fallback'){
        if(args.p_query==='餐飲')return results(page,0);
        if(args.p_category==='餐飲'){
         const categoryCalls=window.qaCalls.filter(c=>c.p_category==='餐飲').length;
         if(categoryCalls===1)return results(1,51,'原第一頁門市');
         if(categoryCalls===2)return results(2,1);
         if(categoryCalls===3)return results(1,1,'最新分類門市');
        }
       }
       count++;
       if(count===1)return results(1,scenario==='shrunk-to-second'?101:51,'原第一頁門市');
       if(scenario==='shrunk-to-second'){
        if(count===2)return results(2,101,'原第二頁門市');
        if(count===3)return results(3,51);
        if(count===4)return results(2,51,'最新第二頁門市');
       }else if(scenario==='temporarily-failed'){
        if(count===2)return {error:{message:'fixture search unavailable'}};
        if(count===3)return results(2,51,'重試第二頁門市');
       }else if(scenario==='became-empty'){
        if(count===2)return results(2,0);
       }else{
        if(count===2)return results(2,1);
        if(count===3&&scenario==='stale-recovery')return new Promise(resolve=>window.finishStale=()=>resolve(results(1,1,'舊回覆門市')));
        if(count===3)return results(1,1,'最新第一頁門市');
       }
       throw Error('Unexpected directory request '+JSON.stringify(args));
      }});`});
    if(u.pathname==='/functions/v1/line-bridge')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{}'});
    if(u.origin!==origin)return r.abort();
    if(u.pathname==='/directory.html')return r.fulfill({contentType:'text/html',body:listing});
    if(u.searchParams.get('merchant')===shop.slug&&['/','/index.html','/board.html'].includes(u.pathname))
      return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Mock destination</title>'});
    const file=path.resolve(root,'.'+u.pathname);
    if(!file.startsWith(root))return r.abort();
    const types={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
    try{return await r.fulfill({contentType:types[path.extname(file)]||'application/octet-stream',body:await readFile(file)})}catch{return r.abort()}
   });
   const query=scenario==='category-fallback'?'餐飲':'虛構門市';
   await page.goto(origin+'/directory.html?mode=search&q='+encodeURIComponent(query)+'&service='+encodeURIComponent('點餐')+'&fixture='+scenario);
   const card=name=>page.locator('#results .merchant-card').filter({hasText:name});
   const next=page.locator('#page-next');
   await card('原第一頁門市').waitFor();
   await next.click();
   let expectedPages=[1,2],expectedQueries=[query,query];
   if(scenario==='category-fallback'){
    await card('最新分類門市').waitFor();
    expectedPages=[1,1,2,2,1];expectedQueries=[query,null,query,null,null];
   }else if(scenario==='shrunk-to-second'){
    await card('原第二頁門市').waitFor();
    await next.click();
    await card('最新第二頁門市').waitFor();
    assert.equal(await page.locator('#page-label').innerText(),'第 2 / 2 頁');
    assert.equal(await next.isDisabled(),true);
    assert.equal(await page.locator('#page-prev').isEnabled(),true);
    expectedPages.push(3,2);expectedQueries.push(query,query);
   }else if(scenario==='temporarily-failed'){
    await page.getByText('搜尋暫時失敗',{exact:true}).waitFor();
    assert.equal(await page.getByText('找不到符合條件的店家',{exact:true}).count(),0);
    const retry=page.getByRole('button',{name:'重試搜尋'});
    await retry.click();
    await card('重試第二頁門市').waitFor();
    expectedPages.push(2);expectedQueries.push(query);
   }else if(scenario==='stale-recovery'){
    await page.waitForFunction(()=>typeof window.finishStale==='function');
    await page.locator('#keyword').fill('新條件');
    await card('新條件門市').waitFor();
    await page.evaluate(()=>window.finishStale());
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await card('舊回覆門市').count(),0);
    assert.equal(await card('新條件門市').count(),1);
    expectedPages.push(1,1);expectedQueries.push(query,'新條件');
   }else if(scenario==='became-empty'){
    await page.getByText('找不到符合條件的店家',{exact:true}).waitFor();
    assert.equal(await page.locator('#page-label').textContent(),'第 1 / 1 頁');
    assert.equal(await page.locator('#result-count').textContent(),'0 個結果');
   }else{
    await card('最新第一頁門市').waitFor();
    assert.equal(await page.locator('#result-count').innerText(),'1 個結果');
    assert.equal(await page.locator('#page-label').textContent(),'第 1 / 1 頁');
    expectedPages.push(1);expectedQueries.push(query);
   }
   const calls=await page.evaluate(()=>window.qaCalls);
   assert.deepEqual(calls.map(x=>x.p_page),expectedPages);
   assert.deepEqual(calls.map(x=>x.p_query),expectedQueries);
   assert.ok(calls.every(x=>x.p_service==='點餐'&&x.p_sort==='popular'&&x.p_area==='全部'));
   assert.deepEqual(calls.map(x=>x.p_category),expectedQueries.map(q=>q===null?'餐飲':'全部'));
   assert.deepEqual(errors,[]);
   if(screenshots)await page.screenshot({path:path.join(screenshots,width+'-'+scenario+'.png'),fullPage:true});
   console.log(width+'x'+height+' '+scenario+' PASS '+expectedPages.join('→'));
  }catch(e){failures.push(e);console.error(width+'x'+height+' '+scenario+' FAIL:',e.message)}
  finally{await ctx.close()}
 }
}finally{await browser.close()}
if(failures.length)process.exitCode=1;
