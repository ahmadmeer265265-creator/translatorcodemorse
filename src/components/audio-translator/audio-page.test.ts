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
    expect(await page.isVisible('text=Audio file')).toBe(true);
    expect(await page.isVisible('[data-sample]')).toBe(true);
    expect(await page.isVisible('[data-gen-text]')).toBe(false);
    expect(await page.evaluate(() => (window as Window & { asked?: number }).asked)).toBe(0);
  });

  it('Try SOS reads the recording of the three letters, without the microphone', async () => {
    await open();
    const requests: string[] = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await page.click('[data-sample]');
    await expect.poll(() => page.inputValue('[data-output="decode"]')).toBe('SOS');
    await expect.poll(() => page.textContent('[data-readout]')).toBe('Decoded');
    expect(requests).toEqual(['/sos-example.wav']);
    expect(await page.isChecked('[data-source][value="file"]')).toBe(true);
    expect(await page.textContent('[data-file-name]')).toContain('SOS.wav');
    expect(await page.evaluate(() => (window as Window & { asked?: number }).asked)).toBe(0);
    // The picture of the sound is drawn from the recording: three short, three long and three short marks.
    const marks = await page.locator('[data-spectrogram]').evaluate((element) => {
      const canvas = element as HTMLCanvasElement;
      const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      const rows = Array.from({ length: height }, (_, y) => {
        let dark = 0;
        for (let x = 0; x < width; x += 1) if (data[(y * width + x) * 4 + 3]! > 200) dark += 1;
        return dark;
      });
      const y = rows.indexOf(Math.max(...rows));
      const lengths: number[] = [];
      for (let x = 0, run = 0; x <= width; x += 1) {
        if (x < width && data[(y * width + x) * 4 + 3]! > 200) run += 1;
        else if (run) {
          lengths.push(run);
          run = 0;
        }
      }
      return lengths;
    });
    expect(marks).toHaveLength(9);
    const dash = Math.max(...marks);
    expect(marks.map((length) => (length > dash / 2 ? '-' : '.')).join('')).toBe('...---...');
  });

  it('leaves the visitor alone when Generate is opened while the recording is still on its way', async () => {
    await open();
    let arrive = () => {};
    const gate = new Promise<void>((done) => (arrive = done));
    await page.route('**/sos-example.wav', async (request) => {
      await gate;
      await request.continue();
    });
    await page.click('[data-sample]');
    await generate();
    arrive();
    await page.waitForTimeout(300);
    expect(await page.isVisible('[data-gen-text]')).toBe(true);
    expect(await page.isChecked('[data-source][value="mic"]')).toBe(true);
    await page.click('.modes [data-mode="decode"]');
    expect(await page.inputValue('[data-output="decode"]')).toBe('');
    expect(await page.isEnabled('[data-sample]')).toBe(true);
  });

  it('the needle follows the microphone and rests when it stops', async () => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext();
        const tone = audio.createOscillator();
        const volume = audio.createGain();
        volume.gain.value = 0.18;
        const { stream } = tone.connect(volume).connect(audio.createMediaStreamDestination()) as MediaStreamAudioDestinationNode;
        tone.start();
        return stream;
      };
    });
    await page.goto(site.url(ROUTE), { waitUntil: 'networkidle' });
    const angle = () => page.locator('.dial .pointer').evaluate((needle) => Number((needle as SVGElement).style.transform.match(/-?[\d.]+/)?.[0] ?? -34));
    const level = async () => Number(await page.getAttribute('[data-mic-meter]', 'aria-valuenow'));
    await page.click('[data-mic-toggle]');
    // About half of full scale. The needle turns 68 degrees from 0 to 100 and stands upright at 50.
    await expect.poll(level).toBeGreaterThan(40);
    expect(await level()).toBeLessThan(65);
    expect(Math.abs((await angle()) - ((await level()) * 0.68 - 34))).toBeLessThan(2);
    expect(await page.textContent('[data-readout]')).toMatch(/Listening/);
    await page.click('[data-mic-toggle]');
    expect(await level()).toBe(0);
    expect(await angle()).toBe(-34);
    expect((await page.textContent('[data-mic-toggle]'))!.trim()).toBe('Start listening');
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
