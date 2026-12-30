import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDist, type DistBrowser } from '../test-support/dist-browser';

/*
 * On a 1x screen a Linux browser may round every letter to whole pixels ("full hinting"). That depends on the
 * computer, not on the site, and it moves line breaks: three of the pages below then differ by 1.7 to 3.7%.
 * Phones never do it, so the browser is told which of the two to use.
 */
const AS_PHONES = '--font-render-hinting=none';
const WHOLE_PIXELS = '--font-render-hinting=full';

/** Text first shows in a system font. If that takes other line breaks, the page jumps when the real fonts arrive. */
describe('font stand-ins', () => {
  let site: DistBrowser;

  beforeAll(async () => {
    site = await openDist([AS_PHONES]);
  }, 60_000);
  afterAll(async () => {
    await site?.close();
  });

  const heights = async (route: string, withFonts: boolean) => {
    const page = await site.browser.newPage({ viewport: { width: 390, height: 844 } });
    if (!withFonts) await page.route('**/*.woff2', (request) => request.abort());
    await page.goto(site.url(route), { waitUntil: 'networkidle' });
    const found = await page.evaluate(() =>
      [...document.querySelectorAll('main p')].map((paragraph) => paragraph.getBoundingClientRect().height),
    );
    await page.close();
    return found;
  };

  it('are drawn with one of the system fonts they were measured for', async () => {
    const page = await site.browser.newPage();
    await page.route('**/*.woff2', (request) => request.abort());
    await page.goto(site.url('/privacy/'), { waitUntil: 'networkidle' });
    const devtools = await page.context().newCDPSession(page);
    await devtools.send('DOM.enable');
    await devtools.send('CSS.enable');
    const { root } = await devtools.send('DOM.getDocument');
    const { nodeId } = await devtools.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'main p' });
    const { fonts } = await devtools.send('CSS.getPlatformFontsForNode', { nodeId });
    // If this fails, the computer has none of the three fonts and the comparisons below say nothing about visitors.
    expect(fonts.map((font) => font.familyName).join()).toMatch(/^(Arial|Roboto|Liberation Sans)/);
    await page.close();
  });

  it.each(['/accessibility/', '/privacy/', '/terms/', '/morse-code-machine/'])('keep the paragraphs of %s at the same height', async (route) => {
    const before = await heights(route, false);
    const after = await heights(route, true);
    const total = (list: number[]) => list.reduce((sum, height) => sum + height, 0);
    expect(after.length).toBeGreaterThan(3);
    expect(Math.abs(total(before) - total(after)) / total(after)).toBeLessThan(0.015);
  }, 20_000);
});

/** The same question on the screen of a real phone, whatever the computer does with letters. */
describe.each([
  ['as phones draw text', AS_PHONES],
  ['with letters on whole pixels', WHOLE_PIXELS],
])('font stand-ins on a 3x phone, %s', (_name, hinting) => {
  let site: DistBrowser;

  beforeAll(async () => {
    site = await openDist([hinting]);
  }, 60_000);
  afterAll(async () => {
    await site?.close();
  });

  const phone = () => site.browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const lines = (page: Page) =>
    page.evaluate(() => {
      const all = document.createElement('style');
      all.textContent = '* { content-visibility: visible !important }';
      document.head.append(all);
      return [...document.querySelectorAll('main p')].map((paragraph) =>
        Math.round(paragraph.getBoundingClientRect().height / parseFloat(getComputedStyle(paragraph).lineHeight)),
      );
    });

  it('break nearly every line of the long guides in the same place', async () => {
    let paragraphs = 0;
    let changed = 0;
    let real = 0;
    let waiting = 0;
    for (const route of ['/how-morse-code-works/', '/yes-in-morse-code/', '/i-love-you-in-morse-code/', '/morse-code-speed-statistics/']) {
      const counts: number[][] = [];
      for (const blocked of [true, false]) {
        const page = await phone();
        if (blocked) await page.route('**/*.woff2', (request) => request.abort());
        await page.goto(site.url(route), { waitUntil: 'networkidle' });
        counts.push(await lines(page));
        await page.close();
      }
      const [before, after] = counts as [number[], number[]];
      paragraphs += after.length;
      changed += after.filter((count, index) => count !== before[index]).length;
      real += after.reduce((sum, count) => sum + count, 0);
      waiting += before.reduce((sum, count) => sum + count, 0);
    }
    expect(paragraphs).toBeGreaterThan(150);
    expect(changed / paragraphs).toBeLessThan(0.1);
    expect(Math.abs(real - waiting) / real).toBeLessThan(0.01);
  }, 60_000);

  it.each(['/', '/accessibility/', '/privacy/', '/terms/', '/morse-code-machine/', '/sos-in-morse-code/'])(
    'move nothing a visitor sees on %s when the real fonts arrive late',
    async (route) => {
      const page = await phone();
      await page.addInitScript(() => {
        const seen = window as unknown as { moved: number };
        seen.moved = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[])
            if (!entry.hadRecentInput) seen.moved += entry.value;
        }).observe({ type: 'layout-shift', buffered: true });
      });
      let release = () => {};
      const gate = new Promise<void>((done) => (release = done));
      await page.route('**/*.woff2', async (request) => {
        await gate;
        await request.continue();
      });
      await page.goto(site.url(route), { waitUntil: 'commit' });
      await page.waitForFunction(() => document.readyState !== 'loading' && performance.getEntriesByName('first-contentful-paint').length);
      await page.waitForTimeout(250);
      const loaded = () => page.evaluate(() => [...document.fonts].filter((font) => font.status === 'loaded').length);
      const before = await loaded();
      release();
      await page.waitForFunction((count) => [...document.fonts].filter((font) => font.status === 'loaded').length >= count + 2, before);
      await page.waitForTimeout(250);
      expect(await page.evaluate(() => (window as unknown as { moved: number }).moved)).toBeLessThan(0.01);
      await page.close();
    },
    20_000,
  );
});
