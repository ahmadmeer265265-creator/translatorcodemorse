import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { markWaitingButtons } from '../../scripts/waiting-buttons';
import { openDist, type DistBrowser } from '../test-support/dist-browser';

/**
 * On a slow phone a page can be read before its scripts have run. In that time a button says that it is not
 * ready, a tap on it does nothing now or later, and the first tap after it plays at once. Runs against dist/.
 */
declare global {
  interface Window {
    sounds: number[];
    touched: number;
  }
}

const TOOL_PAGES = [
  '/',
  '/morse-code-audio-translator/',
  '/morse-code-image-translator/',
  '/american-morse-code-translator/',
  '/morse-code-machine/',
  '/sos-in-morse-code/',
  '/morse-code-alphabet/',
  '/morse-code-numbers/',
  '/i-love-you-in-morse-code/',
  '/yes-in-morse-code/',
  '/how-morse-code-works/',
];
const OTHER_PAGES = [
  '/morse-code-speed-statistics/',
  '/widgets/',
  '/about/',
  '/contact/',
  '/accessibility/',
  '/privacy/',
  '/terms/',
  '/blog/',
  '/404.html',
];
const PLAYERS = [
  ['/sos-in-morse-code/', '#play'],
  ['/morse-code-alphabet/', '#grid [data-ch="A"]'],
  ['/morse-code-alphabet/', '#play'],
  ['/morse-code-alphabet/', '[data-pair="E"]'],
  ['/morse-code-numbers/', '#grid [data-ch="7"]'],
  ['/i-love-you-in-morse-code/', '#play'],
  ['/yes-in-morse-code/', '#play'],
  ['/how-morse-code-works/', '#play'],
  ['/', '.vt-chart [data-signal=".-"]'],
  ['/morse-code-machine/', '[data-pad]'],
] as const;

describe('markWaitingButtons', () => {
  const inMain = (body: string) => markWaitingButtons(`<header><button>Theme</button></header><main id="main">${body}</main>`);

  it('marks buttons in the page body only', () => {
    expect(inMain('<button class="play">Play</button>')).toBe(
      '<header><button>Theme</button></header><main id="main"><button aria-disabled="true" class="play">Play</button></main>',
    );
  });

  it('leaves buttons that are off already or answer without the page scripts', () => {
    for (const button of ['<button type="button" disabled>', '<button data-instant onclick="x()">', '<button aria-disabled="true">'])
      expect(inMain(button)).toContain(`<main id="main">${button}</main>`);
  });
});

describe('the script that switches the buttons on', () => {
  it.each([...TOOL_PAGES, ...OTHER_PAGES])('comes after every other module script of %s', (route) => {
    const file = path.join(process.cwd(), 'dist', route.endsWith('.html') ? route : `${route}index.html`);
    const scripts = [...readFileSync(file, 'utf8').matchAll(/<script\b[^>]*type="module"[^>]*>([\s\S]*?)<\/script>/g)];
    expect(scripts.findIndex(([, code]) => code!.includes('removeAttribute("aria-disabled")'))).toBe(scripts.length - 1);
  });
});

