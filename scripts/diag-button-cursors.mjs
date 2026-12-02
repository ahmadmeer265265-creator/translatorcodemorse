import fs from 'node:fs';
import { chromium } from 'playwright';

const origin = process.argv[2] || 'https://translatorcodemorse.com';
const paths = [
  '/',
  '/morse-code-machine/',
  '/american-morse-code-translator/',
  '/morse-code-image-translator/',
  '/morse-code-audio-translator/',
  '/widgets/',
  '/about/',
  '/contact/',
  '/morse-code-alphabet/',
  '/embed/morse-code-chart/',
  '/embed/morse-code-translator/',
];

const browser = await chromium.launch({
  executablePath: [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].find((candidate) => candidate && fs.existsSync(candidate)),
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

const missing = [];
const ok = [];
for (const path of paths) {
  const url = `${origin}${path}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(300);
  const rows = await page.evaluate(() => {
    const nodes = [
      ...document.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"]'),
    ];
    return nodes.map((el) => {
      const style = getComputedStyle(el);
      const label =
        el.getAttribute('aria-label') ||
        el.getAttribute('data-clear') !== null
          ? el.getAttribute('aria-label') || el.textContent?.replace(/\s+/g, ' ').trim()
          : el.textContent?.replace(/\s+/g, ' ').trim();
      return {
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') || '',
        className: (el.getAttribute('class') || '').slice(0, 80),
        name:
          el.getAttribute('data-clear') !== null
            ? 'Clear'
            : el.getAttribute('data-timing-copy') !== null
              ? 'Copy timings'
              : el.getAttribute('data-theme-toggle') !== null
                ? 'theme toggle'
                : el.getAttribute('data-nav-toggle') !== null
                  ? 'nav toggle'
                  : (label || '(unlabelled)').slice(0, 60),
        disabled: el instanceof HTMLButtonElement || el instanceof HTMLInputElement ? el.disabled : false,
        cursor: style.cursor,
      };
    });
  });
  for (const row of rows) {
    const item = { path, ...row };
    const pointerOk = row.cursor === 'pointer' || (row.disabled && row.cursor !== 'pointer');
    if (pointerOk) ok.push(item);
    else missing.push(item);
  }
  console.log(`${path} buttons=${rows.length} missing=${rows.filter((row) => !(row.cursor === 'pointer' || (row.disabled && row.cursor !== 'pointer'))).length}`);
}

console.log('\nMISSING POINTER (enabled, cursor != pointer)');
for (const row of missing) {
  console.log(`  ${row.path}\t${row.cursor}\t${row.name}\t.${row.className}\tdisabled=${row.disabled}`);
}
console.log(`\nmissing ${missing.length} / ok ${ok.length}`);
const disabledPointer = ok.filter((row) => row.disabled && row.cursor === 'pointer');
if (disabledPointer.length) {
  console.log('DISABLED WITH POINTER (would be a problem if we add a blanket rule without :disabled)');
  for (const row of disabledPointer) console.log(`  ${row.path}\t${row.name}`);
}
await browser.close();
