/**
 * Phase 4 repro: audio-translator Start listening + homepage Share.
 * Chromium fake mic: --use-fake-ui-for-media-stream --use-fake-device-for-media-stream
 */
import { chromium } from 'playwright';

const origin = process.argv[2] || 'http://127.0.0.1:8788';

const browser = await chromium.launch({
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const context = await browser.newContext({ permissions: ['microphone', 'clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const consoleLines = [];
const network = [];
page.on('console', (msg) => consoleLines.push(`${msg.type()}: ${msg.text()}`));
page.on('pageerror', (err) => consoleLines.push(`pageerror: ${err.message}`));
page.on('request', (req) => {
  if (req.url().startsWith(origin) || req.resourceType() === 'media') {
    network.push(`${req.method()} ${req.resourceType()} ${req.url()}`);
  }
});

await page.goto(`${origin}/morse-code-audio-translator/`, { waitUntil: 'networkidle' });
const policy = await page.evaluate(() => document.featurePolicy?.allowsFeature?.('microphone') ?? document.permissionsPolicy?.allowsFeature?.('microphone') ?? 'no-api');
const secure = await page.evaluate(() => ({
  secure: window.isSecureContext,
  hasGum: Boolean(navigator.mediaDevices?.getUserMedia),
  protocol: location.protocol,
}));
console.log('page', page.url());
console.log('policy microphone allowed', policy);
console.log('secure/gum', JSON.stringify(secure));

const before = await page.locator('[data-mic-toggle]').innerText();
const errorBefore = await page.locator('[data-mic-error]').innerText();
const errorHiddenBefore = await page.locator('[data-mic-error]').evaluate((el) => el.classList.contains('hidden'));
console.log('before toggle', JSON.stringify({ before, errorBefore, errorHiddenBefore }));

await page.locator('[data-mic-toggle]').click();
await page.waitForTimeout(1500);

const after = await page.locator('[data-mic-toggle]').innerText();
const pressed = await page.locator('[data-mic-toggle]').getAttribute('aria-pressed');
const errorAfter = await page.locator('[data-mic-error]').innerText();
const errorHiddenAfter = await page.locator('[data-mic-error]').evaluate((el) => el.classList.contains('hidden'));
const status = await page.locator('[data-status]').innerText();
console.log('after click', JSON.stringify({ after, pressed, errorAfter, errorHiddenAfter, status }));

const gumProbe = await page.evaluate(async () => {
  const results = [];
  for (const [label, constraints] of [
    ['constrained', { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }],
    ['audio-true', { audio: true }],
  ]) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const tracks = stream.getAudioTracks().map((t) => ({ label: t.label, settings: t.getSettings() }));
      for (const t of stream.getTracks()) t.stop();
      results.push({ label, ok: true, tracks });
    } catch (error) {
      results.push({
        label,
        ok: false,
        name: error && error.name,
        message: String(error),
      });
    }
  }
  return results;
});
console.log('gum probe', JSON.stringify(gumProbe, null, 2));

await page.goto(`${origin}/`, { waitUntil: 'networkidle' });
await page.locator('#translator-text').fill('HI');
const shareBefore = await page.locator('[data-share-native] [data-t]').innerText();
await page.locator('[data-share-native]').click();
await page.waitForTimeout(800);
const shareAfter = await page.locator('[data-share-native] [data-t]').innerText();
const shareState = await page.locator('[data-share-native]').getAttribute('data-state');
const notice = await page.locator('#translator-notice').innerText();
const copyBefore = await page.locator('[data-share-copy] [data-t]').innerText();
await page.locator('[data-share-copy]').click();
await page.waitForTimeout(400);
const copyAfter = await page.locator('[data-share-copy] [data-t]').innerText();
const copyState = await page.locator('[data-share-copy]').getAttribute('data-state');
console.log('share', JSON.stringify({ shareBefore, shareAfter, shareState, notice, copyBefore, copyAfter, copyState }));

console.log('console', consoleLines);
console.log('network sample', network.slice(0, 20));
await browser.close();
