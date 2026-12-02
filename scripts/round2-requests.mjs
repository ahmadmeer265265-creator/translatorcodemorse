/**
 * Production vs preview request counts (budget formula + live Playwright).
 * Usage:
 *   node scripts/round2-requests.mjs --preview https://round-2.translatorcodemorse.pages.dev
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}

const prodBase = (arg('--prod', 'https://translatorcodemorse.com') || '').replace(/\/$/, '');
const previewBase = (arg('--preview', 'http://127.0.0.1:8788') || '').replace(/\/$/, '');
const outFile = path.resolve(root, arg('--out', 'round-2-baseline/requests-r1.json'));
const baseline = JSON.parse(fs.readFileSync(path.join(root, 'round-2-baseline/baseline.json'), 'utf8'));
const paths = baseline.pages.map((page) => new URL(page.url).pathname);

function uniqueAttr(html, tagRe) {
  const found = new Set();
  for (const match of html.matchAll(tagRe)) {
    const value = match[1];
    if (value && !value.startsWith('data:')) found.add(value.split(/\s+/)[0]);
  }
  return found;
}

function htmlRequests(html) {
  const scripts = uniqueAttr(html, /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi);
  const sheets = new Set();
  for (const match of html.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = match[1];
    if (!/\brel\s*=\s*["']stylesheet["']/i.test(attrs)) continue;
    const href = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (href) sheets.add(href[1]);
  }
  const images = uniqueAttr(html, /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi);
  return {
    html: 1 + scripts.size + sheets.size + images.size,
    scripts: scripts.size,
    sheets: sheets.size,
    images: images.size,
  };
}

function inboundWidgets(pages) {
  const sources = [];
  for (const page of pages) {
    const pathname = new URL(page.url).pathname;
    if (pathname === '/widgets/') continue;
    if ((page.internalLinks || []).includes('/widgets/')) sources.push(pathname);
  }
  return sources;
}

async function fetchHtml(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'round2-requests/1.0' } });
  return { status: response.status, html: await response.text() };
}

async function liveCount(browser, origin, pathname) {
  const page = await browser.newPage();
  const urls = new Set();
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:') || url.includes('/cdn-cgi/')) return;
    urls.add(`${req.resourceType()} ${url.split('?')[0]}`);
  });
  await page.goto(`${origin}${pathname}`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.close();
  return urls.size;
}

const browser = await chromium.launch({ headless: true });
const rows = [];
try {
  for (const pathname of paths) {
    const prod = await fetchHtml(`${prodBase}${pathname}`);
    const preview = await fetchHtml(`${previewBase}${pathname}`);
    const prodHtml = htmlRequests(prod.html);
    const previewHtml = htmlRequests(preview.html);
    const prodLive = await liveCount(browser, prodBase, pathname);
    const previewLive = await liveCount(browser, previewBase, pathname);
    const htmlDelta = previewHtml.html - prodHtml.html;
    const liveDelta = previewLive - prodLive;
    const fail = htmlDelta > 1 || liveDelta > 1;
    const row = {
      path: pathname,
      html: `${prodHtml.html}->${previewHtml.html}`,
      htmlDelta,
      live: `${prodLive}->${previewLive}`,
      liveDelta,
      prodParts: prodHtml,
      previewParts: previewHtml,
      fail,
    };
    rows.push(row);
    console.log(
      `${fail ? 'FAIL' : 'PASS'}\t${pathname}\thtml ${row.html} (Δ${htmlDelta})\tlive ${row.live} (Δ${liveDelta})`,
    );
  }
} finally {
  await browser.close();
}

const prodPages = [];
const previewPages = [];
for (const pathname of paths) {
  const prod = await fetchHtml(`${prodBase}${pathname}`);
  const preview = await fetchHtml(`${previewBase}${pathname}`);
  const prodLinks = [];
  const previewLinks = [];
  for (const match of prod.html.matchAll(/<a\b[^>]*href\s*=\s*("([^"]*)"|'([^']*)')[^>]*>/gi)) {
    const href = match[2] ?? match[3] ?? '';
    try {
      const url = new URL(href, `${prodBase}${pathname}`);
      if (url.origin === new URL(prodBase).origin && !url.pathname.startsWith('/cdn-cgi/')) {
        prodLinks.push(`${url.pathname}${url.search}`);
      }
    } catch {
      /* skip */
    }
  }
  for (const match of preview.html.matchAll(/<a\b[^>]*href\s*=\s*("([^"]*)"|'([^']*)')[^>]*>/gi)) {
    const href = match[2] ?? match[3] ?? '';
    try {
      const url = new URL(href, `${previewBase}${pathname}`);
      if (url.origin === new URL(previewBase).origin && !url.pathname.startsWith('/cdn-cgi/')) {
        previewLinks.push(`${url.pathname}${url.search}`);
      }
    } catch {
      /* skip */
    }
  }
  prodPages.push({ url: `${prodBase}${pathname}`, internalLinks: [...new Set(prodLinks)] });
  previewPages.push({ url: `${previewBase}${pathname}`, internalLinks: [...new Set(previewLinks)] });
}

const prodWidgets = inboundWidgets(prodPages);
const previewWidgets = inboundWidgets(previewPages);

const payload = {
  capturedAt: new Date().toISOString(),
  prodBase,
  previewBase,
  rows,
  widgetsInbound: {
    prod: { count: prodWidgets.length, sources: prodWidgets },
    preview: { count: previewWidgets.length, sources: previewWidgets },
  },
};
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`);
console.log(`widgets inbound prod ${prodWidgets.length} ${prodWidgets.join(',')}`);
console.log(`widgets inbound preview ${previewWidgets.length} ${previewWidgets.join(',')}`);
console.log(`wrote ${outFile}`);
