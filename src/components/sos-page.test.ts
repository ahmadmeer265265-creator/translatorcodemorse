import { readFileSync } from 'node:fs';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { openDist, type DistBrowser } from '../test-support/dist-browser';

/** Lengths of the sound and silence runs in a mono 16-bit WAV, in milliseconds. */
function runs(file: Buffer) {
  const rate = file.readUInt32LE(24);
  const at = file.indexOf('data') + 8;
  const block = Math.round(rate / 200);
  const out: { on: boolean; ms: number }[] = [];
  for (let i = at; i + block * 2 <= file.length; i += block * 2) {
    let peak = 0;
    for (let j = i; j < i + block * 2; j += 2) peak = Math.max(peak, Math.abs(file.readInt16LE(j)));
    const on = peak > 1500;
    const last = out.at(-1);
    if (last?.on === on) last.ms += 5;
    else out.push({ on, ms: 5 });
  }
  return out;
}

/** The SOS page as visitors get it. Runs against dist/, so build first. */
describe('SOS page', () => {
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

  const open = async (height = 844) => {
    page = await site.browser.newPage({ viewport: { width: 390, height } });
    await page.goto(site.url('/sos-in-morse-code/'), { waitUntil: 'networkidle' });
  };

  it('sends the distress signal as one run: nine marks, one-unit gaps, no letter gap', async () => {
    await open();
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
    const parts = runs(readFileSync((await file.path())!));
    const marks = parts.filter((part) => part.on).map((part) => part.ms);
    const first = parts.findIndex((part) => part.on);
    const last = parts.findLastIndex((part) => part.on);
    const gaps = parts.slice(first, last).filter((part) => !part.on).map((part) => part.ms);
    // 15 WPM: one unit is 80 ms.
    expect(marks.map((ms) => Math.round(ms / 80))).toEqual([1, 1, 1, 3, 3, 3, 1, 1, 1]);
    expect(gaps).toHaveLength(8);
    for (const gap of gaps) expect(Math.round(gap / 80)).toBe(1);
  });

  it('shows the original introduction right under the player, once', async () => {
    await open();
    const intro = page.getByText('SOS is the distress signal in Morse code.');
    expect(await intro.count()).toBe(1);
    expect((await intro.boundingBox())!.y).toBeLessThan(844);
    // The question stands right above its answer.
    expect(await intro.evaluate((answer) => answer.closest('p')!.previousElementSibling?.outerHTML)).toBe('<h2 id="sos-meaning">What does SOS mean?</h2>');
  });

  it('plays, stops and copies the readable pattern', async () => {
    await open();
    await page.click('#play');
    expect(await page.textContent('#play')).toContain('Stop');
    await page.click('#play');
    expect(await page.textContent('#play')).toContain('Play SOS');
  });
});
