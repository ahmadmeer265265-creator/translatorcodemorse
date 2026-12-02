function mainText(html) {
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html;
  return main
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

async function load(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'r3a-privacy-diff/1.0', 'cache-control': 'no-cache' } });
  const html = await response.text();
  const text = mainText(html);
  return { status: response.status, htmlLen: html.length, words: text.split(' ').length, text };
}

const prod = await load('https://translatorcodemorse.com/privacy/');
const preview = await load('https://round-2.translatorcodemorse.pages.dev/privacy/');
const a = prod.text.split(' ');
const b = preview.text.split(' ');
const max = Math.max(a.length, b.length);
const diffs = [];
for (let i = 0; i < max; i += 1) {
  if (a[i] !== b[i]) diffs.push({ i, prod: a[i] ?? '(end)', preview: b[i] ?? '(end)' });
}
console.log(JSON.stringify({
  prod: { status: prod.status, htmlLen: prod.htmlLen, words: prod.words },
  preview: { status: preview.status, htmlLen: preview.htmlLen, words: preview.words },
  firstDiffs: diffs.slice(0, 20),
  diffCount: diffs.length,
}, null, 2));

const srcProd = await fetch('https://raw.githubusercontent.com/ahmadmeer265265-creator/translatorcodemorse/main/src/pages/privacy.astro').then((r) => r.text()).catch((e) => String(e));
const srcPreview = await fetch('https://raw.githubusercontent.com/ahmadmeer265265-creator/translatorcodemorse/round-2/src/pages/privacy.astro').then((r) => r.text()).catch((e) => String(e));
console.log('privacy.astro same on github main vs round-2:', srcProd === srcPreview, 'main', srcProd.length, 'round-2', srcPreview.length);
