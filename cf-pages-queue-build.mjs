// Build Queue Monster's Cloudflare Pages static origin from the existing released snapshot.
// This file lives in the gh-pages root. GitHub Actions only replaces queue-prod/, so it persists.
// No Pages Functions, Workers or server-side runtime is used.
import fs from 'node:fs';
import path from 'node:path';

const source = process.cwd();
if (path.basename(source) !== 'queue-prod') {
  throw new Error('Build must run inside queue-prod/');
}
const output = path.join(source, 'dist');
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });

const SITE = 'https://queue.monsterport.com';
const legacyBases = [
  'https://lab-google.github.io/LINE/queue-prod',
  'https://lab-google.github.io/LINE/booking',
  'https://lab-google.github.io/LINE/saas',
  'https://hub-google.github.io/LINE/queue-prod',
  'https://hub-google.github.io/LINE/booking',
  'https://hub-google.github.io/LINE/saas',
];
const textExtensions = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.xml', '.svg', '.txt']);
function rewrite(text) {
  for (const base of legacyBases) {
    text = text.replaceAll(base + '/home.html', SITE + '/');
    text = text.replaceAll(base + '/', SITE + '/');
    text = text.replaceAll(base, SITE);
  }
  return text;
}
function copy(src, dest) {
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (src === source && entry.name === 'dist') continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(to, { recursive: true });
      copy(from, to);
    } else if (entry.isFile()) {
      if (textExtensions.has(path.extname(entry.name))) {
        let text = rewrite(fs.readFileSync(from, 'utf8'));
        if (entry.name.endsWith('.html')) {
          text = text.replaceAll('href="./home.html"', 'href="/"');
          text = text.replaceAll("href='./home.html'", "href='/'");
        }
        fs.writeFileSync(to, text, 'utf8');
      } else {
        fs.copyFileSync(from, to);
      }
    }
  }
}
copy(source, output);

const app = path.join(output, 'index.html');
const home = path.join(output, 'home.html');
if (!fs.existsSync(app) || !fs.existsSync(home)) {
  throw new Error('Missing production index.html or home.html');
}
const applicationHTML = fs.readFileSync(app, 'utf8');
const marketingHTML = fs.readFileSync(home, 'utf8');

// Previously, a Cloudflare reverse-proxy Worker chose home.html for the bare root
// and index.html for /?view=... . Pages is static, so the browser does this selection.
// Query-route visitors get the application document; history restores their canonical URL.
const routeKeys = [
  'view', 'merchant', 'tab', 'site_login', 'site_return', 'liff.state',
  'code', 'state', 'access_token', 'ticket', 'manage', 'recover', 'kind',
  'item', 'mode', 'entry', 'staff_invite'
];
const routeGuard = '<script id="queue-pages-router">(function(){' +
  'var p=new URLSearchParams(location.search);' +
  'var keys=' + JSON.stringify(routeKeys) + ';' +
  'var useApp=Array.from(p.keys()).some(function(k){return keys.includes(k)||k.indexOf("liff.")===0;});' +
  'if(useApp){location.replace("/app.html"+location.search+location.hash);}' +
  '})();</script>';
const restoreUrl = '<script id="queue-pages-restore-url">(function(){' +
  'if(location.pathname==="/app.html" && location.search){' +
  'history.replaceState(history.state,"","/"+location.search+location.hash);}' +
  '})();</script>';
if (!/<head[^>]*>/i.test(marketingHTML) || !/<head[^>]*>/i.test(applicationHTML)) {
  throw new Error('Cannot locate HTML head for static routing');
}
fs.writeFileSync(app, marketingHTML.replace(/<head([^>]*)>/i, '<head$1>' + routeGuard));
fs.writeFileSync(path.join(output, 'app.html'),
  applicationHTML.replace(/<head([^>]*)>/i, '<head$1>' + restoreUrl));


