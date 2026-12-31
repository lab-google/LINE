import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFileSync(path.join(root, relative), "utf8");

const publicPages = [
  "home.html",
  "pro.html",
  "video.html",
  "merchant.html",
  "customer.html",
  "directory.html",
  "merchant-center.html",
  "privacy.html",
  "terms.html",
];

function parseJsonLd(html, filename) {
  const matches = [...html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  assert.ok(matches.length >= 1, `${filename} must contain at least one JSON-LD block`);
  return matches.map((m) => JSON.parse(m[1]));
}

test("all public pages have complete metadata, OG, Twitter, H1, PNG favicon, and valid JSON-LD", () => {
  for (const name of publicPages) {
    const html = read(`saas/${name}`);
    assert.match(html, /<title>[^<]*候位怪獸[^<]*<\/title>/, `${name} title must include 候位怪獸`);
    assert.match(html, /<meta\s+name="description"\s+content="[^"]{15,}"/, `${name} must have meta description`);
    assert.match(html, /<link\s+rel="canonical"\s+href="https:\/\//, `${name} must have absolute canonical URL`);
    assert.match(html, /<meta\s+property="og:site_name"\s+content="候位怪獸"/, `${name} must set og:site_name to 候位怪獸`);
    assert.match(html, /<meta\s+property="og:locale"\s+content="zh_TW"/, `${name} must set og:locale to zh_TW`);
    assert.match(html, /<meta\s+property="og:title"\s+content="[^"]+"/, `${name} must have og:title`);
    assert.match(html, /<meta\s+property="og:description"\s+content="[^"]+"/, `${name} must have og:description`);
    assert.match(html, /<meta\s+property="og:url"\s+content="https:\/\//, `${name} must have og:url`);
    assert.match(html, /<meta\s+property="og:image"\s+content="https:\/\/[^"]+intro-og\.jpg"/, `${name} must have 1200x630 og:image`);
    assert.match(html, /<meta\s+name="twitter:card"\s+content="summary_large_image"/, `${name} must have twitter:card`);
    assert.match(html, /<meta\s+name="twitter:title"\s+content="[^"]+"/, `${name} must have twitter:title`);
    assert.match(html, /<meta\s+name="twitter:description"\s+content="[^"]+"/, `${name} must have twitter:description`);
    assert.match(html, /<meta\s+name="twitter:image"\s+content="https:\/\/[^"]+intro-og\.jpg"/, `${name} must have twitter:image`);
    assert.match(html, /<link\s+rel="icon"\s+type="image\/png"\s+sizes="192x192"\s+href="\.\/pwa-icon-192\.png"/, `${name} must declare PNG favicon for Google Search`);
    assert.match(html, /<link\s+rel="apple-touch-icon"\s+href="\.\/pwa-icon-192\.png"/, `${name} must declare apple-touch-icon`);
    assert.match(html, /<h1[\s>]/i, `${name} must have an H1 heading`);
    assert.doesNotMatch(html, /Queuing Monster/i, `${name} must not contain Queuing Monster typo`);
    parseJsonLd(html, name);
  }
});

test("home.html structured data includes Organization, WebSite, WebApplication, FAQPage, and English alternateName", () => {
  const html = read("saas/home.html");
  const [ld] = parseJsonLd(html, "home.html");
  const graph = ld["@graph"] || [];
  const types = new Set(graph.map((node) => node["@type"]));
  for (const required of ["Organization", "WebSite", "WebApplication", "FAQPage"]) {
    assert.ok(types.has(required), `home.html JSON-LD missing ${required}`);
  }
  const org = graph.find((n) => n["@type"] === "Organization");
  assert.equal(org.name, "候位怪獸");
  for (const node of graph.filter(n => ["Organization", "WebSite", "WebApplication"].includes(n["@type"]))) {
    assert.deepEqual(node.alternateName, ["Queue Monster"]);
  }
  const faq = graph.find((n) => n["@type"] === "FAQPage");
  assert.ok(Array.isArray(faq.mainEntity) && faq.mainEntity.length >= 4);
});

test("video.html VideoObject JSON-LD includes required uploadDate and publisher", () => {
  const html = read("saas/video.html");
  const [ld] = parseJsonLd(html, "video.html");
  const graph = ld["@graph"] || [ld];
  const video = graph.find((n) => n["@type"] === "VideoObject");
  assert.ok(video, "video.html missing VideoObject");
  assert.match(video.uploadDate || "", /^\d{4}-\d{2}-\d{2}T/, "VideoObject must include ISO-8601 uploadDate");
  assert.equal(video.publisher?.name, "候位怪獸");
  assert.deepEqual(video.publisher.alternateName, ["Queue Monster"]);
});

test("pro.html structured data includes Free and Pro TWD offers", () => {
  const html = read("saas/pro.html");
  const [ld] = parseJsonLd(html, "pro.html");
  const app = (ld["@graph"] || []).find((n) => n["@type"] === "SoftwareApplication");
  assert.ok(app && Array.isArray(app.offers) && app.offers.length === 3);
  assert.deepEqual(app.offers.map((o) => o.price), ["0", "500", "5000"]);
  assert.ok(app.offers.every((o) => o.priceCurrency === "TWD"));
});

test("sitemap.xml includes pro.html and lastmod dates", () => {
  const sitemap = read("saas/sitemap.xml");
  assert.ok(sitemap.includes("https://lab-google.github.io/LINE/booking/pro.html"), "sitemap missing pro.html");
  assert.match(sitemap, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/, "sitemap should include lastmod");
});
