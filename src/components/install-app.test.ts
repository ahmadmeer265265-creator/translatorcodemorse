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

  it('waits for a real offer after the first tap, independently of the old guide', async () => {
    page = await site.browser.newPage({ ...devices['Pixel 5'] });
    await page.addInitScript(() => localStorage.setItem('morse.installLater', String(Date.now() + 86400000)));
    await page.goto(site.url('/'));
    await page.tap('h1');
    expect(await page.locator('#app-banner').count()).toBe(0);
    const prevented = await page.evaluate(() => {
      const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => { sessionStorage.calls = Number(sessionStorage.calls || 0) + 1; },
        userChoice: Promise.resolve({ outcome: 'dismissed' }),
      });
      return !window.dispatchEvent(event);
    });
    expect(prevented).toBe(false);
    expect(await page.isVisible('#app-banner')).toBe(true);
    expect(await page.locator('#app-help').count()).toBe(0);
    expect((await page.textContent('#app-install'))?.trim()).toBe('Install');
    expect(await page.evaluate(() => sessionStorage.calls)).toBeUndefined();
    await page.tap('#app-install');
    expect(await page.evaluate(() => sessionStorage.calls)).toBe('1');
    expect(await page.locator('#app-banner').count()).toBe(0);
    await page.reload();
    await page.evaluate(() => window.dispatchEvent(Object.assign(
      new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => {} },
    )));
    expect(await page.locator('#app-banner').count()).toBe(0);
  }, 15000);

  it('shows no Android instructions after two seconds and ignores unusable events', async () => {
    page = await site.browser.newPage({ ...devices['Pixel 5'] });
    await page.goto(site.url('/'));
    await page.waitForTimeout(2300);
    expect(await page.locator('#app-banner').count()).toBe(0);
    const allowed = await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })));
    expect(allowed).toBe(true);
    expect(await page.locator('#app-banner').count()).toBe(0);
  }, 10000);

  it('leaves Chrome promotion enabled and keeps Install visible after scrolling', async () => {
    page = await site.browser.newPage({ ...devices['Pixel 5'] });
    await page.goto(site.url('/'));
    await page.evaluate(() => window.scrollTo(0, 480));
    const allowed = await page.evaluate(() => window.dispatchEvent(Object.assign(
      new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => {} },
    )));
    expect(allowed).toBe(true);
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
    expect(await page.isVisible('#app-install')).toBe(true);
    await page.tap('#app-close');
    expect(await page.isVisible('#app-banner')).toBe(false);
  }, 10000);

  it('never substitutes menu instructions for a missing or expired Android offer', async () => {
    page = await site.browser.newPage({ ...devices['Pixel 5'] });
    await page.goto(site.url('/#install'));
    expect(await page.locator('#app-banner').count()).toBe(0);
    const allowed = await page.evaluate(() => window.dispatchEvent(Object.assign(
      new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => { throw new DOMException('Expired', 'InvalidStateError'); },
      },
    )));
    expect(allowed).toBe(true);
    await page.tap('#app-install');
    expect(await page.isVisible('#app-banner')).toBe(false);
    expect(await page.isVisible('#app-help')).toBe(false);
    expect(await page.evaluate(() => localStorage.getItem('morse.nativeInstallLater'))).toBeNull();
  }, 10000);

  it('activates the worker without caching pages or affecting navigation', async () => {
    page = await site.browser.newPage({ ...devices['Pixel 5'] });
    await page.goto(site.url('/'));
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 4500 });
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(site.url('/install-worker.js'));
    const article = await page.goto(site.url('/sos-in-morse-code/'));
    expect(article?.status()).toBe(200);
    expect(article?.fromServiceWorker()).toBe(false);
    expect(await page.evaluate(() => caches.keys())).toEqual([]);
    await page.context().setOffline(true);
    try {
      const offline = await page.goto(site.url('/'));
      expect(offline?.status()).toBe(503);
      expect(await page.textContent('h1')).toContain('offline');
    } finally {
      await page.context().setOffline(false);
    }
    const online = await page.reload();
    expect(online?.status()).toBe(200);
    expect(await page.locator('#translator-text').count()).toBe(1);
  }, 15000);

  it('only displays the local status report on the explicit preview test link', async () => {
    page = await site.browser.newPage({ ...devices['Pixel 5'] });
    await page.goto(site.url('/'));
    expect(await page.locator('#install-status').count()).toBe(0);
    await page.goto(site.url('/?install-check'));
    await page.waitForSelector('#install-status');
    expect(await page.textContent('#install-status')).toContain('No signal yet');
    await page.evaluate(() => window.dispatchEvent(Object.assign(
      new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => {} },
    )));
    expect(await page.textContent('#install-status')).toContain('No signal yet');
    await page.tap('#install-status button');
    expect(await page.locator('#install-status').count()).toBe(0);
  }, 10000);

  it('retains a landscape offer when rotating the phone', async () => {
    page = await site.browser.newPage({ ...devices['Pixel 5'], viewport: { width: 851, height: 393 } });
    await page.goto(site.url('/'));
    await page.evaluate(() => window.dispatchEvent(Object.assign(
      new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => {} },
    )));
    expect(await page.isVisible('#app-install')).toBe(false);
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForSelector('#app-install', { timeout: 3000 });
  }, 10000);

  it('keeps a delayed native offer through typing and clears it after installation', async () => {
    page = await site.browser.newPage({ ...devices['Pixel 5'] });
    await page.goto(site.url('/'));
    await page.fill('#translator-text', 'SOS');
    await page.evaluate(() => window.dispatchEvent(Object.assign(
      new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => {} },
    )));
    expect(await page.isVisible('#app-banner')).toBe(false);
    await page.locator('#translator-text').blur();
    await page.waitForSelector('#app-install', { timeout: 4000 });
    expect(await page.inputValue('#translator-morse')).toBe('... --- ...');
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    expect(await page.locator('#app-banner').count()).toBe(0);
  }, 10000);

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
    await page.evaluate(() => window.dispatchEvent(Object.assign(
      new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => {} },
    )));
    expect(await page.locator('#app-banner').count()).toBe(0);
  });
});