// SEO is finalized here, at the production-only origin, not on the test site.
// Cloudflare Pages serves extensionless HTML URLs. Include only public pages.
const publicPages = ['home', 'pro', 'for-merchants', 'for-customers', 'demo', 'directory', 'merchant-center', 'privacy', 'terms', 'video'];
const canonicalUrl = (name) => SITE + (name === 'home' || name === 'index' ? '/' : '/' + name);
const publishedPages = publicPages.filter(name => {
  const file = path.join(output, name + '.html');
  if (!fs.existsSync(file)) return false;
  const html = fs.readFileSync(file, 'utf8');
  return !/<meta\b[^>]*\bname=["']robots["'][^>]*\bnoindex\b/i.test(html)
    && !/<meta\b[^>]*\bhttp-equiv=["']refresh["']/i.test(html);
});
function setCanonical(html, url) {
  html = html.replace(/<link\b[^>]*\brel=["']canonical["'][^>]*>\s*/gi, '');
  html = html.replace(/<meta\b[^>]*\bproperty=["']og:url["'][^>]*>\s*/gi, '');
  return html.replace(/<\/head>/i, '<link rel="canonical" href="' + url + '">\n<meta property="og:url" content="' + url + '">\n</head>');
}
for (const name of [...publishedPages, 'index']) {
  const file = path.join(output, name + '.html');
  let html = fs.readFileSync(file, 'utf8');
  html = setCanonical(html, canonicalUrl(name));
  // Keep public navigation and schema identifiers aligned with the sitemap.
  // Leave app routes and query parameters alone.
  for (const page of publishedPages) {
    const target = canonicalUrl(page);
    html = html.replaceAll(SITE + '/' + page + '.html', target)
      .replaceAll('href="./' + page + '.html"', 'href="' + target.slice(SITE.length) + '"')
      .replaceAll('href="./' + page + '.html#', 'href="' + target.slice(SITE.length) + '#');
  }
  if (name === 'home' || name === 'index') {
    html = html.replace(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi, (tag, raw) => {
      const schema = JSON.parse(raw);
      for (const item of schema['@graph'] || [schema]) {
        if (['WebSite','Organization','WebApplication','SoftwareApplication'].includes(item['@type'])) {
          item.name = '候位怪獸';
          item.url = SITE + '/';
          item.alternateName = ['Queue Monster'];
        }
      }
      return '<script type="application/ld+json">' + JSON.stringify(schema, null, 2).replace(/</g,'\\u003c') + '</script>';
    });
    html = html.replace(/<title>[\s\S]*?<\/title>/i, '<title>候位怪獸｜LINE 排隊叫號、線上預約、線上點餐系統</title>');
    html = html.replace(/<meta property="og:title" content="[^"]*">/i, '<meta property="og:title" content="候位怪獸｜LINE 排隊叫號、線上預約、線上點餐系統">');
    html = html.replace(/<meta name="twitter:title" content="[^"]*">/i, '<meta name="twitter:title" content="候位怪獸｜LINE 排隊叫號、線上預約、線上點餐系統">');
  }
  fs.writeFileSync(file, html, 'utf8');
}
// Account and operational screens remain reachable, but should not be indexed.
for (const name of ['app','template','my-records','merchant-register','platform-login','password-reset','board','pickup-board','queue-preview','merchant','customer','offline']) {
  const file = path.join(output, name + '.html');
  if (!fs.existsSync(file)) continue;
  let html = fs.readFileSync(file, 'utf8');
  html = html.replace(/<meta\b[^>]*\bname=["']robots["'][^>]*>\s*/gi, '');
  fs.writeFileSync(file, html.replace(/<\/head>/i, '<meta name="robots" content="noindex,follow">\n</head>'), 'utf8');
}

/* Public, production-only guides: distinct real workflows, no sign-in or JS required. */
const guideData = [
  [
    "line-queue-system",
    "LINE 排隊叫號系統",
    "店家透過候位怪獸管理線上取號、現場候位、叫號及顧客進度，不必讓每位顧客一直站在櫃檯前。",
    "店家先啟用候位與叫號，設定營業時間及服務窗口，將門市取號連結或 QR Code 放在櫃檯；顧客取號後查看自己的進度。店員從叫號管理處理下一位、指定叫號、過號及恢復。",
    "現場看板可全螢幕顯示號碼；顧客可在手機查看進度。LINE 通知須依店家的授權與通知設定開啟，不保證每則通知都能送達。",
    "repair"
  ],
  [
    "restaurant-queue-system",
    "餐廳候位與排隊系統",
    "餐廳、火鍋店及小吃店可用候位怪獸讓客人依店家規則登記候位，並查看前方組數及目前叫號進度。",
    "開啟門市候位功能，設定營業排程及服務規則，提供取號入口。尖峰時由店員處理叫號、到場及過號，避免口頭重複詢問。若有預約服務，可另外設定時段及名額。",
    "候位不等於保證入座時間；實際進度以店家的叫號及現場安排為準。",
    "repair"
  ],
  [
    "clinic-queue-system",
    "診所預約與叫號系統",
    "候位怪獸支援診所依不同診間或服務場次設定預約與取號，讓候位進度按場次管理。",
    "店家建立診間與服務時段，設定預約名額。顧客選擇適合的場次；到店後由店員報到及管理候位。各診間的叫號看板可以分別呈現進度。",
    "本系統用於預約、候位與門市服務管理，不是電子病歷、醫療診斷或急診分流系統；看板應避免呈現不必要的個資。",
    "clinic"
  ],
  [
    "online-order-pickup",
    "早餐店線上點餐與預約取餐",
    "候位怪獸讓早餐店及外帶餐飲提供線上點餐、指定取餐時段及取餐進度查詢。",
    "店家建立菜單、價格及規格，設定可取餐時間與容量。顧客選擇品項及取餐時間並確認訂單；店員在接單後依製作、待取、取走等狀態處理。",
    "可搭配取餐看板讓顧客查看進度；實際供應品項、付款方式、取消及取餐時間依店家設定與確認結果。",
    "breakfast"
  ],
  [
    "salon-booking-system",
    "美髮美容線上預約系統",
    "美髮、美甲及美容店家可用候位怪獸管理預約日期、服務人員、時段及名額。",
    "店家先建立服務項目及服務人員，設定營業時間、服務長度及休息時段。顧客選擇服務和可預約時段，確認資料後送出；店員可在預約管理查看並處理報到。",
    "顧客是否能改期、取消或選擇特定人員，以店家的服務與預約設定為準。",
    "salon"
  ],
  [
    "about-queue-monster",
    "候位怪獸（Queue Monster）是什麼？",
    "候位怪獸是 MonsterPort 的門市營運工具，提供 LINE 線上預約、候位取號、叫號看板、線上點餐及預約取餐。",
    "店家可從官方網站建立帳號、設定門市及營業規則，再將公開服務連結提供給顧客。顧客可使用門市提供的入口預約、取號、點餐及查看進度；網站另提供使用模擬資料的操作體驗。",
    "候位怪獸為獨立服務，非 LINE 官方產品。功能依店家設定及 LINE 授權而定，正式網址為 https://queue.monsterport.com/。",
    ""
  ]
];
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const guideLinks = guideData.map(([slug,title]) => '<li><a href="/'+slug+'">'+escapeHtml(title)+'</a></li>').join('');
for (const [slug,title,description,steps,limits,scene] of guideData) {
  const url = SITE + '/' + slug;
  const demo = scene ? '/demo.html?scene='+scene+'&role=merchant' : '/demo.html?role=merchant';
  const pageTitle = title + '｜候位怪獸';
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {'@type':'WebPage','name':pageTitle,'description':description,'url':url,'inLanguage':'zh-Hant-TW','isPartOf':{'@id':SITE+'/#website'}},
      {'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':1,'name':'候位怪獸','item':SITE+'/'},{'@type':'ListItem','position':2,'name':title,'item':url}]}
    ]
  };
  const html = '<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#462B52">'+
    '<title>'+escapeHtml(pageTitle)+'</title><meta name="description" content="'+escapeHtml(description)+'"><meta name="robots" content="index,follow">'+
    '<link rel="canonical" href="'+url+'"><link rel="icon" type="image/svg+xml" href="/monster-mascot.svg"><link rel="icon" type="image/png" sizes="192x192" href="/pwa-icon-192.png"><link rel="apple-touch-icon" href="/pwa-icon-192.png"><meta property="og:site_name" content="候位怪獸"><meta property="og:locale" content="zh_TW"><meta property="og:type" content="website"><meta property="og:title" content="'+escapeHtml(pageTitle)+'"><meta property="og:description" content="'+escapeHtml(description)+'"><meta property="og:url" content="'+url+'"><meta property="og:image" content="'+SITE+'/assets/videos/intro-og.jpg"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="'+escapeHtml(pageTitle)+'"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="'+escapeHtml(pageTitle)+'"><meta name="twitter:description" content="'+escapeHtml(description)+'"><meta name="twitter:image" content="'+SITE+'/assets/videos/intro-og.jpg">'+
    '<script type="application/ld+json">'+JSON.stringify(schema).replace(/</g,'\\u003c')+'</script>'+
    '<style>*,*::before,*::after{box-sizing:border-box}body{margin:0;background:#faf7fc;color:#28222d;font:16px/1.8 system-ui,sans-serif}header,main,footer{max-width:840px;margin:auto;padding:20px}header{display:flex;align-items:center;gap:12px;border-bottom:1px solid #ddd3e5}header img{width:40px;height:40px}a{color:#583069}h1{line-height:1.35;font-size:clamp(28px,5vw,40px)}h2{font-size:22px;margin-top:28px}.cta{display:inline-block;background:#462b52;color:white;padding:10px 18px;border-radius:10px;text-decoration:none}nav ul{padding-left:22px}footer{border-top:1px solid #ddd3e5;font-size:14px}</style></head>'+
    '<body><header><img src="/monster-mascot.svg" alt=""><a href="/"><strong>候位怪獸 Queue Monster</strong></a></header><main><h1>'+escapeHtml(title)+'</h1><p>'+escapeHtml(description)+'</p><h2>如何使用？</h2><p>'+escapeHtml(steps)+'</p><h2>使用前要注意什麼？</h2><p>'+escapeHtml(limits)+'</p><p><a class="cta" href="'+escapeHtml(demo)+'">體驗實際功能（模擬資料）</a>　<a href="/merchant-center.html">查看操作教學</a></p><nav aria-label="功能與應用指南"><h2>其他功能與應用</h2><ul>'+guideLinks+'</ul></nav></main><footer><a href="/">候位怪獸官方首頁</a> · <a href="/privacy.html">隱私權</a> · <a href="/terms.html">服務條款</a> · <a href="https://monsterport.com/">MonsterPort</a></footer></body></html>';
  if (fs.existsSync(path.join(output, slug+'.html'))) throw new Error('Guide path collision: '+slug);
  fs.writeFileSync(path.join(output, slug+'.html'), html, 'utf8');
  publishedPages.push(slug);
}
for (const name of ['index','home']) {
  const file = path.join(output,name+'.html');
  const html = fs.readFileSync(file,'utf8');
  if (!/<\/main>/i.test(html)) throw new Error('Missing homepage main');
  const links = '<nav aria-label="候位怪獸功能與產業指南" style="max-width:1100px;margin:32px auto;padding:16px 20px"><h2>候位怪獸功能與產業指南</h2><ul style="display:flex;flex-wrap:wrap;gap:10px 24px;padding-left:20px">'+guideLinks+'<li><a href="/video">候位怪獸介紹影片</a></li><li><a href="/pro">候位怪獸 Pro 方案</a></li></ul></nav>';
  fs.writeFileSync(file,html.replace(/<\/main>/i,links+'</main>'),'utf8');
}

const homepage = fs.readFileSync(app, 'utf8');
const schemas = [...homepage.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)]
  .flatMap(match => { const data = JSON.parse(match[1]); return data['@graph'] || [data]; });
const websites = schemas.filter(item => item['@type'] === 'WebSite');
if (websites.length !== 1 || websites[0].name !== '候位怪獸' ||
    websites[0].url !== SITE + '/' || websites[0]['@id'] !== SITE + '/#website') {
  throw new Error('Invalid production WebSite name or canonical URL');
}
const robots = 'User-agent: *\nAllow: /\nSitemap: ' + SITE + '/sitemap.xml\n';
fs.writeFileSync(path.join(output, 'robots.txt'), robots);
const lastmod = new Date().toISOString().slice(0, 10);
const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  publishedPages.map(name => '  <url><loc>' + canonicalUrl(name) + '</loc><lastmod>' + lastmod + '</lastmod></url>').join('\n') + '\n</urlset>\n';
fs.writeFileSync(path.join(output, 'sitemap.xml'), sitemap);
for (const name of publishedPages) {
  const file = path.join(output, name+'.html');
  const html = fs.readFileSync(file,'utf8');
  if (!html.includes('rel="canonical" href="'+canonicalUrl(name)+'"') || /<meta\b[^>]*name=["']robots["'][^>]*\bnoindex\b/i.test(html) || /<meta\b[^>]*http-equiv=["']refresh["']/i.test(html)) throw new Error('Non-indexable sitemap URL: '+name);
}
if (!sitemap.includes('<loc>' + SITE + '/</loc>') || !fs.readFileSync(app, 'utf8').includes('rel="canonical" href="' + SITE + '/"')) {
  throw new Error('Missing production homepage SEO');
}

// Previously issued PWA cache names must not survive a new hosting strategy.
const sw = path.join(output, 'pwa-sw.js');
if (fs.existsSync(sw)) {
  let content = fs.readFileSync(sw, 'utf8');
  content = content.replace(/(const CACHE_NAME=CACHE_PREFIX\+)"([^"]+)"/,
    '$1"$2-cf-pages-v1"');
  fs.writeFileSync(sw, content);
}
// The platform OA basic ID was verified via the deployed LINE Messaging API
// bot info: @555wfhod. Cloudflare Pages performs one HTTP 302 straight to LINE.
// No LIFF, no intermediate website, no Worker, no database read per visitor.
// This intentionally does not send a source-specific follow greeting: LINE's
// ordinary follow webhook does not contain the add-friend URL/referrer.
const lineTarget = 'https://line.me/R/ti/p/%40555wfhod';
fs.rmSync(path.join(output, 'feedback.html'), { force: true });
fs.writeFileSync(path.join(output, '_redirects'), [
  '/home.html / 301',
  '/home / 301',
  '/feedback ' + lineTarget + ' 302',
  '/feedback.html ' + lineTarget + ' 302',
  '/line-group ' + lineTarget + ' 302',
  '',
].join('\n'));
console.log('QueueMonster feedback: one-hop static redirect to verified OA @555wfhod.');
fs.writeFileSync(path.join(output, '_headers'),
  '/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n' +
  '/*.html\n  Cache-Control: no-cache\n' +
  '/release.json\n  Cache-Control: no-store\n' +
  '/pwa-sw.js\n  Cache-Control: no-cache\n' +
  '/\n  Cache-Control: no-cache\n' +
  'https://monsterport-queue.pages.dev/*\n  X-Robots-Tag: noindex\n' +
  'https://*.monsterport-queue.pages.dev/*\n  X-Robots-Tag: noindex\n');
for (const p of ['index.html', 'app.html', 'release.json', 'site-auth.js', 'pwa-sw.js', 'assets']) {
  if (!fs.existsSync(path.join(output, p))) throw new Error('Missing expected Pages asset ' + p);
}
console.log('Cloudflare Pages static origin ready: ' + output +
  '; no Worker; root=marketing; query root=application.');
