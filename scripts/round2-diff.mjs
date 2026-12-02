/**
 * Ranking-protection point 5: baseline.json vs a preview host.
 * Usage:
 *   node scripts/round2-diff.mjs --preview http://127.0.0.1:8788 --out round-2-baseline/preview-r1.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}

const previewBase = (arg('--preview', 'http://127.0.0.1:8788') || '').replace(/\/$/, '');
const baselineFile = path.resolve(root, arg('--baseline', 'round-2-baseline/baseline.json'));
const outFile = path.resolve(root, arg('--out', 'round-2-baseline/preview-r1.json'));

function decodeEntities(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'");
}

function allMeta(html, key, value) {
  const out = [];
  for (const match of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const attrs = match[1];
    const keyMatch = attrs.match(new RegExp(`\\b${key}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
    if (!keyMatch) continue;
    const keyVal = keyMatch[2] ?? keyMatch[3] ?? '';
    if (keyVal.toLowerCase() !== value.toLowerCase()) continue;
    const content = attrs.match(/\bcontent\s*=\s*("([^"]*)"|'([^']*)')/i);
    if (content) out.push(decodeEntities(content[2] ?? content[3] ?? ''));
  }
  return out;
}

function headings(html, tag) {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  return [...html.matchAll(re)].map((match) =>
    decodeEntities(match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()),
  );
}

function mainWordCount(html) {
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const inner = main ? main[1] : html;
  const text = inner
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.split(' ').length : 0;
}

function collectJsonLd(value, rows) {
  if (Array.isArray(value)) {
    for (const item of value) collectJsonLd(item, rows);
    return;
  }
  if (!value || typeof value !== 'object') return;
  const type = value['@type'];
  if (type) {
    const types = Array.isArray(type) ? type.join(',') : String(type);
    rows.push({ type: types, name: typeof value.name === 'string' ? value.name : '' });
  }
  for (const child of Object.values(value)) collectJsonLd(child, rows);
}

function jsonLdRows(html) {
  const rows = [];
  const errors = [];
  for (const match of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      collectJsonLd(JSON.parse(match[1]), rows);
    } catch (error) {
      rows.push({ type: 'INVALID_JSON', name: '' });
      errors.push(String(error));
    }
  }
  return { rows, errors };
}

function internalLinks(html, pageUrl) {
  const origin = new URL(pageUrl).origin;
  const hrefs = [];
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*("([^"]*)"|'([^']*)')[^>]*>/gi)) {
    const href = match[2] ?? match[3] ?? '';
    if (!href || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) continue;
    try {
      const url = new URL(href, pageUrl);
      if (url.origin === origin && !url.pathname.startsWith('/cdn-cgi/')) {
        hrefs.push(`${url.pathname}${url.search}`);
      }
    } catch {
      /* skip */
    }
  }
  return [...new Set(hrefs)].sort();
}

function sitemapLocs(xml) {
  return [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)].map((match) => match[1].trim());
}

async function fetchText(url, redirect = 'manual') {
  const response = await fetch(url, { redirect, headers: { 'user-agent': 'round2-diff/1.0' } });
  const text = await response.text();
  return { response, text };
}

function pathOf(prodUrl) {
  const url = new URL(prodUrl);
  return `${url.pathname}${url.search}`;
}

const baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
const allowedTitleMetaH1 = new Set(['https://translatorcodemorse.com/']);
const namedRewrites = new Set([
  'https://translatorcodemorse.com/about/',
  'https://translatorcodemorse.com/privacy/',
  'https://translatorcodemorse.com/terms/',
  'https://translatorcodemorse.com/contact/',
  'https://translatorcodemorse.com/accessibility/',
]);

const previewPages = [];
const rows = [];

