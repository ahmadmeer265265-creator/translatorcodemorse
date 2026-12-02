import fs from 'node:fs';
import zlib from 'node:zlib';
import { chromium } from 'playwright';

const origin = 'https://translatorcodemorse.com';
const ua = { headers: { 'user-agent': 'confirm-prod-cursor/1.0', 'cache-control': 'no-cache' } };

const home = await fetch(`${origin}/`, ua);
const homeHtml = await home.text();
const translatorSrc = homeHtml.match(/src="([^"]*Translator\.astro_astro_type_script_index_0_lang\.[^"]+\.js)"/)?.[1];
const hits = [...homeHtml.matchAll(/Translator\.astro_astro_type_script_index_0_lang\.[A-Za-z0-9]+\.js/g)].length;
const hash = translatorSrc?.match(/\.([A-Za-z0-9]+)\.js$/)?.[1];
const translatorUrl = new URL(translatorSrc, origin).href;
const buf = Buffer.from(await (await fetch(translatorUrl, ua)).arrayBuffer());
const gzip9 = zlib.gzipSync(buf, { level: 9 }).length;
const lock = {
  hash,
  raw: buf.length,
  gzip9,
  hits,
  pass: hash === 'BFwF2DBv' && buf.length === 19690 && gzip9 === 6083 && hits === 1,
};

const chrome = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].find((candidate) => candidate && fs.existsSync(candidate));
const browser = await chromium.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

async function cursors(path, selectors) {
  await page.goto(`${origin}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(250);
  return page.evaluate((sels) => {
    return sels.map((sel) => {
      const el = document.querySelector(sel);
      if (!el) return { sel, found: false };
      const style = getComputedStyle(el);
      const disabled = el instanceof HTMLButtonElement ? el.disabled : false;
      return {
        sel,
        found: true,
        name: (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
        disabled,
        cursor: style.cursor,
      };
    });
  }, selectors);
}

const samples = {
  home: await cursors('/', [
    '[data-swap]',
    '[data-share-native]',
    '[data-copy="translator-text"]',
    '[data-copy="translator-morse"]',
  ]),
  machine: await cursors('/morse-code-machine/', ['[data-clear]', '[data-next-letter]']),
  widgets: await cursors('/widgets/', ['[data-embed-copy]']),
  audio: await cursors('/morse-code-audio-translator/', ['[data-file-stop]', '[data-gen-stop]']),
};

await browser.close();

const checks = [];
function expectPointer(row, label) {
  const pass = row?.found && !row.disabled && row.cursor === 'pointer';
  checks.push({ label, ...row, expect: 'pointer', pass });
}
function expectDefault(row, label) {
  const pass = row?.found && row.disabled && row.cursor !== 'pointer';
  checks.push({ label, ...row, expect: 'default', pass });
}

expectPointer(samples.home[0], 'homepage Swap');
expectPointer(samples.home[1], 'homepage Share');
expectPointer(samples.home[2], 'homepage Copy text');
expectPointer(samples.home[3], 'homepage Copy Morse');
expectPointer(samples.machine[0], 'Machine Clear');
expectPointer(samples.machine[1], 'Machine Next letter');
expectPointer(samples.widgets[0], 'Widgets Copy embed');
expectDefault(samples.audio[0], 'Audio file Stop (disabled)');
expectDefault(samples.audio[1], 'Audio gen Stop (disabled)');

const fail = checks.filter((row) => !row.pass);
console.log(JSON.stringify({ lock, checks, fail: fail.length }, null, 2));
if (!lock.pass || fail.length) process.exit(1);
