import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDist, type DistBrowser } from '../test-support/dist-browser';

/** Text first shows in a system font. If that takes other line breaks, the page jumps when the real fonts arrive. */
describe('font stand-ins', () => {
  let site: DistBrowser;

  beforeAll(async () => {
    site = await openDist();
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

  it.each(['/accessibility/', '/privacy/', '/terms/', '/morse-code-machine/'])('keep the paragraphs of %s at the same height', async (route) => {
    const before = await heights(route, false);
    const after = await heights(route, true);
    const total = (list: number[]) => list.reduce((sum, height) => sum + height, 0);
    expect(after.length).toBeGreaterThan(3);
    expect(Math.abs(total(before) - total(after)) / total(after)).toBeLessThan(0.015);
  }, 20_000);
});
