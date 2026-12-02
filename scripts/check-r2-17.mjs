import fs from 'node:fs';

function decode(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'");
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
    if (content) out.push(decode(content[2] ?? content[3] ?? ''));
  }
  return out;
}

function fields(html) {
  return {
    title: decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim()),
    description: allMeta(html, 'name', 'description')[0] ?? '',
    h1: decode((html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()),
    ogImage: allMeta(html, 'property', 'og:image')[0] ?? '',
    ogAlt: allMeta(html, 'property', 'og:image:alt')[0] ?? '',
    twitterImage: allMeta(html, 'name', 'twitter:image')[0] ?? '',
  };
}

const baseline = JSON.parse(fs.readFileSync('round-2-baseline/r2-post-r1-baseline.json', 'utf8'));
const previewBase = 'https://round-2.translatorcodemorse.pages.dev';
const prodBase = 'https://translatorcodemorse.com';
const pages = baseline.pages.filter((page) => page.url !== 'https://translatorcodemorse.com/');
let fails = 0;

console.log(`spot-check ${pages.length} non-homepage URLs`);
console.log('path\tpreview==prod\tpreview==baseline\ttitle\tmeta\tH1\tog');

for (const page of pages) {
  const pathname = new URL(page.url).pathname;
  const [previewRes, prodRes] = await Promise.all([
    fetch(`${previewBase}${pathname}`, { headers: { 'user-agent': 'check-r2-17/1.0' } }),
    fetch(`${prodBase}${pathname}`, { headers: { 'user-agent': 'check-r2-17/1.0' } }),
  ]);
  const previewHtml = await previewRes.text();
  const prodHtml = await prodRes.text();
  const preview = fields(previewHtml);
  const prod = fields(prodHtml);
  const vsProd = {
    title: preview.title === prod.title,
    description: preview.description === prod.description,
    h1: preview.h1 === prod.h1,
    ogImage: preview.ogImage === prod.ogImage,
  };
  const vsBase = {
    title: preview.title === page.title,
    description: preview.description === page.description,
    h1: preview.h1 === page.h1[0],
    ogImage: preview.ogImage === page.ogImage,
  };
  const leakedOg = previewHtml.includes('home-mir-labs.jpg') || preview.twitterImage.includes('home-mir-labs.jpg');
  const ok =
    previewRes.status === 200 &&
    prodRes.status === 200 &&
    Object.values(vsProd).every(Boolean) &&
    Object.values(vsBase).every(Boolean) &&
    !leakedOg;
  if (!ok) fails += 1;
  console.log(
    [
      ok ? 'PASS' : 'FAIL',
      pathname,
      `prod=${Object.values(vsProd).every(Boolean)}`,
      `base=${Object.values(vsBase).every(Boolean)}`,
      vsProd.title && vsBase.title ? 'title-same' : `title P="${preview.title}"`,
      vsProd.description && vsBase.description ? 'meta-same' : 'meta-DRIFT',
      vsProd.h1 && vsBase.h1 ? `h1=${preview.h1}` : `h1 P="${preview.h1}" B="${page.h1[0]}"`,
      vsProd.ogImage && vsBase.ogImage && !leakedOg ? preview.ogImage.replace('https://translatorcodemorse.com', '') : `og-DRIFT ${preview.ogImage}`,
    ].join('\t'),
  );
  if (!ok) {
    console.log(JSON.stringify({ pathname, preview, prod, baseline: { title: page.title, description: page.description, h1: page.h1, ogImage: page.ogImage }, leakedOg }, null, 2));
  }
}

console.log(fails ? `17-PAGE SPOT CHECK FAIL ${fails}` : '17-PAGE SPOT CHECK OK (zero drift)');
if (fails) process.exit(1);
