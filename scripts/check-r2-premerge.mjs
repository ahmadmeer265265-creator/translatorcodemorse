import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const astroDir = path.join(dist, '_astro');
const jpegPath = path.join(root, 'public/og/home-mir-labs.jpg');

const LOCK_HASH = 'BFwF2DBv';
const LOCK_RAW = 19690;
const LOCK_GZIP = 6083;
const HOME_TITLE = 'Morse Code Translator: Text to Morse & Morse to Text';
const HOME_DESC =
  'Free Morse code translator. Convert text to Morse and Morse code to text, play the sound, tap or flash it, and download WAV. No sign-up, runs in your browser.';

function decode(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'");
}

function fail(message) {
  console.error(`FAIL ${message}`);
  process.exitCode = 1;
}

function pass(message) {
  console.log(`PASS ${message}`);
}

const files = fs.existsSync(astroDir)
  ? fs.readdirSync(astroDir).filter((name) => name.startsWith('Translator.astro_astro_type_script_index_0_lang.'))
  : [];
if (files.length !== 1) {
  fail(`translator chunks found: ${files.join(', ') || '(none)'}`);
} else {
  const file = files[0];
  const hash = file.match(/\.([A-Za-z0-9]+)\.js$/)?.[1];
  const buf = fs.readFileSync(path.join(astroDir, file));
  const gzip = zlib.gzipSync(buf, { level: 9 }).length;
  const homeHtml = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const scriptHits = [...homeHtml.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map((m) => m[1]);
  const translatorRequests = scriptHits.filter((src) => src.includes(file)).length;
  console.log(`translator file=${file}`);
  console.log(`translator hash=${hash} raw=${buf.length} gzip9=${gzip} homepage-script-src-hits=${translatorRequests}`);
  if (hash !== LOCK_HASH) fail(`hash ${hash} != ${LOCK_HASH}`);
  else pass(`hash ${LOCK_HASH}`);
  if (buf.length !== LOCK_RAW) fail(`raw ${buf.length} != ${LOCK_RAW}`);
  else pass(`raw ${LOCK_RAW}`);
  if (gzip !== LOCK_GZIP) fail(`gzip-9 ${gzip} != ${LOCK_GZIP}`);
  else pass(`gzip-9 ${LOCK_GZIP}`);
  if (translatorRequests !== 1) fail(`translator script src count ${translatorRequests} != 1`);
  else pass('translator 1 request (one script src on homepage)');
}

const redirects = fs.readFileSync(path.join(dist, '_redirects'), 'utf8');
for (const source of ['/morse-code-alphabet-and-numbers/', '/morse-code-alphabet-and-numbers']) {
  const rule = new RegExp(`^${source.replaceAll('/', '\\/')}\\s+/morse-code-alphabet/\\s+301\\s*$`, 'm');
  if (!rule.test(redirects)) fail(`missing 301 ${source}`);
  else pass(`301 ${source} -> /morse-code-alphabet/`);
}

const headers = fs.readFileSync(path.join(dist, '_headers'), 'utf8');
if (!/Permissions-Policy:[^\n]*microphone=\(self\)/.test(headers)) fail('Permissions-Policy missing microphone=(self)');
else pass('Permissions-Policy microphone=(self)');
if (/microphone=\*/.test(headers)) fail('Permissions-Policy has microphone=*');
else pass('Permissions-Policy has no microphone=*');

const jpeg = fs.readFileSync(jpegPath);
const meta = await sharp(jpeg).metadata();
console.log(`og jpeg bytes=${jpeg.length} kb=${(jpeg.length / 1024).toFixed(1)} ${meta.width}x${meta.height} format=${meta.format}`);
if (jpeg.length >= 300 * 1024) fail(`jpeg ${jpeg.length} >= 300KB`);
else pass(`jpeg ${(jpeg.length / 1024).toFixed(1)} KB < 300 KB`);
if (meta.width !== 1200 || meta.height !== 630) fail(`jpeg ${meta.width}x${meta.height} != 1200x630`);
else pass('jpeg 1200x630');
if (meta.format !== 'jpeg') fail(`format ${meta.format}`);
else pass('jpeg format');

const homeHtml = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const title = decode(homeHtml.match(/<title>([^<]+)<\/title>/)?.[1] ?? '');
const desc = decode(homeHtml.match(/name="description" content="([^"]+)"/)?.[1] ?? '');
const og = homeHtml.match(/property="og:image" content="([^"]+)"/)?.[1] ?? '';
const alt = decode(homeHtml.match(/property="og:image:alt" content="([^"]+)"/)?.[1] ?? '');
const tw = homeHtml.match(/name="twitter:image" content="([^"]+)"/)?.[1] ?? '';
console.log(`HOME title=${title}`);
console.log(`HOME desc=${desc}`);
console.log(`HOME og=${og}`);
console.log(`HOME alt=${alt}`);
console.log(`HOME twitter:image=${tw}`);
if (title !== HOME_TITLE) fail('homepage title mismatch');
else pass('homepage title exact');
if (desc !== HOME_DESC) fail('homepage description mismatch');
else pass('homepage description exact');
if (!og.endsWith('/og/home-mir-labs.jpg')) fail(`og:image ${og}`);
else pass('homepage og:image home-mir-labs.jpg');
if (alt !== 'Morse Code Translator by Mir Labs') fail(`og:image:alt ${alt}`);
else pass('homepage og:image:alt');
if (!tw.endsWith('/og/home-mir-labs.jpg')) fail(`twitter:image ${tw}`);
else pass('homepage twitter:image home-mir-labs.jpg');

function walkHtml(dir) {
  const out = [];
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, name.name);
    if (name.isDirectory()) out.push(...walkHtml(full));
    else if (name.name === 'index.html') out.push(full);
  }
  return out;
}

const others = walkHtml(dist).filter((file) => path.relative(dist, file) !== 'index.html');
let leaked = 0;
for (const file of others) {
  const html = fs.readFileSync(file, 'utf8');
  if (html.includes('home-mir-labs.jpg')) {
    leaked += 1;
    fail(`non-home ${path.relative(dist, file)} contains home-mir-labs.jpg`);
  }
}
if (!leaked) pass(`homepage-only OG: ${others.length} other HTML files do not mention home-mir-labs.jpg`);

if (!process.exitCode) console.log('PREMERGE CHECKS OK');
