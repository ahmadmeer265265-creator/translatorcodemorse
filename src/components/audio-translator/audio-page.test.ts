import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { openDist, type DistBrowser } from '../../test-support/dist-browser';

const ROUTE = '/morse-code-audio-translator/';
/** For a test that listens to Morse and plays it, second for second. */
const IN_REAL_TIME = 20_000;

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

  type Heard = { tracks: MediaStreamTrack[]; tones: { hz: number; from: number; to: number }[] };

  /** A microphone that hears Morse, `wait` ms after it was asked for. Tones that the page plays are noted. */
  const withMicrophone = async (morse: string, { hz = 650, wpm = 20, wait = 0 } = {}) => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(
      ({ morse, hz, unit, wait }) => {
        const heard = Object.assign(window, { tracks: [], tones: [] }) as Window & Heard;
        const { start, stop } = OscillatorNode.prototype;
        const note = new WeakMap<OscillatorNode, Heard['tones'][number]>();
        OscillatorNode.prototype.start = function (from = 0) {
          note.set(this, { hz: this.frequency.value, from, to: 0 });
          heard.tones.push(note.get(this)!);
          start.call(this, from);
        };
        OscillatorNode.prototype.stop = function (to = 0) {
          note.get(this)!.to ||= to;
          stop.call(this, to);
        };
        navigator.mediaDevices.getUserMedia = async () => {
          await new Promise((done) => setTimeout(done, wait));
          const audio = new AudioContext();
          await audio.resume();
          const buffer = audio.createBuffer(1, audio.sampleRate * (morse.length * 3 * unit + 2), audio.sampleRate);
          const samples = buffer.getChannelData(0);
          let time = 0.3;
          for (const sign of morse) {
            const length = sign === '.' ? unit : sign === '-' ? 3 * unit : 0;
            for (let i = 0; i < length * audio.sampleRate; i += 1) {
              samples[Math.round(time * audio.sampleRate) + i] = 0.2 * Math.sin((2 * Math.PI * hz * i) / audio.sampleRate);
            }
            time += length ? length + unit : 2 * unit;
          }
          const source = audio.createBufferSource();
          const output = audio.createMediaStreamDestination();
          source.buffer = buffer;
          source.connect(output);
          source.start();
          heard.tracks.push(...output.stream.getTracks());
          return output.stream;
        };
      },
      { morse, hz, unit: 1.2 / wpm, wait },
    );
    await page.goto(site.url(ROUTE), { waitUntil: 'networkidle' });
  };
  const text = async () => (await page.inputValue('[data-output="decode"]')).trim();
  const microphones = () => page.evaluate(() => (window as unknown as Heard).tracks.filter((track) => track.readyState === 'live').length);
  const setPitch = async (hz: number) => {
    await page.fill('[data-cfg-freq]', String(hz));
    await page.press('[data-cfg-freq]', 'Tab');
  };

  it('a pitch set by hand is the only one the microphone reads, also when it is set while listening', async () => {
    await withMicrophone('... --- ... ... --- ... ... --- ...', { hz: 1500 });
    await page.click('[data-config] summary');
    await page.locator('[data-cfg-aft]').uncheck({ force: true });
    await setPitch(650);
    await page.click('[data-mic-toggle]');
    // The needle shows all that arrives, also what is not read.
    await expect.poll(async () => Number(await page.getAttribute('[data-mic-meter]', 'aria-valuenow'))).toBeGreaterThan(20);
    await page.waitForTimeout(2600);
    expect(await text()).toBe('');
    await setPitch(1500);
    await expect.poll(text, { timeout: 6000 }).toMatch(/S/);
    await page.click('[data-mic-toggle]');
    expect(await microphones()).toBe(0);
  }, IN_REAL_TIME);

  it('reads on while the page is touched again and again', async () => {
    await withMicrophone('... --- ...');
    await page.click('[data-mic-toggle]');
    // The drawing waits after every touch. The reading may not.
    const touches = await page.evaluate(async () => {
      let count = 0;
      for (const end = performance.now() + 3200; performance.now() < end; count += 1) {
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        await new Promise((done) => setTimeout(done, 150));
      }
      return count;
    });
    expect(touches).toBeGreaterThan(10);
    await expect.poll(text).toBe('SOS');
  }, IN_REAL_TIME);

  it('switches off the settings that the chosen source does not use', async () => {
    await open();
    await page.click('[data-config] summary');
    const off = () =>
      page.locator('[data-config] input[type="number"]:disabled').evaluateAll((all) => all.map((input) => input.closest('label')!.innerText.split('\n')[0]));
    expect(await off()).toEqual(['Freq (Hz)', 'Filter Q', 'Vol dB Min File only', 'Vol dB Max File only']);
    await page.locator('[data-cfg-aft]').uncheck({ force: true });
    expect(await off()).toEqual(['Vol dB Min File only', 'Vol dB Max File only']);
    await page.locator('[data-source][value="file"]').check({ force: true });
    expect(await off()).toEqual([]);
    await page.locator('[data-cfg-aft]').check({ force: true });
    expect(await off()).toEqual(['Freq (Hz)']);
  });

  const waysOut: [string, string][] = [
    ['Stop', `document.querySelector('[data-mic-toggle]').click()`],
    ['Generate', `document.querySelector('.modes [data-mode="generate"]').click()`],
    ['the file source', `document.querySelector('[data-source][value="file"]').click()`],
    ['Try SOS', `document.querySelector('[data-sample]').click()`],
    ['a hidden tab', `Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange'))`],
    ['leaving the page', `dispatchEvent(new Event('pagehide'))`],
  ];

  it.each(waysOut)('%s switches the microphone off at once, and one that is still being asked for never comes on', async (_, leave) => {
    await withMicrophone('... --- ...');
    await page.click('[data-mic-toggle]');
    await expect.poll(microphones).toBe(1);
    // Looked at before anything else on the page gets a turn.
    expect(await page.evaluate(`${leave}; tracks[0].readyState`)).toBe('ended');
    await page.close();
    await withMicrophone('... --- ...', { wait: 400 });
    await page.click('[data-mic-toggle]');
    await page.evaluate(leave);
    await expect.poll(() => page.evaluate(() => (window as unknown as Heard).tracks.length)).toBe(1);
    expect(await microphones()).toBe(0);
    expect((await page.textContent('[data-mic-toggle]'))!.trim()).toBe('Start listening');
  }, IN_REAL_TIME);

  const replay = () => page.locator('[data-mic-replay]');
  const listenTo = async (wanted: string) => {
    await page.click('[data-mic-toggle]');
    await expect.poll(text, { timeout: 8000 }).toBe(wanted);
    await page.waitForTimeout(700);
    expect(await replay().isVisible()).toBe(false);
    await page.click('[data-mic-toggle]');
  };
  const tones = () => page.evaluate(() => (window as unknown as Heard).tones.filter((tone) => tone.hz === 600));

  it('plays what the microphone read as clean Morse, at the speed set by hand', async () => {
    await withMicrophone('... --- ...', { wpm: 15 });
    expect(await replay().isVisible()).toBe(false);
    await page.click('[data-config] summary');
    await page.fill('[data-cfg-wpm]', '15');
    await page.press('[data-cfg-wpm]', 'Tab');
    await listenTo('SOS');
    expect(await microphones()).toBe(0);
    expect(await tones()).toEqual([]);
    await replay().click();
    expect(await replay().getAttribute('aria-label')).toBe('Stop decoded Morse');
    await expect.poll(() => replay().getAttribute('aria-label'), { timeout: 8000 }).toBe('Play decoded Morse');
    const played = await tones();
    expect(played.map(({ from, to }) => Math.round((to - from) * 1000))).toEqual([80, 80, 80, 240, 240, 240, 80, 80, 80]);
    const gaps = played.slice(1).map(({ from }, i) => Math.round((from - played[i]!.to) * 1000));
    expect(gaps).toEqual([80, 80, 240, 80, 80, 240, 80, 80]);
    // It never listens again by itself, and stays where the visitor was.
    expect(await page.evaluate(() => (window as unknown as Heard).tracks.length)).toBe(1);
    expect(await page.getAttribute('.modes [data-mode="decode"]', 'aria-pressed')).toBe('true');
    expect(await text()).toBe('SOS');
  }, IN_REAL_TIME);

  it('stops and repeats on request, and falls silent with a new listen, another source, Generate and a hidden tab', async () => {
    await withMicrophone('...');
    await listenTo('S');
    // Without a speed set by hand it plays at 20 WPM.
    await replay().click();
    await expect.poll(tones).toHaveLength(3);
    expect((await tones()).map(({ from, to }) => Math.round((to - from) * 1000))).toEqual([60, 60, 60]);
    await replay().click();
    expect((await replay().innerText()).trim()).toBe('Play');
    for (const [, leave] of waysOut.filter(([way]) => /Generate|file|hidden/.test(way))) {
      await page.evaluate(`document.querySelector('.modes [data-mode="decode"]').click(); document.querySelector('[data-source][value="mic"]').click()`);
      expect(await replay().isVisible()).toBe(true);
      await replay().click();
      expect((await replay().innerText()).trim()).toBe('Stop');
      await page.evaluate(leave);
      expect((await replay().textContent())!.trim()).toBe('Play');
    }
    await replay().click();
    await page.click('[data-mic-toggle]');
    expect(await replay().isVisible()).toBe(false);
    expect((await replay().textContent())!.trim()).toBe('Play');
  }, IN_REAL_TIME);

  it('never starts to play after it was stopped while the sound was still opening', async () => {
    await withMicrophone('...');
    await listenTo('S');
    await page.evaluate(() => {
      const { resume } = AudioContext.prototype;
      AudioContext.prototype.resume = async function () {
        await new Promise((done) => setTimeout(done, 300));
        return resume.call(this);
      };
    });
    await replay().click();
    await replay().click();
    await page.waitForTimeout(600);
    expect(await tones()).toEqual([]);
    expect((await replay().innerText()).trim()).toBe('Play');
  });

  it('offers nothing to play when the microphone heard nothing', async () => {
    await withMicrophone('');
    await page.click('[data-mic-toggle]');
    await page.waitForTimeout(900);
    await page.click('[data-mic-toggle]');
    expect(await replay().isVisible()).toBe(false);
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
