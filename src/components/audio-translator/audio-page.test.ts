import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { openDist, type DistBrowser } from '../../test-support/dist-browser';

const ROUTE = '/morse-code-audio-translator/';

/** The Audio page as visitors get it. Runs against dist/, so build first. */
describe('audio translator page', () => {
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

  const open = async () => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 664 } });
    await page.addInitScript(() => {
      const asked = ((window as Window & { asked?: number }).asked = 0);
      navigator.mediaDevices.getUserMedia = () => {
        (window as Window & { asked?: number }).asked = asked + 1;
        return Promise.reject(new DOMException('no', 'NotAllowedError'));
      };
    });
    await page.goto(site.url(ROUTE), { waitUntil: 'networkidle' });
  };
  const generate = () => page.click('.modes [data-mode="generate"]');

  it('opens on Decode with the microphone button on the first screen, without asking for permission', async () => {
    await open();
    expect(await page.getAttribute('.modes [data-mode="decode"]', 'aria-pressed')).toBe('true');
    const box = (await page.locator('[data-mic-toggle]').boundingBox())!;
    expect(box.y + box.height).toBeLessThan(664);
    expect(await page.isVisible('text=Audio File')).toBe(true);
    expect(await page.isVisible('[data-gen-text]')).toBe(false);
    expect(await page.evaluate(() => (window as Window & { asked?: number }).asked)).toBe(0);
  });

  it('keeps Generate with WAV and MP3 in view and the original 50% volume', async () => {
    await open();
    await generate();
    expect(await page.isEnabled('[data-gen-wav]')).toBe(true);
    expect(await page.isVisible('[data-gen-mp3]')).toBe(true);
    expect(await page.isEnabled('[data-gen-mp3]')).toBe(true);
    expect(await page.inputValue('[data-gen-volume]')).toBe('50');
  });

  it('downloads both formats', async () => {
    await open();
    await generate();
    for (const [button, name] of [['[data-gen-wav]', 'morse-code.wav'], ['[data-gen-mp3]', 'morse-code.mp3']] as const) {
      const [file] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
      expect(file.suggestedFilename()).toBe(name);
    }
  });

  it('typing replaces the sample phrase', async () => {
    await open();
    await generate();
    await page.click('[data-gen-text]');
    await page.keyboard.type('SOS');
    expect(await page.inputValue('[data-gen-text]')).toBe('SOS');
    expect(await page.getAttribute('#result', 'aria-label')).toBe('... --- ...');
  });

  it('stops playback when the visitor goes back to Decode', async () => {
    await open();
    await generate();
    await page.click('[data-gen-play]');
    expect(await page.isVisible('[data-gen-stop]')).toBe(true);
    await page.click('.modes [data-mode="decode"]');
    await generate();
    expect(await page.isVisible('[data-gen-play]')).toBe(true);
    expect(await page.isVisible('[data-gen-stop]')).toBe(false);
  });

  it.each([
    ['.modes [data-mode="generate"]', '[data-gen-text]'],
    ['label:has([data-source][value="file"])', '[data-drop]'],
  ])('keeps a tap on %s that comes before the scripts', async (tab, target) => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 664 } });
    await page.route('**/_astro/*.js', async (request) => {
      await new Promise((done) => setTimeout(done, 700));
      await request.continue();
    });
    await page.goto(site.url(ROUTE), { waitUntil: 'commit' });
    await page.click(tab);
    await page.waitForLoadState('networkidle');
    expect(await page.isVisible(target)).toBe(true);
    expect(await page.locator(target).evaluate((element) => element.closest('[inert], [hidden]') === null)).toBe(true);
  });
});
