import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prodBase = 'https://translatorcodemorse.com';
const previewBase = 'https://round-2.translatorcodemorse.pages.dev';
const machinePath = '/morse-code-machine/';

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
  for (const match of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      collectJsonLd(JSON.parse(match[1]), rows);
    } catch {
      rows.push({ type: 'INVALID_JSON', name: '' });
    }
  }
  return rows;
}

function jsonLdKey(rows) {
  return rows.map((row) => `${row.type}:${row.name || '—'}`).join('; ');
}

function internalLinkCount(html, pageUrl) {
  const origin = new URL(pageUrl).origin;
  const hrefs = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*("([^"]*)"|'([^']*)')[^>]*>/gi)) {
    const href = match[2] ?? match[3] ?? '';
    if (!href || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) continue;
    try {
      const url = new URL(href, pageUrl);
      if (url.origin === origin && !url.pathname.startsWith('/cdn-cgi/')) {
        hrefs.add(`${url.pathname}${url.search}`);
      }
    } catch {
      /* skip */
    }
  }
  return hrefs.size;
}

function canonical(html) {
  const canonicals = [...html.matchAll(/<link\b([^>]*)>/gi)]
    .map((match) => match[1])
    .filter((attrs) => /\brel\s*=\s*["']canonical["']/i.test(attrs))
    .map((attrs) => {
      const href = attrs.match(/\bhref\s*=\s*("([^"]*)"|'([^']*)')/i);
      return href ? decodeEntities(href[2] ?? href[3] ?? '') : '';
    })
    .filter(Boolean);
  return canonicals[0] ?? '';
}

function snapshot(html, response, prodUrl) {
  const jsonLd = jsonLdRows(html);
  return {
    status: response.status,
    canonical: canonical(html),
    robots: allMeta(html, 'name', 'robots')[0] ?? '',
    xRobots: response.headers.get('x-robots-tag') ?? '',
    title: decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim()),
    description: allMeta(html, 'name', 'description')[0] ?? '',
    h1: headings(html, 'h1'),
    h2: headings(html, 'h2'),
    words: mainWordCount(html),
    jsonLd: jsonLdKey(jsonLd),
    links: internalLinkCount(html, prodUrl),
    og: allMeta(html, 'property', 'og:image')[0] ?? '',
  };
}

async function fetchText(url) {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: { 'user-agent': 'r3a-ranking/1.0', 'cache-control': 'no-cache' },
  });
  return { response, text: await response.text() };
}

function sitemapLocs(xml) {
  return [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)].map((match) => match[1].trim());
}

const { text: sitemapXml } = await fetchText(`${prodBase}/sitemap-0.xml`);
const locs = sitemapLocs(sitemapXml);
if (locs.length !== 18) {
  console.error(`expected 18 sitemap URLs, got ${locs.length}`);
}

const rows = [];
for (const loc of locs) {
  const pathname = new URL(loc).pathname;
  const prod = await fetchText(loc);
  const preview = await fetchText(`${previewBase}${pathname}`);
  const a = snapshot(prod.text, prod.response, loc);
  const b = snapshot(preview.text, preview.response, loc);
  const diffs = [];
  if (a.status !== b.status) diffs.push(`status ${a.status}->${b.status}`);
  if (a.canonical !== b.canonical) diffs.push('canonical');
  if (a.robots !== b.robots) diffs.push(`robots ${a.robots}->${b.robots}`);
  if (a.title !== b.title) diffs.push('title');
  if (a.description !== b.description) diffs.push('meta');
  if (JSON.stringify(a.h1) !== JSON.stringify(b.h1)) diffs.push('H1');
  const missingH2 = a.h2.filter((h) => !b.h2.includes(h));
  const extraH2 = b.h2.filter((h) => !a.h2.includes(h));
  if (missingH2.length || extraH2.length) diffs.push(`H2 -${missingH2.length}/+${extraH2.length}`);
  if (a.words !== b.words) diffs.push(`words ${a.words}->${b.words}`);
  if (a.jsonLd !== b.jsonLd) diffs.push('JSON-LD');
  if (a.links !== b.links) diffs.push(`links ${a.links}->${b.links}`);
  if (a.og !== b.og) diffs.push('og:image');

  const intended = pathname === machinePath && diffs.every((d) => d.startsWith('words '));
  const fail = diffs.length > 0 && !intended;
  const verdict = fail ? 'FAIL' : 'PASS';
  const note = intended
    ? `intended Machine markup (word count only)`
    : diffs.length
      ? diffs.join('; ')
      : /\bnoindex\b/i.test(b.xRobots)
        ? 'preview X-Robots-Tag noindex (CF preview header)'
        : 'identical ranking fields';
  rows.push({
    url: pathname,
    status: `${a.status}->${b.status}`,
    canonical: a.canonical === b.canonical ? 'same-self' : `${a.canonical} -> ${b.canonical}`,
    robots: b.robots,
    title: a.title === b.title ? 'same' : 'CHANGED',
    meta: a.description === b.description ? 'same' : 'CHANGED',
    h1: JSON.stringify(a.h1) === JSON.stringify(b.h1) ? a.h1.join(' | ') : `${a.h1.join(' | ')} -> ${b.h1.join(' | ')}`,
    h2:
      missingH2.length || extraH2.length
        ? `${a.h2.length}->${b.h2.length}`
        : `same (${a.h2.length})`,
    words: `${a.words}->${b.words}`,
    jsonLd: a.jsonLd === b.jsonLd ? 'same' : 'CHANGED',
    links: `${a.links}->${b.links}`,
    og: a.og === b.og ? 'same' : 'CHANGED',
    pagespeed: pathname === machinePath ? 'see 5-run LH' : a.status === b.status && diffs.length === 0 ? 'n/a (HTML identical)' : 'check',
    verdict,
    note,
  });
  console.log(`${verdict}\t${pathname}\t${note}`);
}

const failCount = rows.filter((row) => row.verdict === 'FAIL').length;
const outFile = path.join(root, 'round-2-baseline', 'preview-r3a.json');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify({ capturedAt: new Date().toISOString(), prodBase, previewBase, sitemapCount: locs.length, failCount, rows }, null, 2)}\n`);
console.log(`\nFAIL ${failCount} / ${rows.length}`);
console.log(`wrote ${outFile}`);
console.log('\nURL\tstatus\tcanonical\trobots\ttitle\tmeta\tH1\tH2\twords\tJSON-LD\tlinks\tog\tPageSpeed\tverdict');
for (const row of rows) {
  console.log(
    [
      row.url,
      row.status,
      row.canonical,
      row.robots,
      row.title,
      row.meta,
      row.h1,
      row.h2,
      row.words,
      row.jsonLd,
      row.links,
      row.og,
      row.pagespeed,
      row.verdict,
    ].join('\t'),
  );
}
