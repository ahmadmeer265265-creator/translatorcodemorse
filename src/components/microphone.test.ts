import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildAmericanTimeline } from '../lib/american-playback';
import { convertText } from '../lib/american-translator-ui';
import { encode } from '../lib/morse';
import { buildTimeline } from '../lib/morse-audio';
import { openDist, type DistBrowser } from '../test-support/dist-browser';

type Mic = { waitMs: number; refuse: string; tracks: MediaStreamTrack[]; contexts: AudioContext[] };
type MicWindow = Window & { mic: Mic };

const choose = (value: string, name: string) => (page: Page) =>
  page.locator(`input[name="${name}"][value="${value}"]`).check({ force: true });

const international = (text: string, wpm: number) => buildTimeline(encode(text).output, { wpm });
const american = (text: string, wpm: number) => buildAmericanTimeline(convertText(text).output, wpm);

const PAGES = [
  {
    route: '/',
    button: '[data-mic-toggle]',
    enter: choose('mic-listen', 'translator-mode'),
    leave: choose('text-to-morse', 'translator-mode'),
    heard: '#translator-text',
    timeline: international,
  },
  {
    route: '/morse-code-audio-translator/',
    button: '[data-mic-toggle]',
    enter: async () => {},
    leave: (page: Page) => page.click('.modes [data-mode="generate"]'),
    heard: '[data-output="decode"]',
    timeline: international,
  },
  {
    route: '/american-morse-code-translator/',
    button: '[data-mic]',
    enter: choose('listen', 'am-view'),
    leave: choose('type', 'am-view'),
    heard: '[data-heard]',
    timeline: american,
  },
];

/** No page may keep the microphone once the visitor has left it. Runs against dist/, so build first. */
describe.each(PAGES)('microphone on $route', ({ route, button, enter, leave, heard, timeline }) => {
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

  type Options = { waitMs?: number; refuse?: string; morse?: { on: boolean; ms: number }[] };
  const open = async (options: Options = {}) => {
    page = await site.browser.newPage({ viewport: { width: 1000, height: 900 } });
    await page.addInitScript(({ morse, ...settings }: Options) => {
      const mic: Mic = { waitMs: 0, refuse: '', tracks: [], contexts: [], ...settings };
      (window as unknown as MicWindow).mic = mic;
      const source = new AudioContext();
      const Native = window.AudioContext;
      window.AudioContext = class extends Native {
        constructor(...args: ConstructorParameters<typeof AudioContext>) {
          super(...args);
          mic.contexts.push(this);
        }
      };
      navigator.mediaDevices.getUserMedia = async () => {
        await new Promise((done) => setTimeout(done, mic.waitMs));
        if (mic.refuse) throw new DOMException('refused', mic.refuse);
        const room = source.createMediaStreamDestination();
        mic.tracks.push(...room.stream.getTracks());
        if (morse) {
          await source.resume();
          const tone = source.createOscillator();
          const level = new GainNode(source, { gain: 0 });
          tone.connect(level).connect(room);
          tone.start();
          let at = source.currentTime + 0.5;
          for (const { on, ms } of morse) {
            level.gain.setValueAtTime(on ? 0.4 : 0, at);
            at += ms / 1000;
          }
          level.gain.setValueAtTime(0, at);
        }
        return room.stream;
      };
    }, options);
    await page.goto(site.url(route), { waitUntil: 'networkidle' });
    await enter(page);
  };
  const held = () =>
    page.evaluate(() => {
      const { tracks, contexts } = (window as unknown as MicWindow).mic;
      return {
        tracks: tracks.filter((track) => track.readyState === 'live').length,
        contexts: contexts.filter((context) => context.state !== 'closed').length,
      };
    });
  const NOTHING = { tracks: 0, contexts: 0 };
  const listening = () => expect.poll(held).toEqual({ tracks: 1, contexts: 1 });
  const released = () => expect.poll(held).toEqual(NOTHING);

  it('listens after a tap, and releases on stop, again and again', async () => {
    await open();
    expect(await held()).toEqual(NOTHING);
    for (let round = 0; round < 3; round += 1) {
      await page.click(button);
      await listening();
      await page.click(button);
      await released();
    }
  });

  it('releases a permission that arrives after the visitor left', async () => {
    await open({ waitMs: 400 });
    await page.click(button);
    await leave(page);
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => (window as unknown as MicWindow).mic.tracks.length)).toBe(1);
    expect(await held()).toEqual(NOTHING);
  });

  it('releases when the visitor leaves while listening', async () => {
    await open();
    await page.click(button);
    await listening();
    await leave(page);
    await released();
  });

  it('never holds two microphones when the button is tapped quickly', async () => {
    await open({ waitMs: 300 });
    for (let tap = 0; tap < 5; tap += 1) await page.click(button);
    await page.waitForTimeout(600);
    await listening();
    await page.click(button);
    await released();
  });

  it.each(['visibilitychange', 'pagehide'])('releases on %s', async (event) => {
    await open();
    await page.click(button);
    await listening();
    await page.evaluate((name) => {
      if (name === 'pagehide') window.dispatchEvent(new Event(name));
      else {
        Object.defineProperty(document, 'hidden', { value: true });
        Object.defineProperty(document, 'visibilityState', { value: 'hidden' });
        document.dispatchEvent(new Event(name));
      }
    }, event);
    await released();
  });

  it('reads Morse sent at 20 WPM', async () => {
    const morse = timeline('PARIS SOS', 20).map(({ on, ms }) => ({ on, ms }));
    await open({ morse });
    await page.click(button);
    await page.waitForTimeout(morse.reduce((total, { ms }) => total + ms, 1500));
    await page.click(button);
    expect((await page.inputValue(heard)).trim()).toBe('PARIS SOS');
  }, 20_000);

  it('explains a refused permission and can try again', async () => {
    await open({ refuse: 'NotAllowedError' });
    await page.click(button);
    await expect.poll(() => page.textContent('[data-mic-error]')).toContain('denied');
    expect(await held()).toEqual(NOTHING);
    await page.evaluate(() => {
      (window as unknown as MicWindow).mic.refuse = '';
    });
    await page.click(button);
    await listening();
  });
});
