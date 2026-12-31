import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { openDist, type DistBrowser } from '../test-support/dist-browser';

/** Every page with an article. Blog and 404 have none. */
const GUIDES = [
  '/',
  '/morse-code-audio-translator/',
  '/morse-code-image-translator/',
  '/american-morse-code-translator/',
  '/morse-code-machine/',
  '/sos-in-morse-code/',
  '/morse-code-alphabet/',
  '/morse-code-numbers/',
  '/morse-code-speed-statistics/',
  '/how-morse-code-works/',
  '/i-love-you-in-morse-code/',
  '/yes-in-morse-code/',
  '/widgets/',
  '/about/',
  '/contact/',
  '/accessibility/',
  '/privacy/',
  '/terms/',
];

const html = (route: string) => readFileSync(path.join(process.cwd(), 'dist', `${route}index.html`), 'utf8');

describe('contents of a guide, as sent to the browser', () => {
  it.each(GUIDES)('%s lists sections that exist, once and in reading order', (route) => {
    const page = html(route);
    expect(page.match(/class="index-rail"/g)).toHaveLength(1);
    const menu = page.slice(page.indexOf('class="guide-menu"'), page.indexOf('</details>', page.indexOf('class="guide-menu"')));
    const rows = [...menu.matchAll(/<a href="#([^"]+)"([^>]*)><span>(\d\d)<\/span>([^<]+)<\/a>/g)];
    expect(rows.length).toBeGreaterThan(2);
    expect(rows.map(([, , , number]) => number)).toEqual(rows.map((_, index) => String(index + 1).padStart(2, '0')));
    expect(rows.map(([, , state]) => state!.includes('aria-current="location"'))).toEqual(rows.map((_, index) => index === 0));
    const places = rows.map(([, id]) => {
      expect(page.split(`id="${id}"`)).toHaveLength(2);
      return page.search(new RegExp(`<h2[^>]*id="${id}"`));
    });
    expect(Math.min(...places)).toBeGreaterThan(0);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });
});

