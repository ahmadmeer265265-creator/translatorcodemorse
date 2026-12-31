import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MACHINE_PAGE_PATH } from '../../lib/morse-machine-ui';
import { openDist, type DistBrowser } from '../../test-support/dist-browser';

/** The key is the tool. It has to be on the first screen. Runs against dist/, so build first. */
describe('Morse Code Machine layout', () => {
  let site: DistBrowser;

  beforeAll(async () => {
    site = await openDist();
  }, 60_000);
  afterAll(async () => {
    await site?.close();
  });

  for (const [width, height] of [
    [390, 664],
    [1366, 650],
  ] as const) {
    it(`shows the whole key at ${width}x${height} in every activity`, async () => {
      const page = await site.browser.newPage({ viewport: { width, height } });
      await page.goto(site.url(MACHINE_PAGE_PATH), { waitUntil: 'networkidle' });
      for (const activity of ['send', 'listen', 'letter']) {
        await page.locator(`input[data-activity][value="${activity}"]`).check({ force: true });
        const key = (await page.locator('[data-pad]').boundingBox())!;
        const output = (await page.locator('[data-morse-out]').boundingBox())!;
        expect(key.y + key.height, activity).toBeLessThanOrEqual(height);
        expect(output.y, activity).toBeGreaterThan(key.y + key.height);
      }
      await page.close();
    });
  }

  it('opens the tabs that were picked before the script arrived', async () => {
    const page = await site.browser.newPage({ viewport: { width: 390, height: 664 } });
    await page.route('**/_astro/*.js', async (request) => {
      await new Promise((done) => setTimeout(done, 700));
      await request.continue();
    });
    await page.goto(site.url(MACHINE_PAGE_PATH), { waitUntil: 'commit' });
    await page.locator('input[data-activity][value="listen"]').check({ force: true });
    await page.locator('input[data-mode][value="type"]').check({ force: true });
    await page.waitForLoadState('networkidle');
    expect(await page.getAttribute('[data-card]', 'data-activity')).toBe('listen');
    expect(await page.getAttribute('[data-card]', 'data-mode')).toBe('type');
    await page.close();
  });
});