for (const page of baseline.pages) {
  const pathname = pathOf(page.url);
  const previewUrl = `${previewBase}${pathname}`;
  const { response, text } = await fetchText(previewUrl, 'follow');
  const canonicals = [...text.matchAll(/<link\b([^>]*)>/gi)]
    .map((match) => match[1])
    .filter((attrs) => /\brel\s*=\s*["']canonical["']/i.test(attrs))
    .map((attrs) => {
      const href = attrs.match(/\bhref\s*=\s*("([^"]*)"|'([^']*)')/i);
      return href ? decodeEntities(href[2] ?? href[3] ?? '') : '';
    })
    .filter(Boolean);
  const { rows: jsonLd, errors: jsonErrors } = jsonLdRows(text);
  const orgCount = jsonLd.filter((row) => row.type.split(',').includes('Organization')).length;
  const preview = {
    url: page.url,
    previewUrl,
    finalUrl: response.url,
    status: response.status,
    canonical: canonicals[0] ?? '',
    canonicals,
    robotsMeta: allMeta(text, 'name', 'robots')[0] ?? '',
    xRobotsTag: response.headers.get('x-robots-tag') ?? '',
    title: decodeEntities((text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim()),
    description: allMeta(text, 'name', 'description')[0] ?? '',
    h1: headings(text, 'h1'),
    h2: headings(text, 'h2'),
    mainWordCount: mainWordCount(text),
    jsonLd,
    jsonErrors,
    organizationCount: orgCount,
    personCount: jsonLd.filter((row) => row.type.split(',').includes('Person')).length,
    internalLinks: internalLinks(text, page.url),
    internalLinkCount: internalLinks(text, page.url).length,
    ogImage: allMeta(text, 'property', 'og:image')[0] ?? '',
    author: allMeta(text, 'name', 'author')[0] ?? '',
  };
  previewPages.push(preview);

  const fails = [];
  const notes = [];
  const realLinks = (links) => (links ?? []).filter((href) => !String(href).startsWith('/cdn-cgi/'));
  const baselineLinks = realLinks(page.internalLinks);
  const previewLinks = realLinks(preview.internalLinks);
  if (preview.status !== 200) fails.push(`status ${preview.status}`);
  if (preview.canonical !== page.url) fails.push(`canonical ${preview.canonical || '(empty)'} (not self)`);
  if (/\bnoindex\b/i.test(preview.robotsMeta)) fails.push(`html robots noindex: ${preview.robotsMeta}`);
  if (/\bnoindex\b/i.test(preview.xRobotsTag)) {
    notes.push('preview X-Robots-Tag: noindex (Cloudflare Pages preview header; HTML robots stay index, follow)');
  }
  if (preview.title !== page.title) {
    if (allowedTitleMetaH1.has(page.url)) notes.push(`title changed (homepage allowed in R2)`);
    else fails.push(`title changed`);
  }
  if (preview.description !== page.description) {
    if (allowedTitleMetaH1.has(page.url)) notes.push(`meta changed (homepage allowed in R2)`);
    else fails.push(`meta description changed`);
  }
  if (JSON.stringify(preview.h1) !== JSON.stringify(page.h1)) {
    if (allowedTitleMetaH1.has(page.url)) notes.push('H1 changed (homepage allowed in R2)');
    else if (namedRewrites.has(page.url)) notes.push(`H1 changed (named R1 rewrite): ${page.h1.join(' | ')} -> ${preview.h1.join(' | ')}`);
    else fails.push(`H1 ${JSON.stringify(page.h1)} -> ${JSON.stringify(preview.h1)}`);
  }
  const missingH2 = page.h2.filter((h) => !preview.h2.includes(h));
  if (missingH2.length) {
    if (namedRewrites.has(page.url)) notes.push(`removed H2s on named rewrite: ${missingH2.join(' | ')}`);
    else fails.push(`removed H2: ${missingH2.join(' | ')}`);
  }
  if (previewLinks.length < baselineLinks.length) {
    const missing = baselineLinks.filter((href) => !previewLinks.includes(href));
    fails.push(`internal links ${baselineLinks.length} -> ${previewLinks.length} missing=${missing.join(',')}`);
  }
  if (preview.organizationCount >= 2) fails.push(`${preview.organizationCount} Organization objects`);
  if (preview.jsonErrors.length) fails.push(`schema parse error`);
  if (jsonLd.some((row) => row.type === 'INVALID_JSON')) fails.push('INVALID_JSON-LD');
  if (preview.ogImage !== page.ogImage) {
    if (allowedTitleMetaH1.has(page.url)) notes.push('og:image changed (homepage allowed in R2)');
    else fails.push(`og:image ${page.ogImage} -> ${preview.ogImage}`);
  }

  const verdict = fails.length ? 'FAIL' : 'PASS';
  rows.push({
    url: pathname,
    status: `${page.status}->${preview.status}`,
    canonical: preview.canonical === page.canonical ? 'same-self' : `${page.canonical} -> ${preview.canonical}`,
    robots: preview.robotsMeta,
    title: preview.title === page.title ? 'same' : `CHANGED`,
    meta: preview.description === page.description ? 'same' : 'CHANGED',
    h1: JSON.stringify(preview.h1) === JSON.stringify(page.h1) ? page.h1.join(' | ') : `${page.h1.join(' | ')} -> ${preview.h1.join(' | ')}`,
    h2: missingH2.length ? `removed ${missingH2.length}` : preview.h2.length === page.h2.length ? `same (${page.h2.length})` : `${page.h2.length}->${preview.h2.length}`,
    words: `${page.mainWordCount}->${preview.mainWordCount}`,
    jsonLd: preview.jsonLd.map((row) => `${row.type}:${row.name || '—'}`).join('; '),
    org: preview.organizationCount,
    person: preview.personCount,
    links: `${baselineLinks.length}->${previewLinks.length}`,
    og: preview.ogImage === page.ogImage ? 'same' : `${page.ogImage} -> ${preview.ogImage}`,
    verdict,
    fails,
    notes,
  });
  console.log(`${verdict}\t${pathname}\t${fails.join('; ') || notes.join('; ') || 'ok'}`);
}

const { text: previewRobots } = await fetchText(`${previewBase}/robots.txt`, 'follow');
const { text: previewSitemap } = await fetchText(`${previewBase}/sitemap-0.xml`, 'follow');
const baselineRobots = fs.readFileSync(path.join(root, 'round-2-baseline/robots.txt'), 'utf8');
const baselineSitemap = fs.readFileSync(path.join(root, 'round-2-baseline/sitemap-0.xml'), 'utf8');
const robotsSame = previewRobots.replace(/\r\n/g, '\n').trim() === baselineRobots.replace(/\r\n/g, '\n').trim();
const sitemapUrlsSame =
  JSON.stringify(sitemapLocs(previewSitemap).sort()) === JSON.stringify(sitemapLocs(baselineSitemap).sort());

const payload = {
  capturedAt: new Date().toISOString(),
  previewBase,
  robotsSame,
  sitemapUrlsSame,
  sitemapPreviewCount: sitemapLocs(previewSitemap).length,
  sitemapBaselineCount: sitemapLocs(baselineSitemap).length,
  pages: previewPages,
  rows,
};
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`);

const failCount = rows.filter((row) => row.verdict === 'FAIL').length;
console.log(`\nrobots.txt same: ${robotsSame}`);
console.log(`sitemap URL list same: ${sitemapUrlsSame}`);
console.log(`FAIL ${failCount} / ${rows.length}`);
console.log(`wrote ${outFile}`);