describe('contents of a guide in the browser', () => {
  let site: DistBrowser;
  let page: Page;

  beforeAll(async () => {
    site = await openDist();
  }, 60_000);
  afterAll(async () => {
    await site?.close();
  });
  afterEach(async () => {
    await page?.close();
  });

  const open = async (route: string, width = 1320, height = 900) => {
    page = await site.browser.newPage({ viewport: { width, height }, isMobile: width < 800, hasTouch: width < 800 });
    await page.goto(site.url(route), { waitUntil: 'networkidle' });
  };
  const active = () => page.locator('.guide-menu a[aria-current]').allInnerTexts();
  const frames = () => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30)))));
  const headingTop = (hash: string) => page.evaluate((id) => document.getElementById(id)!.getBoundingClientRect().top, hash.slice(1));
  const hashes = () => page.locator('.guide-menu a').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).hash));

  it.each(GUIDES)('%s follows the reader down and up again, with one active row', async (route) => {
    await open(route);
    const rows = await page.locator('.guide-menu a').allInnerTexts();
    const ids = await hashes();
    let reached = 0;
    const reach = async (index: number) => {
      // The wheel of a mouse, not a click: put the heading 60 px below the top and let the page react.
      for (let tries = 0; tries < 3; tries += 1) {
        await page.evaluate((id) => scrollBy({ top: document.getElementById(id)!.getBoundingClientRect().top - 60, behavior: 'instant' }), ids[index]!.slice(1));
        await frames();
      }
      const tops = await Promise.all(ids.map(headingTop));
      const there = tops[index]! <= 110;
      if (there) reached += 1;
      // A page can end first. Then the heading that stands at the top keeps its row. Without one, the last row has it.
      expect(await active()).toEqual([rows.at(there ? index : tops.findLastIndex((top) => top >= 0 && top <= 110))]);
    };
    for (let index = 0; index < ids.length; index += 1) await reach(index);
    for (let index = ids.length - 1; index >= 0; index -= 1) await reach(index);
    // On a long page that is every heading, or all but the last ones.
    if (await page.evaluate(() => document.documentElement.scrollHeight > 2600)) expect(reached).toBeGreaterThanOrEqual(2 * (ids.length - 2));
  }, 40_000);

  it.each([
    ['/privacy/', 900, '08'],
    ['/about/', 900, null],
    ['/contact/', 900, null],
    ['/accessibility/', 1080, null],
    ...[768, 900, 1080].flatMap((height) => [['/', height, null], ['/sos-in-morse-code/', height, null]] as [string, number, null][]),
  ] as [string, number, string | null][])('%s, 1320 × %i: at the end a heading at the top keeps its row, and the last one is a click away', async (route, height, wanted) => {
    await open(route, 1320, height);
    for (let last = -1, now = 0; last !== now; last = now, now = await page.evaluate(() => scrollY)) {
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await frames();
    }
    const rows = await page.locator('.guide-menu a').allInnerTexts();
    const tops = await Promise.all((await hashes()).map(headingTop));
    const atTheTop = tops.findLastIndex((top) => top >= 0 && top <= 110);
    expect(await active()).toEqual([rows.at(atTheTop)]);
    if (wanted) expect((await active())[0]).toMatch(new RegExp(`^${wanted}`));
    for (const index of [rows.length - 1, rows.length - 2, rows.length - 1]) {
      await page.locator('.guide-menu a').nth(index).click();
      await frames();
      await frames();
      expect(await active()).toEqual([rows[index]]);
    }
  });

  it('looks as approved at the second section of the SOS article', async () => {
    await open('/sos-in-morse-code/');
    await page.evaluate(() => document.querySelector('.fieldnotes')!.classList.add('reading-now'));
    await page.evaluate(() => document.querySelector('#guide-meaning')!.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await frames();
    const look = await page.evaluate(() => {
      const accent = getComputedStyle(document.querySelector('.kicker')!).color;
      const row = document.querySelector('.guide-menu a[aria-current]')!;
      const dot = getComputedStyle(row, '::after');
      const rail = document.querySelector('.index-rail')!.getBoundingClientRect();
      return {
        text: row.textContent,
        label: [getComputedStyle(row).color === accent, getComputedStyle(row).fontWeight],
        number: [getComputedStyle(row.querySelector('span')!).color === accent, getComputedStyle(row.querySelector('span')!).fontWeight],
        dot: [dot.width, dot.height, dot.borderRadius, dot.backgroundColor === accent],
        others: [...document.querySelectorAll('.guide-menu a:not([aria-current])')].map((link) => getComputedStyle(link, '::after').content),
        rail: Math.round(rail.top),
        right: Math.round(rail.left) > Math.round(document.querySelector('.paper-text')!.getBoundingClientRect().right),
      };
    });
    expect(look).toEqual({
      text: '02What the signal means',
      label: [true, '700'],
      number: [true, '700'],
      dot: ['7px', '7px', '50%', true],
      others: ['none', 'none', 'none'],
      rail: 24,
      right: true,
    });
  });

  it.each([
    [1320, 900],
    [390, 844],
    [320, 640],
  ])('takes the reader to the heading that was picked, at %i px', async (width, height) => {
    for (const route of ['/', '/morse-code-machine/', '/how-morse-code-works/', '/sos-in-morse-code/']) {
      await open(route, width, height);
      const ids = await hashes();
      for (const hash of [ids.at(-1)!, ids[1]!, ids[Math.floor(ids.length / 2)]!]) {
        const menu = page.locator('.guide-menu');
        if (width < 800) {
          expect(await menu.getAttribute('open')).toBeNull();
          await page.tap('.guide-menu summary');
        }
        await page.click(`.guide-menu a[href="${hash}"]`);
        await frames();
        await frames();
        expect(new URL(page.url()).hash).toBe(hash);
        const top = await headingTop(hash);
        expect(top).toBeGreaterThanOrEqual(0);
        expect(top).toBeLessThan(100);
        expect(await page.locator('.guide-menu a[aria-current]').getAttribute('href')).toBe(hash);
        expect(await page.evaluate(() => document.activeElement?.id)).toBe(hash.slice(1));
        if (width < 800) {
          expect(await menu.getAttribute('open')).toBeNull();
          await page.evaluate(() => document.querySelector('#guide')!.scrollIntoView({ block: 'start', behavior: 'instant' }));
          await frames();
        }
      }
      await page.close();
    }
  }, 60_000);

  it('keeps the picked row active in a window that is taller than the rest of the page', async () => {
    await open('/contact/', 1600, 1400);
    for (const index of [1, 2, 0]) {
      await page.locator('.guide-menu a').nth(index).click();
      await frames();
      await frames();
      expect(await active()).toEqual([(await page.locator('.guide-menu a').allInnerTexts())[index]]);
    }
  });

  it.each([
    ['/sos-in-morse-code/#guide-meaning', '02'],
    ['/how-morse-code-works/#section-3', '03'],
    ['/american-morse-code-translator/#american-morse-chart', '06'],
  ])('opens %s at that section', async (address, number) => {
    for (const width of [1320, 390]) {
      await open(address, width);
      await frames();
      await frames();
      const top = await headingTop(new URL(page.url()).hash);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top).toBeLessThan(100);
      expect((await page.locator('.guide-menu a[aria-current] span').textContent())!).toBe(number);
      await page.close();
    }
  });

  it.each(['/privacy/', '/contact/', '/about/', '/widgets/'])('is closed on a phone before the first picture of %s', async (route) => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.addInitScript(() => {
      const seen = window as unknown as { moved: number };
      seen.moved = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number })[]) seen.moved += entry.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(site.url(route), { waitUntil: 'networkidle' });
    await page.waitForTimeout(200);
    expect(await page.locator('.guide-menu').getAttribute('open')).toBeNull();
    expect(await page.evaluate(() => (window as unknown as { moved: number }).moved)).toBeLessThan(0.01);
  });

  it.each([
    [390, 844],
    [1320, 900],
  ])('asks for the American video only when the reader comes near, at %i px', async (width, height) => {
    page = await site.browser.newPage({ viewport: { width, height } });
    const asked: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('youtube')) asked.push(request.url());
    });
    await page.goto(site.url('/american-morse-code-translator/'), { waitUntil: 'load' });
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);
    await page.locator('#guide-video').scrollIntoViewIfNeeded();
    await expect.poll(() => asked.length).toBeGreaterThan(0);
  });

  it('stays open without scripts, so every link can be reached', async () => {
    const context = await site.browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    page = await context.newPage();
    await page.goto(site.url('/how-morse-code-works/'));
    expect(await page.locator('.guide-menu a').first().isVisible()).toBe(true);
    await context.close();
  });

  it.each(GUIDES)('%s has no sideways scroll, from the smallest phone to the narrowest sidebar', async (route) => {
    page = await site.browser.newPage({ viewport: { width: 320, height: 640 } });
    await page.goto(site.url(route), { waitUntil: 'networkidle' });
    await page.addStyleTag({ content: '* { content-visibility: visible !important }' });
    for (const width of [320, 390, 768, 821, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      await frames();
      const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(wider, `${width} px`).toBeLessThanOrEqual(0);
    }
  }, 30_000);
});
