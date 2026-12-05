/**
 * R3b homepage pad self-test with real delays.
 * Usage: node scripts/selftest-r3b-pad.mjs [url]
 * Default: serve dist/ on a loopback port.
 */
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= 'D:\\pw-browsers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function startDistServer() {
  if (!existsSync(dist)) throw new Error('dist/ missing — run pnpm build first');
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(dist, p.replace(/^[/\\]+/, ''));
    res.setHeader('Cache-Control', 'no-store');
    try {
      const data = readFileSync(file);
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const loc = server.address();
      if (!loc || typeof loc === 'string') {
        reject(new Error('no port'));
        return;
      }
      resolve({
        url: `http://127.0.0.1:${loc.port}/`,
        close: () => new Promise((done, fail) => server.close((err) => (err ? fail(err) : done()))),
      });
    });
  });
}

async function openTap(page) {
  await page.locator('[data-mode][value="tap-input"]').evaluate((el) => el.click());
  await page.locator('[data-tap-pad]').waitFor({ state: 'visible' });
  await page.locator('[data-clear]').click();
}

async function mouseTap(page, holdMs) {
  const pad = page.locator('[data-tap-pad]');
  const box = await pad.boundingBox();
  if (!box) throw new Error('pad has no box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(holdMs);
  await page.mouse.up();
}

async function spaceTap(page, holdMs) {
  const pad = page.locator('[data-tap-pad]');
  await pad.focus();
  await page.keyboard.down(' ');
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(' ');
}

async function textValue(page) {
  return page.locator('#translator-text').inputValue();
}

const results = [];

async function trial(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: String(error) });
    console.log(`FAIL ${name}: ${error}`);
  }
}

const argUrl = process.argv[2];
const server = argUrl ? null : await startDistServer();
const base = argUrl ? argUrl.replace(/\/?$/, '/') : server.url;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await openTap(page);

  await trial('mouse S 3/3 with ~1s gaps', async () => {
    await page.locator('[data-clear]').click();
    await mouseTap(page, 80);
    await page.waitForTimeout(1000);
    await mouseTap(page, 80);
    await page.waitForTimeout(1000);
    await mouseTap(page, 80);
    await page.waitForTimeout(2600);
    const text = await textValue(page);
    if (text !== 'S') throw new Error(`got ${JSON.stringify(text)}`);
  });

  await trial('Spacebar S 3/3 with ~1s gaps', async () => {
    await page.locator('[data-clear]').click();
    await spaceTap(page, 80);
    await page.waitForTimeout(1000);
    await spaceTap(page, 80);
    await page.waitForTimeout(1000);
    await spaceTap(page, 80);
    await page.waitForTimeout(2600);
    const text = await textValue(page);
    if (text !== 'S') throw new Error(`got ${JSON.stringify(text)}`);
  });

  await trial('500ms hold is a dash (T)', async () => {
    await page.locator('[data-clear]').click();
    await mouseTap(page, 500);
    await page.waitForTimeout(2600);
    const text = await textValue(page);
    if (text !== 'T') throw new Error(`got ${JSON.stringify(text)}`);
  });

  await trial('Next letter flushes E without a space', async () => {
    await page.locator('[data-clear]').click();
    await mouseTap(page, 80);
    await page.locator('[data-tap-next]').click();
    const text = await textValue(page);
    if (text !== 'E') throw new Error(`got ${JSON.stringify(text)}`);
  });

  await trial('Next letter with nothing pending inserts a word space', async () => {
    await page.locator('[data-clear]').click();
    await mouseTap(page, 80);
    await page.locator('[data-tap-next]').click();
    const letter = await textValue(page);
    if (letter !== 'E') throw new Error(`after flush got ${JSON.stringify(letter)}`);
    await page.locator('[data-tap-next]').click();
    const spaced = await textValue(page);
    if (spaced !== 'E ') throw new Error(`after second Next letter got ${JSON.stringify(spaced)}`);
  });
} finally {
  await browser.close();
  if (server) await server.close();
}

const failed = results.filter((row) => !row.ok);
console.log(JSON.stringify({ base, results }, null, 2));
if (failed.length) process.exit(1);
