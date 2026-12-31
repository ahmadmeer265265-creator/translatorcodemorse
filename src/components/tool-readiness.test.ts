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
    asked: number;
    tracks: MediaStreamTrack[];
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

/** Scripts arrive one by one, and one can be lost. A button that says it is off is off then too. */
describe('tools while one of their scripts is late or missing', () => {
  let site: DistBrowser;
  let page: Page;
  let arrive: () => void;

  beforeAll(async () => {
    site = await openDist();
  }, 60_000);
  afterAll(async () => {
    await site?.close();
  });
  afterEach(async () => {
    arrive?.();
    await page?.close();
  });

  const scriptsOf = (route: string) =>
    [...readFileSync(path.join(process.cwd(), 'dist', `${route}index.html`), 'utf8').matchAll(/<script type="module" src="([^"]+)"/g)].map(
      ([, src]) => src!,
    );
  const CASES = TOOL_PAGES.filter((route) => scriptsOf(route).length > 1).flatMap((route) =>
    scriptsOf(route).flatMap((src) => (['late', 'missing'] as const).map((how) => [route, path.basename(src).split('.')[0]!, how, src] as const)),
  );

  /** The microphone is a silent stand-in. No device is opened. */
  const openWithout = async (route: string, src: string, how: 'late' | 'missing') => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await page.addInitScript(() => {
      window.asked = 0;
      window.tracks = [];
      window.sounds = [];
      const start = AudioScheduledSourceNode.prototype.start;
      AudioScheduledSourceNode.prototype.start = function (when) {
        window.sounds.push(performance.now());
        start.call(this, when);
      };
      navigator.mediaDevices.getUserMedia = async () => {
        window.asked += 1;
        const { stream } = new AudioContext().createMediaStreamDestination();
        window.tracks.push(...stream.getTracks());
        return stream;
      };
    });
    const gate = new Promise<void>((done) => (arrive = done));
    await page.route(`**${src}`, async (request) => {
      if (how === 'missing') return request.abort();
      await gate;
      return request.continue();
    });
    await page.goto(site.url(route), { waitUntil: 'commit' });
    if (how === 'missing') await page.waitForSelector('#tool-note');
    else await page.waitForFunction(() => document.readyState === 'interactive' && document.querySelector('footer'));
    // Time for the scripts that did arrive.
    await page.waitForTimeout(300);
  };
  const touch = async (selector: string) => {
    const box = (await page.locator(selector).boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  const mic = () =>
    page.evaluate(() => {
      const button = document.querySelector('[data-mic-toggle]')!;
      return {
        label: button.textContent!.trim(),
        off: button.getAttribute('aria-disabled') === 'true',
        asked: window.asked,
        live: window.tracks.filter((track) => track.readyState === 'live').length,
      };
    });
  const AUDIO = '/morse-code-audio-translator/';
  const generator = () => scriptsOf(AUDIO).find((src) => src.includes('AudioGenerator'))!;
  const OFF = { label: 'Start listening', off: true, asked: 0, live: 0 };

  it.each(CASES)('%s without %s (%s): no press on a waiting button does anything', async (route, _name, how, src) => {
    await openWithout(route, src, how);
    const pressed = await page.evaluate(async () => {
      const main = document.querySelector('main')!;
      const changes: string[] = [];
      const watch = new MutationObserver((records) => {
        for (const { target, type } of records) changes.push(`${type} ${(target as Element).tagName ?? target.nodeName}`);
      });
      watch.observe(main, { childList: true, attributes: true, characterData: true, subtree: true });
      const waiting = [...main.querySelectorAll<HTMLButtonElement>('button[aria-disabled="true"]')];
      for (const button of waiting) {
        button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1 }));
        button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1 }));
        for (const [key, code] of [['Enter', 'Enter'], [' ', 'Space']] as const) {
          button.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
          button.dispatchEvent(new KeyboardEvent('keyup', { key, code, bubbles: true, cancelable: true }));
        }
        button.click();
      }
      await new Promise((done) => setTimeout(done, 100));
      watch.disconnect();
      return { buttons: waiting.length, changes, sounds: window.sounds.length, asked: window.asked };
    });
    expect(pressed.buttons).toBeGreaterThan(2);
    expect(pressed).toEqual({ buttons: pressed.buttons, changes: [], sounds: 0, asked: 0 });
  });

  it.each(['late', 'missing'] as const)('Start listening is really off while the generator script is %s', async (how) => {
    await openWithout(AUDIO, generator(), how);
    expect(await mic()).toEqual(OFF);
    for (let tap = 0; tap < 4; tap += 1) await touch('[data-mic-toggle]');
    await page.focus('[data-mic-toggle]');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await touch('.modes [data-mode="generate"]');
    await touch('.modes [data-mode="decode"]');
    await page.waitForTimeout(150);
    expect(await mic()).toEqual(OFF);
  });

  it('Start listening works at the first touch after the wait, and Generate lets go of it at once', async () => {
    await openWithout(AUDIO, generator(), 'late');
    await touch('[data-mic-toggle]');
    arrive();
    await page.waitForFunction(() => !document.querySelector('main [aria-disabled]'));
    // The early touch is not kept for later.
    await page.waitForTimeout(200);
    expect(await mic()).toEqual({ ...OFF, off: false });
    for (const asked of [1, 2]) {
      await touch('[data-mic-toggle]');
      await expect.poll(mic).toEqual({ label: 'Stop listening', off: false, asked, live: 1 });
      const live = await page.evaluate(() => {
        document.querySelector<HTMLButtonElement>('.modes [data-mode="generate"]')!.click();
        return window.tracks.filter((track) => track.readyState === 'live').length;
      });
      expect(live).toBe(0);
      await touch('.modes [data-mode="decode"]');
    }
  });

  it('the decoder lets go of the microphone without the script of the tabs', async () => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(() => {
      window.tracks = [];
      navigator.mediaDevices.getUserMedia = async () => {
        const { stream } = new AudioContext().createMediaStreamDestination();
        window.tracks.push(...stream.getTracks());
        return stream;
      };
    });
    await page.route(site.url(AUDIO), async (request) => {
      const response = await request.fetch();
      const html = await response.text();
      const tabs = html.match(/<script type="module">(?:(?!<\/script>)[\s\S])*data-audio-translator[\s\S]*?<\/script>/)![0];
      await request.fulfill({ response, body: html.replace(tabs, '') });
    });
    await page.goto(site.url(AUDIO), { waitUntil: 'networkidle' });
    await page.click('[data-mic-toggle]');
    await expect.poll(async () => (await page.evaluate(() => window.tracks.map((track) => track.readyState)))).toEqual(['live']);
    await page.click('.modes [data-mode="generate"]');
    expect(await page.evaluate(() => window.tracks.map((track) => track.readyState))).toEqual(['ended']);
    // The tab opens by itself. What its script adds is missing, so that was really absent.
    expect(await page.isVisible('[data-gen-text]')).toBe(true);
    expect(await page.getAttribute('[data-config]', 'id')).toBeNull();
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

  const asked = () => page.evaluate(() => (window as Window & { asked?: number }).asked ?? 0);
  const countRequestsForTheMicrophone = () =>
    page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () => {
        (window as Window & { asked?: number }).asked = 1;
        return Promise.reject(new DOMException('no', 'NotAllowedError'));
      };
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

  it('opens Generate at the touch, and it works once the scripts are there', async () => {
    await openEarly('/morse-code-audio-translator/');
    await countRequestsForTheMicrophone();
    await touch('.modes [data-mode="generate"]');
    expect(await page.isVisible('[data-gen-text]')).toBe(true);
    expect(await page.isVisible('[data-audio-decoder]')).toBe(false);
    await page.fill('[data-gen-text]', 'EE');
    const places = () => page.evaluate(() => [...document.querySelectorAll('[data-gen-text], [data-gen-play]')].map((part) => part.getBoundingClientRect().top));
    const before = await places();
    await ready();
    await expect.poll(() => page.getAttribute('[data-gen-play]', 'aria-disabled')).toBeNull();
    expect(await places()).toEqual(before);
    expect(await page.isVisible('[data-gen-text]')).toBe(true);
    await touch('[data-gen-play]');
    await expect.poll(() => page.evaluate(() => window.sounds.length)).toBeGreaterThan(0);
    await touch('.modes [data-mode="decode"]');
    expect(await page.isVisible('[data-audio-decoder]')).toBe(true);
    expect(await asked()).toBe(0);
  });

  it.each(['/', '/morse-code-image-translator/'])('%s: Tap and Mic show their place at the touch, and the last one picked opens in it', async (route) => {
    await openEarly(route);
    await countRequestsForTheMicrophone();
    const mode = (value: string) => `label:has([value="${value}"])`;
    const place = () =>
      page.locator('.vt-opening').evaluate((box) => ({ height: Math.round(box.getBoundingClientRect().height), says: getComputedStyle(box, '::before').content }));
    const fieldTop = () => page.locator('#translator-text').evaluate((field) => Math.round(field.getBoundingClientRect().top + scrollY));
    const height = (mount: string) => page.locator(mount).evaluate((panel) => Math.round(panel.getBoundingClientRect().height));
    expect((await place()).height).toBe(0);
    await touch(mode('tap-input'));
    expect(await place()).toEqual({ height: 265, says: '"Loading Tap…"' });
    await touch(mode('mic-listen'));
    expect(await place()).toEqual({ height: 245, says: '"Loading Mic…"' });
    await touch(mode('text-to-morse'));
    expect((await place()).height).toBe(0);
    await touch(mode('tap-input'));
    const before = await fieldTop();
    await ready();
    await page.waitForSelector('[data-tap-pad]');
    expect((await place()).height).toBe(0);
    expect(Math.abs((await fieldTop()) - before)).toBeLessThan(2);
    expect(await page.locator('[data-mic-mount]').isVisible()).toBe(false);
    expect(await asked()).toBe(0);
    // Tall enough on every width, so nothing jumps.
    for (const [value, mount] of [['tap-input', '[data-tap-mount]'], ['mic-listen', '[data-mic-mount]']] as const) {
      await page.locator(`input[value="${value}"]`).check({ force: true });
      for (const width of [320, 360, 430, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const real = await height(mount);
        await page.locator(mount).evaluate((panel: HTMLElement) => (panel.hidden = true));
        expect(Math.abs((await place()).height - real), `${value} at ${width}`).toBeLessThan(4);
        await page.locator(mount).evaluate((panel: HTMLElement) => (panel.hidden = false));
      }
    }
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
