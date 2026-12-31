import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright';
import { openDist, type DistBrowser } from '../test-support/dist-browser';

const TOOLS = [
  '/',
  '/morse-code-audio-translator/',
  '/morse-code-image-translator/',
  '/american-morse-code-translator/',
  '/morse-code-machine/',
];
/** Every page that ends with related pages, and how many links it has. */
const PAGES: [string, number][] = [
  ['/', 11],
  ['/morse-code-audio-translator/', 10],
  ['/morse-code-image-translator/', 7],
  ['/american-morse-code-translator/', 6],
  ['/morse-code-machine/', 8],
  ['/sos-in-morse-code/', 10],
  ['/morse-code-alphabet/', 10],
  ['/morse-code-numbers/', 9],
  ['/morse-code-speed-statistics/', 3],
  ['/how-morse-code-works/', 8],
  ['/i-love-you-in-morse-code/', 7],
  ['/yes-in-morse-code/', 8],
];

describe('related pages', () => {
  let site: DistBrowser;
  let page: Page;

  beforeAll(async () => {
    site = await openDist();
  }, 60_000);
  afterEach(async () => {
    await page.close();
  });
  afterAll(async () => {
    await site?.close();
  });

  it.each(PAGES)('%s shows its tools as cards with a drawing and the rest as an index, %i links in all', async (route, count) => {
    page = await site.browser.newPage({ viewport: { width: 1320, height: 900 } });
    await page.goto(site.url(route), { waitUntil: 'domcontentloaded' });
    const seen = await page.locator('.related li').evaluateAll((all) =>
      all.map((li) => ({
        href: li.querySelector('a')!.getAttribute('href')!,
        list: li.parentElement!.className,
        drawing: li.querySelector('img')?.getAttribute('src') ?? '',
        alt: li.querySelector('img')?.getAttribute('alt') ?? '',
      })),
    );
    expect(seen).toHaveLength(count);
    expect(new Set(seen.map(({ href }) => href)).size).toBe(count);
    for (const { href, list, drawing, alt } of seen) {
      expect(href).not.toBe(route);
      expect(list, href).toBe(TOOLS.includes(href) ? 'tool-cards' : 'guide-index');
      expect(drawing !== '', href).toBe(TOOLS.includes(href));
      expect(alt).toBe('');
    }
  });

  it.each([
    ['/morse-code-machine/', 'Morse Code Translator: convert any text to Morse code or decode Morse back to text'],
    ['/how-morse-code-works/', 'SOS in Morse Code — a deep dive into the three letters everyone already half-knows.'],
    ['/i-love-you-in-morse-code/', 'Yes in Morse Code — the pattern for yes, plus American Morse and the telegraph shortcut C.'],
    ['/yes-in-morse-code/', 'I Love You in Morse Code: another short, popular phrase broken down letter by letter'],
  ])('%s keeps its sentences', async (route, sentence) => {
    page = await site.browser.newPage();
    await page.goto(site.url(route), { waitUntil: 'domcontentloaded' });
    const texts = await page.locator('.related li').evaluateAll((all) => all.map((li) => li.textContent!.replace(/\s+/g, ' ').trim()));
    expect(texts).toContain(sentence);
  });

  it.each([320, 390, 821, 1320])('stays inside its column at %i px', async (width) => {
    page = await site.browser.newPage({ viewport: { width, height: 800 } });
    for (const route of ['/', '/how-morse-code-works/']) {
      await page.goto(site.url(route), { waitUntil: 'networkidle' });
      const out = await page.evaluate(() => {
        const box = document.querySelector('.related')!.getBoundingClientRect();
        return [...document.querySelectorAll('.related li, .related li *')]
          .filter((e) => e.tagName !== 'I')
          .filter((e) => e.getBoundingClientRect().right > box.right + 0.5 || e.getBoundingClientRect().left < box.left - 0.5)
          .map((e) => e.textContent);
      });
      expect(out, route).toEqual([]);
    }
  });

  it('opens a page from anywhere on its card, and shows the keyboard where it is', async () => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(site.url('/'), { waitUntil: 'networkidle' });
    const card = page.locator('.tool-cards li', { has: page.locator('a[href="/morse-code-image-translator/"]') });
    const link = card.locator('a');
    await link.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    expect(await link.evaluate((a) => getComputedStyle(a, '::after').outlineStyle)).toBe('solid');
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    await page.touchscreen.tap(box.x + 20, box.y + box.height - 12);
    await page.waitForURL('**/morse-code-image-translator/');
  });

  it('loads the drawings when the reader comes near, not when the page opens', async () => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 } });
    const drawings: string[] = [];
    page.on('request', (request) => {
      if (/\/_astro\/(key|radio|camera|rail|sounder)\.[^/]+\.svg$/.test(request.url())) drawings.push(request.url());
    });
    await page.goto(site.url('/'), { waitUntil: 'networkidle' });
    expect(drawings).toEqual([]);
    await page.locator('.tool-cards').scrollIntoViewIfNeeded();
    await expect.poll(() => drawings.length).toBe(4);
  });
});