describe('tools before their scripts have run', () => {
  let site: DistBrowser;
  let page: Page;
  let release: () => void;

  beforeAll(async () => {
    site = await openDist();
  }, 60_000);
  afterAll(async () => {
    await site?.close();
  });
  afterEach(async () => {
    release?.();
    await page?.close();
  });

  /** Opens a page as a phone sees it while every module script is still on its way. */
  const openEarly = async (route: string) => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await page.addInitScript(() => {
      window.sounds = [];
      window.touched = 0;
      addEventListener('touchend', () => (window.touched = performance.now()), true);
      const tone = AudioScheduledSourceNode.prototype.start;
      AudioScheduledSourceNode.prototype.start = function (when) {
        window.sounds.push(performance.now());
        tone.call(this, when);
      };
      const click = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (when) {
        window.sounds.push(performance.now());
        click.call(this, when);
      };
    });
    const gate = new Promise<void>((done) => (release = done));
    await page.route('**/_astro/*.js', async (request) => {
      await gate;
      await request.continue();
    });
    await page.goto(site.url(route), { waitUntil: 'commit' });
    await page.waitForFunction(() => document.querySelector('footer') && performance.getEntriesByName('first-contentful-paint').length);
  };
  const ready = async () => {
    release();
    await page.waitForLoadState('load');
  };
  const touch = async (selector: string) => {
    const target = page.locator(selector).first();
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  const buttons = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLButtonElement>('main button')].map((button) => ({
        name: button.getAttribute('aria-label') ?? button.textContent!.trim(),
        off: button.disabled || button.getAttribute('aria-disabled') === 'true',
        instant: 'instant' in button.dataset,
      })),
    );

  it.each(TOOL_PAGES)('%s says which buttons are not ready, then switches all of them on together', async (route) => {
    await openEarly(route);
    const early = await buttons();
    expect(early.length).toBeGreaterThan(2);
    expect(early.filter((button) => !button.off && !button.instant)).toEqual([]);
    // Reading, typing and choosing a mode do not wait.
    expect(await page.locator('main :is(textarea, select, input[type="radio"])[aria-disabled]').count()).toBe(0);
    await ready();
    expect(await page.locator('main [aria-disabled]').count()).toBe(0);
    expect((await buttons()).some((button) => !button.off)).toBe(true);
  });

  it.each(OTHER_PAGES)('%s ends with every button switched on', async (route) => {
    page = await site.browser.newPage();
    await page.goto(site.url(route), { waitUntil: 'load' });
    expect(await page.locator('main [aria-disabled]').count()).toBe(0);
  });

  it.each(PLAYERS)('%s: a touch on %s waits for no sound, the next one plays at once', async (route, selector) => {
    await openEarly(route);
    expect(await page.locator(selector).first().isDisabled()).toBe(true);
    await page.locator(selector).first().focus();
    await touch(selector);
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => window.sounds.length)).toBe(0);

    await ready();
    await page.waitForTimeout(400);
    // The early touch is not played late, and the focus has not moved.
    expect(await page.evaluate(() => window.sounds.length)).toBe(0);
    expect(await page.locator(selector).first().evaluate((button) => button === document.activeElement)).toBe(true);

    await touch(selector);
    await page.waitForFunction(() => window.sounds.length > 0, null, { timeout: 2000 });
    expect(await page.evaluate(() => window.sounds[0]! - window.touched)).toBeLessThan(400);
  });

  it('names the wait on the page and does not move anything when it ends', async () => {
    await openEarly('/sos-in-morse-code/');
    const wave = () => page.locator('#wave').evaluate((strip) => getComputedStyle(strip, '::before').content);
    const places = () =>
      page.evaluate(() => [...document.querySelectorAll('main button')].map((button) => JSON.stringify(button.getBoundingClientRect())));
    expect(await wave()).toContain('Loading sound');
    const before = await places();
    await ready();
    await page.waitForFunction(() => document.querySelector('#wave')!.childElementCount > 0);
    expect(await wave()).toBe('none');
    expect(await places()).toEqual(before);
  });

  it('keeps what was typed or picked early', async () => {
    await openEarly('/american-morse-code-translator/');
    await page.fill('[data-text]', 'E');
    await ready();
    await page.waitForFunction(() => document.querySelector<HTMLTextAreaElement>('[data-morse]')!.value === '.');
    await page.close();

    await openEarly('/morse-code-numbers/');
    await page.selectOption('[data-character]', { label: '7' });
    await ready();
    await page.waitForFunction(() => document.querySelector('#chosen')!.textContent === '7');
    await page.close();

    await openEarly('/morse-code-machine/');
    await page.locator('[data-speed]').evaluate((slider: HTMLInputElement) => (slider.value = '12'));
    await ready();
    await page.waitForFunction(() => document.querySelector('[data-speed-value]')!.textContent === '12 WPM');
  });

  it('opens the Audio tab that was tapped last', async () => {
    await openEarly('/morse-code-audio-translator/');
    await touch('.modes [data-mode="generate"]');
    expect(await page.getAttribute('.modes [data-mode="generate"]', 'aria-pressed')).toBe('true');
    await touch('.modes [data-mode="decode"]');
    await ready();
    expect(await page.isVisible('[data-audio-decoder]')).toBe(true);
    expect(await page.isVisible('[data-gen-text]')).toBe(false);
  });

  it('says so when a script cannot be loaded, and leaves the buttons off', async () => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/_astro/*.js', (request) => request.abort());
    await page.goto(site.url('/sos-in-morse-code/'), { waitUntil: 'load' });
    expect(await page.textContent('[role="alert"]#tool-note')).toBe('The tools on this page did not load. Reload the page');
    expect(await page.locator('#play').isDisabled()).toBe(true);
    // The link loads the page again, with the message in the address when there is one.
    await page.unroute('**/_astro/*.js');
    await page.evaluate(() => history.replaceState(null, '', '#text=SOS'));
    await Promise.all([page.waitForEvent('load'), page.click('#tool-note a')]);
    expect(page.url()).toContain('#text=SOS');
    expect(await page.locator('#play').isEnabled()).toBe(true);
    expect(await page.locator('#tool-note').count()).toBe(0);
  });

  it('does not mind scripts that the host or an ad blocker adds, delays or stops', async () => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/cdn-cgi/**', (request) => request.abort());
    // Never answered: a beacon that hangs must not keep the tools waiting.
    await page.route('**/beacon.js', () => {});
    await page.route(site.url('/sos-in-morse-code/'), async (request) => {
      const response = await request.fetch();
      const html = (await response.text()).replace(
        '</body>',
        '<script src="/cdn-cgi/scripts/email-decode.min.js"></script><script defer src="/beacon.js"></script></body>',
      );
      await request.fulfill({ response, body: html });
    });
    await page.goto(site.url('/sos-in-morse-code/'), { waitUntil: 'commit' });
    await page.waitForFunction(() => document.querySelector('#play')?.getAttribute('aria-disabled') === null);
    expect(await page.locator('#tool-note').count()).toBe(0);
  });

  it('never promises loading to a visitor without JavaScript', async () => {
    const context = await site.browser.newContext({ javaScriptEnabled: false });
    page = await context.newPage();
    await page.goto(site.url('/sos-in-morse-code/'));
    expect(await page.locator('#play').isDisabled()).toBe(true);
    const wave = await page.locator('#wave').evaluate((strip) => getComputedStyle(strip, '::before').content);
    expect(wave).toBe('none');
    await context.close();
  });
});
