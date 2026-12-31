import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import type { Page } from 'playwright';
import { MORSE_ALPHABET } from '../lib/morse';
import { openDist, type DistBrowser } from '../test-support/dist-browser';
// @ts-expect-error .astro imports are resolved by the Astro Vite plugin
import Footer from './Footer.astro';

const code = (char: string) => MORSE_ALPHABET.find((entry) => entry.char === char)!.code;
const render = async (): Promise<string> => (await AstroContainer.create()).renderToString(Footer as never);
const links = (html: string) =>
  [...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(([tag, href, inner]) => [
    href,
    inner!.replace(/<[^>]+>/g, '').trim() || tag.match(/aria-label="([^"]+)"/)?.[1],
  ]);
/** Reads the drawn dots and dashes back. */
const signs = (html: string) =>
  [...html.matchAll(/<span class="morse-mark"[^>]*>([\s\S]*?)<\/span>/g)].map(([, inner]) =>
    [...inner!.matchAll(/<(i|b)\b([^>]*)>/g)].map(([, tag, rest]) => (tag === 'b' ? ' ' : rest!.includes('dah') ? '-' : '.')).join(''),
  );

describe('footer', () => {
  it('keeps every link of the old footer, in three groups', async () => {
    const html = await render();
    const group = (id: string) => links(html.slice(html.indexOf(`aria-labelledby="footer-${id}"`)).split('</nav>')[0]!);
    expect(group('tools')).toEqual([
      ['/', 'Home'],
      ['/morse-code-audio-translator/', 'Audio'],
      ['/morse-code-image-translator/', 'Image'],
      ['/american-morse-code-translator/', 'American'],
      ['/morse-code-machine/', 'Machine'],
    ]);
    expect(group('guides').filter(([href]) => href !== '/blog/')).toEqual([
      ['/morse-code-alphabet/', 'Alphabet'],
      ['/morse-code-numbers/', 'Numbers'],
      ['/sos-in-morse-code/', 'SOS'],
      ['/morse-code-speed-statistics/', 'Speed'],
    ]);
    expect(group('information')).toEqual([
      ['/about/', 'About'],
      ['/contact/', 'Contact'],
      ['/privacy/', 'Privacy'],
      ['/terms/', 'Terms'],
      ['/accessibility/', 'Accessibility'],
    ]);
    const all = links(html);
    expect(all).toContainEqual(['/about/', 'Made by Mir Labs']);
    expect(all).toContainEqual(['mailto:contact@translatorcodemorse.com', 'contact@translatorcodemorse.com']);
    expect(all.map(([, label]) => label)).toEqual(expect.arrayContaining(['Visit our Facebook page', 'Visit our Instagram page']));
  });

  it('keeps the introduction word for word', async () => {
    const text = (await render()).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
    expect(text).toContain('Morse Code Translator turns text into Morse code in your browser. Nothing you type is uploaded.');
  });

  it('draws real Morse: the first letter of every heading, and 73 at the end', async () => {
    const [t, g, i, seventyThree] = signs(await render());
    expect([t, g, i]).toEqual([code('T'), code('G'), code('I')]);
    expect(seventyThree).toBe(`${code('7')} ${code('3')}`);
  });

  describe('in the browser', () => {
    let site: DistBrowser;
    let page: Page | undefined;

    beforeAll(async () => {
      site = await openDist();
    }, 60_000);
    afterEach(async () => {
      await page?.close();
      page = undefined;
    });
    afterAll(async () => {
      await site?.close();
    });

    it.each([320, 356, 357, 390, 430, 768, 1000, 1001, 1320])('fits at %i px, with the email on one line', async (width) => {
      page = await site.browser.newPage({ viewport: { width, height: 800 } });
      await page.goto(site.url('/contact/'), { waitUntil: 'networkidle' });
      const seen = await page.evaluate(() => {
        const footer = document.querySelector('.site-footer')!;
        const right = document.documentElement.clientWidth;
        const range = document.createRange();
        range.selectNodeContents(footer.querySelector('[href^="mailto:"]')!);
        return {
          outside: [...footer.querySelectorAll('a, p')].filter((e) => e.getBoundingClientRect().right > right + 0.5).length,
          lines: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size,
        };
      });
      expect(seen).toEqual({ outside: 0, lines: 1 });
    });

    it('answers to a finger: every link is at least 44 px high on a phone', async () => {
      page = await site.browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await page.goto(site.url('/'), { waitUntil: 'networkidle' });
      const heights = await page.locator('.site-footer a').evaluateAll((all) => all.map((a) => a.getBoundingClientRect().height));
      expect(heights).toHaveLength(18);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    });
  });
});
