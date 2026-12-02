import fs from 'node:fs';
import { chromium } from 'playwright';

const origin = process.argv[2] || 'http://127.0.0.1:4321';
const browser = await chromium.launch({
  executablePath: [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].find((candidate) => candidate && fs.existsSync(candidate)),
  headless: true,
});
const page = await browser.newPage();
await page.goto(`${origin}/morse-code-audio-translator/`, { waitUntil: 'domcontentloaded' });
const rows = await page.evaluate(() =>
  [...document.querySelectorAll('button')].map((el) => ({
    name: (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
    disabled: el.disabled,
    cursor: getComputedStyle(el).cursor,
  })),
);
console.log(JSON.stringify(rows, null, 2));
const bad = rows.filter((row) => row.disabled && row.cursor === 'pointer');
if (bad.length) {
  console.error('disabled buttons with pointer', bad);
  process.exit(1);
}
console.log('disabled stay non-pointer');
await browser.close();
