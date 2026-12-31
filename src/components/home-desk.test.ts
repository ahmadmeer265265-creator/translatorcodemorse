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

  it('opens with the short introduction and keeps the longer sentence once, in the guide', async () => {
    await open();
    const longer = 'This free Morse code converter handles text to Morse code and Morse code to text, and plays the result as sound.';
    expect(await page.locator('.vt-hero p').innerText()).toBe('Translate, listen, and download Morse audio.');
    await page.setViewportSize({ width: 1320, height: 900 });
    expect(await page.locator('.vt-hero p').innerText()).toBe('Convert text to Morse code and back. Listen, copy, or download the audio.');
    const text = (await page.locator('main').evaluate((main) => main.textContent!)).replace(/\s+/g, ' ');
    expect(text.split(longer)).toHaveLength(2);
    expect((await page.locator('section:has(> #guide-about)').evaluate((section) => section.textContent!)).replace(/\s+/g, ' ')).toContain(longer);
  });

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

  describe('tools', () => {
    const type = async (value: string) => {
      await page.tap('#translator-text');
      await page.keyboard.type(value);
    };
    const mode = (value: string) => page.locator(`input[name="translator-mode"][value="${value}"]`).check({ force: true });

    it('plays, pauses, resumes and stops', async () => {
      await open();
      await page.tap('#translator-play');
      await page.waitForFunction(() => document.querySelector<HTMLElement>('#translator-play')!.dataset.playing === 'true');
      expect(await page.getAttribute('#translator-play', 'aria-label')).toBe('Stop');
      await page.tap('#translator-pause');
      expect(await page.getAttribute('#translator-pause', 'aria-label')).toBe('Resume');
      await page.tap('#translator-pause');
      await page.tap('#translator-play');
      expect(await page.getAttribute('#translator-play', 'aria-label')).toBe('Play');
    });

    it('writes the clock when a second has passed, not every time the bar moves', async () => {
      await open();
      const writes = await page.evaluateHandle(() => {
        const count = { clock: 0, bar: 0 };
        new MutationObserver(() => (count.clock += 1)).observe(document.querySelector('[data-play-time]')!, { childList: true });
        new MutationObserver(() => (count.bar += 1)).observe(document.querySelector('[data-play-progress-fill]')!, { attributes: true });
        return count;
      });
      await page.tap('#translator-play');
      await page.waitForFunction(() => document.querySelector('[data-play-time]')!.textContent!.startsWith('0:02'));
      const { clock, bar } = await writes.jsonValue();
      expect(clock).toBeLessThanOrEqual(3);
      expect(bar).toBeGreaterThan(clock);
    });

    it('marks the letter that sounds, also in a long message that was scrolled', async () => {
      await open();
      // In one go: key by key takes a slow computer longer than the test may last.
      await page.fill('#translator-text', 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG '.repeat(6));
      await page.locator('#translator-morse').evaluate((field) => (field.scrollTop = 40));
      await page.tap('#translator-play');
      await page.waitForFunction(() => document.querySelector('[data-morse-mirror]')!.textContent!.length > 100);
      const [field, mirror, marked] = await page.evaluate(() => [
        document.querySelector('#translator-morse')!.scrollTop,
        document.querySelector('[data-morse-mirror]')!.scrollTop,
        document.querySelector('[data-morse-mirror] mark')?.textContent ?? '',
      ]);
      expect(field).toBe(40);
      expect(mirror).toBe(40);
      expect(marked).toBe('-');
    });

    it('switches direction and reads Morse typed on the first side', async () => {
      await open();
      await page.tap('[data-swap]');
      expect(await page.locator('[data-panels] > [data-panel]').first().getAttribute('data-panel')).toBe('morse');
      await page.keyboard.type('-.-- . ...');
      expect(await fields()).toEqual(['YES', '-.-- . ...']);
    });

    it('keys a dot and a dash with the shipped 400 ms limit', async () => {
      await open();
      await mode('tap-input');
      const pad = page.locator('[data-tap-pad]');
      await pad.click({ delay: 80 });
      await pad.click({ delay: 480 });
      await page.tap('[data-tap-next]');
      expect(await fields()).toEqual(['A', '.-']);
    });

    it('downloads WAV and TXT', async () => {
      await open();
      await type('SOS');
      const [wav] = await Promise.all([page.waitForEvent('download'), page.tap('#translator-wav')]);
      expect(wav.suggestedFilename()).toMatch(/\.wav$/);
      await page.tap('.vt-tools summary[aria-label="More actions"]');
      const [txt] = await Promise.all([page.waitForEvent('download'), page.tap('[data-export-txt]')]);
      expect(txt.suggestedFilename()).toMatch(/\.txt$/);
    });

    it('opens a puzzle link with the answer hidden until Show text', async () => {
      await open('/#morse=...%20---%20...&hide=1');
      expect((await fields())[0]).toBe('SOS');
      expect(await page.isVisible('[data-text-mask]')).toBe(true);
      await page.tap('[data-show-text]');
      expect(await page.isVisible('[data-text-mask]')).toBe(false);
    });

    it('keeps a speed picked on the player and restores defaults from Settings', async () => {
      await open();
      await page.tap('.vt-tools summary[title="Change speed"]');
      await page.tap('[data-speed="10"]');
      expect(await page.textContent('#vt-speed')).toBe('10 WPM');
      await page.tap('[data-dialog="vt-settings"]');
      await page.tap('#vt-settings [data-reset]');
      expect(await page.textContent('#vt-speed')).toBe('20 WPM');
      await page.keyboard.press('Escape');
      expect(await page.isVisible('#vt-settings')).toBe(false);
    });

    it('plays a character from the quick reference without touching the message', async () => {
      await open();
      await type('SOS');
      await page.tap('.vt-chart:not([hidden]) [data-signal]');
      expect(await fields()).toEqual(['SOS', '... --- ...']);
    });

    it('switches flashing off for visitors who ask for less motion', async () => {
      page = await site.browser.newPage({ reducedMotion: 'reduce' });
      await page.goto(site.url('/'), { waitUntil: 'networkidle' });
      expect(await page.isDisabled('[data-flash-toggle]')).toBe(true);
    });
  });
});
