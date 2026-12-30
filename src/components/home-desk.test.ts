import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { openDist, type DistBrowser } from '../test-support/dist-browser';

/** Behaviour of the homepage tool as visitors get it. Runs against dist/, so build first. */
describe('homepage desk', () => {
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

  const open = async (route = '/') => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await page.goto(site.url(route), { waitUntil: 'networkidle' });
  };
  const fields = () =>
    page.evaluate(() => [
      document.querySelector<HTMLTextAreaElement>('#translator-text')!.value,
      document.querySelector<HTMLTextAreaElement>('#translator-morse')!.value,
    ]);

  describe('sample phrase', () => {
    it('is ready to play on arrival', async () => {
      await open();
      expect((await fields())[0]).toBe('Hello world');
      expect(await page.isEnabled('#translator-play')).toBe(true);
    });

    it('gives way when a visitor taps the field and types', async () => {
      await open();
      await page.tap('#translator-text');
      await page.keyboard.type('SOS');
      expect(await fields()).toEqual(['SOS', '... --- ...']);
    });

    it('gives way on the Morse side too', async () => {
      await open();
      await page.tap('#translator-morse');
      await page.keyboard.type('... --- ...');
      expect(await fields()).toEqual(['SOS', '... --- ...']);
    });

    it('is replaced when typing after keyboard focus', async () => {
      await open();
      await page.focus('#translator-text');
      await page.keyboard.type('SOS');
      expect(await fields()).toEqual(['SOS', '... --- ...']);
    });

    it('never clears text the visitor wrote, even the same phrase', async () => {
      await open();
      await page.tap('[data-clear]');
      await page.keyboard.type('Hello world');
      await page.tap('#translator-text');
      expect((await fields())[0]).toBe('Hello world');
    });

    it('stays away from shared links', async () => {
      await open('/#text=Hello%20world');
      await page.tap('#translator-text');
      expect((await fields())[0]).toBe('Hello world');
    });
  });

  it('keeps what was typed and picked before the scripts arrived', async () => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    await page.route('**/_astro/*.js', async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto(site.url('/'), { waitUntil: 'commit' });
    await page.waitForSelector('#translator-text');
    await page.fill('#translator-text', 'SOS');
    await page.locator('input[value="tap-input"]').check({ force: true });
    release();
    await page.waitForSelector('[data-tap-pad]');
    expect(await fields()).toEqual(['SOS', '... --- ...']);
  });
});
