import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { openDist, type DistBrowser } from '../../test-support/dist-browser';

type CameraWindow = Window & { tracks: MediaStreamTrack[] };

/** The camera is on only while its panel is in view. Runs against dist/, so build first. */
describe('image translator camera', () => {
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

  const live = () =>
    page.evaluate(() => (window as unknown as CameraWindow).tracks.filter((track) => track.readyState === 'live').length);
  const open = async () => {
    page = await site.browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(() => {
      const tracks: MediaStreamTrack[] = ((window as unknown as CameraWindow).tracks = []);
      navigator.mediaDevices.getSupportedConstraints = () => ({ facingMode: true });
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height);
        const stream = canvas.captureStream();
        tracks.push(...stream.getTracks());
        return stream;
      };
    });
    await page.goto(site.url('/morse-code-image-translator/'), { waitUntil: 'networkidle' });
    expect(await live()).toBe(0);
    await page.click('button[data-camera]');
    await page.waitForSelector('[data-camera-panel]:not([hidden])');
    expect(await live()).toBe(1);
  };

  it('stops on Cancel', async () => {
    await open();
    await page.click('[data-camera-cancel]');
    expect(await live()).toBe(0);
  });

  it('stops when the tab is hidden', async () => {
    await open();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await live()).toBe(0);
    expect(await page.isVisible('[data-camera-panel]')).toBe(false);
  });
});
