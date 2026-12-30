import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MACHINE_PAGE_PATH } from '../../lib/morse-machine-ui';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= 'D:\\pw-browsers';

const DIST = path.join(process.cwd(), 'dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

/** Runs against dist/, so build first (same rule as the theme loop test). */
describe('Morse Code Machine activity switch', () => {
  let server: http.Server;
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    if (!existsSync(DIST)) throw new Error('dist/ missing: run pnpm build first');
    server = http.createServer((req, res) => {
      let name = decodeURIComponent((req.url || '/').split('?')[0]!);
      if (name.endsWith('/')) name += 'index.html';
      try {
        const data = readFileSync(path.join(DIST, name.replace(/^[/\\]+/, '')));
        res.writeHead(200, { 'content-type': MIME[path.extname(name)] ?? 'application/octet-stream' });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}${MACHINE_PAGE_PATH}`);
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((done) => server?.close(() => done()) ?? done());
  });

  const pick = (group: 'activity' | 'mode', value: string) =>
    page.locator(`input[data-${group}][value="${value}"]`).check({ force: true });
  const text = async (name: string) => ((await page.textContent(`[data-${name}]`)) ?? '').trim();

  it('does not score marks keyed before the switch', async () => {
    await pick('activity', 'send');
    await pick('mode', 'key');
    // A press of fixed length. A click lasts as long as the computer needs, and on a slow one that is a dash.
    await page.locator('[data-pad]').evaluate((key) => {
      for (const type of ['pointerdown', 'pointerup'])
        key.dispatchEvent(new PointerEvent(type, { pointerId: 1, bubbles: true, cancelable: true }));
    });
    await page.locator('[data-next-letter]').click();
    expect(await text('text-out')).toBe('E');

    await pick('activity', 'letter');
    expect(await text('text-out')).toBe('');
    expect(await text('morse-out')).toBe('');
  });

  it('scores only the answer, then drops old feedback on the next switch', async () => {
    await pick('activity', 'send');
    await pick('mode', 'type');
    await page.fill('[data-type]', 'A');
    await pick('activity', 'letter');
    expect(await page.inputValue('[data-type]')).toBe('');

    await page.fill('[data-type]', await text('target'));
    await page.locator('[data-check]').click();
    expect(await page.getAttribute('[data-feedback]', 'data-kind')).toBe('correct');

    await pick('activity', 'listen');
    expect(await text('feedback')).toBe('');
    expect(await text('text-out')).toBe('');
  });

  it('keeps the Send draft while practising and gives it back', async () => {
    await pick('activity', 'send');
    await pick('mode', 'type');
    await page.fill('[data-type]', 'NOTE');
    await pick('activity', 'letter');
    expect(await page.inputValue('[data-type]')).toBe('');
    await page.fill('[data-type]', 'X');
    await page.locator('[data-clear]').click();
    await pick('activity', 'send');
    expect(await page.inputValue('[data-type]')).toBe('NOTE');
    expect(await text('text-out')).toBe('NOTE');
  });
});
