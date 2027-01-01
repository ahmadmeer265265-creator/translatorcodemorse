import { readFileSync } from 'node:fs';
import { devices, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { openDist, type DistBrowser } from '../test-support/dist-browser';

it('launches the root route with separate standard and maskable icons', () => {
  const manifest = JSON.parse(readFileSync('dist/site.webmanifest', 'utf8'));
  expect(manifest).toMatchObject({ start_url: '/', id: '/', scope: '/', display: 'standalone' });
  expect(manifest.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ sizes: '192x192', purpose: 'any' }),
    expect.objectContaining({ sizes: '512x512', purpose: 'any' }),
    expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
  ]));
  for (const icon of manifest.icons) {
    const bytes = readFileSync('dist' + icon.src);
    expect(bytes.toString('ascii', 1, 4)).toBe('PNG');
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)].join('x')).toBe(icon.sizes);
  }
});

describe('install banner on a mobile screen', () => {
  let site: DistBrowser;
  let page: Page;
  beforeAll(async () => { site = await openDist(); }, 30000);
  afterEach(async () => { await page?.close(); });
  afterAll(async () => { await site.close(); });

  it('upgrades Chrome instructions to a one-use prompt and respects dismissal', async () => {
    page = await site.browser.newPage({ ...devices['Pixel 5'] });
    await page.goto(site.url('/'));
    await page.waitForSelector('#app-install', { timeout: 6000 });
    expect(await page.textContent('#app-install')).toBe('How to add');
    const prevented = await page.evaluate(() => {
      const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => { sessionStorage.calls = Number(sessionStorage.calls || 0) + 1; },
        userChoice: Promise.resolve({ outcome: 'dismissed' }),
      });
      return !window.dispatchEvent(event);
    });
    expect(prevented).toBe(true);
    expect((await page.textContent('#app-install'))?.trim()).toBe('Install');
    expect(await page.evaluate(() => sessionStorage.calls)).toBeUndefined();
    await page.tap('#app-install');
    expect(await page.evaluate(() => sessionStorage.calls)).toBe('1');
    expect(await page.locator('#app-banner').count()).toBe(0);
    await page.reload();
    await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt')));
    expect(await page.locator('#app-banner').count()).toBe(0);
  }, 15000);

  it('keeps the menu and inputs clear, and shows Safari instructions', async () => {
    page = await site.browser.newPage({ ...devices['iPhone 13'], viewport: { width: 320, height: 640 } });
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: false }));
    await page.goto(site.url('/'));
    await page.waitForSelector('#app-banner', { timeout: 4000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.focus('#translator-text');
    expect(await page.isVisible('#app-banner')).toBe(false);
    await page.locator('#translator-text').blur();
    await page.tap('[data-nav-tools] summary');
    expect(await page.isVisible('#app-banner')).toBe(false);
    await page.tap('[data-nav-tools] summary');
    await page.tap('#app-install');
    expect(await page.isVisible('#app-help [data-safari]')).toBe(true);
    expect(await page.isVisible('#app-help [data-chrome]')).toBe(false);
    await page.tap('#app-help button');
    await page.waitForSelector('#app-banner', { state: 'detached' });
  }, 15000);

  it('does not advertise installation inside the installed app', async () => {
    page = await site.browser.newPage({ ...devices['iPhone 13'] });
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.goto(site.url('/'));
    await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt')));
    expect(await page.locator('#app-banner').count()).toBe(0);
  });
});
