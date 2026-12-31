import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { chromium, type Browser, type Page } from 'playwright';
import { headerToolsNav, primaryNav } from '../config/nav';
// @ts-expect-error .astro imports are resolved by the Astro Vite plugin
import Header from './Header.astro';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= 'D:\\pw-browsers';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function lin(channel: number) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string) {
  const n = hex.replace('#', '');
  const r = Number.parseInt(n.slice(0, 2), 16);
  const g = Number.parseInt(n.slice(2, 4), 16);
  const b = Number.parseInt(n.slice(4, 6), 16);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

function startDistServer(): Promise<{ url: string; close: () => Promise<void> }> {
  if (!existsSync(DIST)) {
    throw new Error('dist/ missing — run pnpm build before the header nav layout test');
  }
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(DIST, p.replace(/^[/\\]+/, ''));
    res.setHeader('Cache-Control', 'no-store');
    try {
      const data = readFileSync(file);
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const loc = server.address();
      if (!loc || typeof loc === 'string') {
        reject(new Error('header nav server has no port'));
        return;
      }
      resolve({
        url: `http://127.0.0.1:${loc.port}`,
        close: () =>
          new Promise((done, fail) => {
            server.close((err) => (err ? fail(err) : done()));
          }),
      });
    });
  });
}

describe('header nav structure', () => {
  it('renders Morse Tools as crawlable links, not JS-only items', async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(Header as never);
    expect(html).toContain('>Morse Tools</summary>');
    expect(html).toContain('data-nav-tools');
    expect(html).not.toContain('class="truncate"');
    expect(html).toContain('data-site-name');
    for (const link of headerToolsNav) {
      expect(html).toContain(`href="${link.href}"`);
      expect(html).toContain(link.label);
    }
    for (const item of primaryNav) expect(html).toContain(`href="${item.href}"`);
    const headerSrc = readFileSync(path.join(ROOT, 'src/components/Header.astro'), 'utf8');
    expect(headerSrc).toContain("from '../lib/site-header-nav'");
    expect(headerSrc).toContain('initSiteHeaderNav');
    const translator = readFileSync(path.join(ROOT, 'src/components/Translator.astro'), 'utf8');
    expect(translator).not.toContain('site-header-nav');
  });

  it('shows Home, Audio Tool, SOS Article, Alphabet and More, and every other page under More', async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(Header as never);
    const nav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
    // On a phone the second word is hidden from sight only, so it stays part of the link.
    expect(nav).toMatch(/<span[^>]*>Audio<span class="rest"[^>]*> Tool<\/span><\/span>/);
    expect(nav).toMatch(/<span[^>]*>SOS<span class="rest"[^>]*> Article<\/span><\/span>/);
    const links = (part: string) => [...part.replace(/<\/?span[^>]*>/g, '').matchAll(/<a[^>]*href="([^"]+)"[^>]*>\s*([^<]+?)\s*<\/a>/g)].map(([, href, label]) => [href, label]);
    const [bar, more] = nav.split('<details') as [string, string];
    expect(links(bar)).toEqual([
      ['/', 'Home'],
      ['/morse-code-audio-translator/', 'Audio Tool'],
      ['/sos-in-morse-code/', 'SOS Article'],
      ['/morse-code-alphabet/', 'Alphabet'],
    ]);
    expect(more).toContain('data-label="More"');
    const [, tools, guides] = more.split('role="group"') as [string, string, string];
    expect(tools).toMatch(/id="more-tools"[^>]*>\s*Tools/);
    expect(links(tools)).toEqual([
      ['/morse-code-image-translator/', 'Image Translator'],
      ['/american-morse-code-translator/', 'American Morse Translator'],
      ['/morse-code-machine/', 'Morse Code Machine'],
      ['/widgets/', 'Widgets'],
    ]);
    expect(guides).toMatch(/id="more-guides"[^>]*>\s*Guides/);
    expect(links(guides).filter(([href]) => href !== '/blog/')).toEqual([
      ['/morse-code-numbers/', 'Numbers'],
      ['/morse-code-speed-statistics/', 'Speed study'],
      ['/how-morse-code-works/', 'How Morse code works'],
      ['/i-love-you-in-morse-code/', 'I love you in Morse'],
      ['/yes-in-morse-code/', 'Yes in Morse'],
    ]);
  });

  it('gives enabled buttons a pointer cursor without changing disabled ones', () => {
    const css = readFileSync(path.join(ROOT, 'src/styles/global.css'), 'utf8');
    expect(css).toMatch(/button:not\(:disabled\)[\s\S]*cursor:\s*pointer/);
    expect(css).not.toMatch(/button:disabled[^{]*\{[^}]*cursor:\s*pointer/);
  });

  it('raises dark --line to at least 3:1 against the dark canvas', () => {
    const css = readFileSync(path.join(ROOT, 'src/styles/global.css'), 'utf8');
    const dark = css.match(/:root\[data-theme="dark"\]\s*\{([^}]+)\}/)?.[1] ?? '';
    const canvas = dark.match(/--canvas:\s*(#[0-9a-fA-F]{6})/)?.[1];
    const line = dark.match(/--line:\s*(#[0-9a-fA-F]{6})/)?.[1];
    expect(canvas).toBe('#14110e');
    expect(line).toBe('#7a6c5c');
    expect(contrast(line!, canvas!)).toBeGreaterThanOrEqual(3);
    expect(contrast('#3a322a', '#14110e')).toBeLessThan(3);
  });

  it('adds one Morse Code Machine link on each of the four contextual pages', () => {
    const files = [
      'src/components/american-translator/AmericanArticle.astro',
      'src/pages/morse-code-audio-translator.astro',
      'src/pages/morse-code-alphabet.astro',
      'src/pages/sos-in-morse-code.astro',
    ];
    for (const file of files) {
      const src = readFileSync(path.join(ROOT, file), 'utf8');
      const matches = src.match(/href="\/morse-code-machine\/"/g) ?? [];
      expect(matches.length, file).toBe(1);
    }
  });
});

describe('header nav layout and dark borders', () => {
  let server: { url: string; close: () => Promise<void> };
  let browser: Browser;

  beforeAll(async () => {
    server = await startDistServer();
    browser = await chromium.launch({ headless: true });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  async function measureName(page: Page) {
    return page.evaluate(() => {
      const name = document.querySelector('[data-site-name]');
      if (!(name instanceof HTMLElement)) throw new Error('site name missing');
      const style = getComputedStyle(name);
      return {
        text: name.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        overflow: style.textOverflow,
        scrollWidth: name.scrollWidth,
        clientWidth: name.clientWidth,
      };
    });
  }

  it.each([
    [320, 480],
    [390, 664],
    [761, 600],
    [1000, 700],
    [1320, 800],
  ])('opens a menu that is in sight as a whole at %i × %i, with no name outside its column', async (width, height) => {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: width < 761, hasTouch: width < 761 });
    await page.goto(`${server.url}/`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.locator('[data-nav-tools] summary').click();
    const seen = await page.evaluate(() => {
      const menu = document.querySelector('.directory')!;
      const box = menu.getBoundingClientRect();
      const header = document.querySelector('#trip')!.getBoundingClientRect();
      return {
        left: box.left >= 0,
        right: box.right <= document.documentElement.clientWidth,
        bottom: box.bottom <= innerHeight,
        scrolls: menu.scrollHeight > menu.clientHeight + 1,
        gap: Math.abs(box.top - header.bottom) <= 1.5,
        cut: [...menu.querySelectorAll('a')].filter((a) => a.scrollWidth > a.clientWidth + 1).map((a) => a.textContent!.trim()),
        low: [...menu.querySelectorAll('a')].filter((a) => a.getBoundingClientRect().height < (innerWidth < 761 ? 44 : 40)).length,
      };
    });
    expect(seen).toEqual({ left: true, right: true, bottom: true, scrolls: false, gap: true, cut: [], low: 0 });
    await page.close();
  });

  it.each([320, 360, 390, 430])('fits a phone of %i px with short names, and wraps when the text is enlarged', async (width) => {
    const page = await browser.newPage({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
    for (const scale of [1, 1.5, 2]) {
      await page.goto(`${server.url}/morse-code-audio-translator/`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const bar = await page.evaluate((scale) => {
        const parts = [...document.querySelectorAll<HTMLElement>('#trip .links > a, #trip .more summary')];
        const text = (part: HTMLElement) => (part.tagName === 'SUMMARY' ? getComputedStyle(part, '::before') : getComputedStyle(part)).fontSize;
        const sizes = parts.map(text);
        if (scale > 1) {
          // What "larger text" does on a phone: every size of text times the same number.
          const style = document.createElement('style');
          const logo = parseFloat(getComputedStyle(document.querySelector('#trip .logo')!).fontSize);
          style.textContent = `#trip .logo { font-size: ${logo * scale}px !important } #trip .links > a, #trip .more summary::before { font-size: ${parseFloat(sizes[0]!) * scale}px !important }`;
          document.head.append(style);
        }
        const boxes = parts.map((part) => part.getBoundingClientRect());
        return {
          sizes: [...new Set(sizes)],
          shown: parts.map((part) => (part.tagName === 'SUMMARY' ? part.dataset.label : (part.querySelector('span') ?? part).firstChild!.textContent!.trim())),
          rest: [...document.querySelectorAll('#trip .rest')].map((word) => Math.round(word.getBoundingClientRect().width)),
          low: boxes.filter((box) => box.height < 44).length,
          outside: boxes.filter((box) => box.left < 0 || box.right > innerWidth).length,
          overlaps: boxes.filter((box, i) => boxes.some((other, j) => j > i && box.left < other.right - 1 && other.left < box.right - 1 && box.top < other.bottom - 1 && other.top < box.bottom - 1)).length,
          rows: new Set(boxes.map((box) => Math.round(box.top))).size,
          height: Math.round(document.querySelector('#trip section')!.getBoundingClientRect().height),
          sideways: document.documentElement.scrollWidth - innerWidth,
        };
      }, scale);
      expect(bar, `text × ${scale}`).toMatchObject({ shown: ['Home', 'Audio', 'SOS', 'Alphabet', 'More'], rest: [1, 1], low: 0, outside: 0, overlaps: 0, sideways: 0 });
      expect(bar.sizes).toEqual([width < 340 ? '12.5px' : '13.5px']);
      if (scale === 1) expect(bar).toMatchObject({ rows: 1, height: 96 });
    }
    for (const name of ['Home', 'Audio Tool', 'SOS Article', 'Alphabet']) expect(await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name, exact: true }).count()).toBe(1);
    // The menu hangs from the lower edge of the bar, also when that has two rows.
    await page.tap('#trip .more summary');
    const [bar, menu] = await page.evaluate(() => [document.querySelector('#trip .links')!, document.querySelector('#trip .directory')!].map((part) => part.getBoundingClientRect().toJSON()));
    expect(Math.abs(menu.top - bar.bottom)).toBeLessThan(2);
    expect(menu.left).toBeGreaterThanOrEqual(0);
    expect(menu.right).toBeLessThanOrEqual(width);
    await page.close();
  });

  it('keeps the full names on wider screens', async () => {
    const page = await browser.newPage({ viewport: { width: 761, height: 800 } });
    await page.goto(`${server.url}/`, { waitUntil: 'load' });
    expect(await page.locator('#trip .links > a').allInnerTexts()).toEqual(['Home', 'Audio Tool', 'SOS Article', 'Alphabet']);
    expect(await page.locator('#trip .rest').first().evaluate((word) => word.getBoundingClientRect().width)).toBeGreaterThan(20);
    await page.close();
  });

  it('works with the keyboard alone: Enter opens, Tab walks through both groups, Escape goes back to More', async () => {
    const page = await browser.newPage({ viewport: { width: 1320, height: 800 } });
    await page.goto(`${server.url}/`, { waitUntil: 'load' });
    const menu = page.locator('[data-nav-tools]');
    await menu.locator('summary').focus();
    await page.keyboard.press('Enter');
    expect(await menu.getAttribute('open')).not.toBeNull();
    const walked: (string | null)[] = [];
    for (let step = 0; step < 9; step += 1) {
      await page.keyboard.press('Tab');
      walked.push(await page.evaluate(() => document.activeElement!.getAttribute('href')));
    }
    expect(walked).toEqual([
      '/morse-code-image-translator/',
      '/american-morse-code-translator/',
      '/morse-code-machine/',
      '/widgets/',
      '/morse-code-numbers/',
      '/morse-code-speed-statistics/',
      '/how-morse-code-works/',
      '/i-love-you-in-morse-code/',
      '/yes-in-morse-code/',
    ]);
    await page.keyboard.press('Escape');
    expect(await menu.getAttribute('open')).toBeNull();
    expect(await page.evaluate(() => document.activeElement!.tagName)).toBe('SUMMARY');
    await page.keyboard.press('Enter');
    await page.mouse.click(300, 600);
    expect(await menu.getAttribute('open')).toBeNull();
    await page.close();
  });

  it(
    'keeps the site name untruncated at 390×844 and 400×650, with crawlable tool links and 3:1 borders',
    async () => {
      const homeHtml = readFileSync(path.join(DIST, 'index.html'), 'utf8');
      expect(homeHtml).toContain('href="/morse-code-audio-translator/"');
      expect(homeHtml).toContain('href="/morse-code-image-translator/"');
      expect(homeHtml).toContain('href="/american-morse-code-translator/"');
      expect(homeHtml).toContain('href="/morse-code-machine/"');
      expect(homeHtml).toContain('Audio Translator');
      expect(homeHtml).toContain('Morse Code Machine');
      expect(homeHtml).toContain('>Morse Tools</summary>');

      for (const viewport of [
        { width: 390, height: 844 },
        { width: 400, height: 650 },
      ]) {
        const page = await browser.newPage({ viewport });
        await page.goto(`${server.url}/`, { waitUntil: 'load' });
        const shot = await measureName(page);
        expect(shot.text).toBe('Morse Code Translator');
        expect(shot.overflow).not.toBe('ellipsis');
        expect(shot.scrollWidth).toBeLessThanOrEqual(shot.clientWidth + 1);
        await page.close();
      }

      const contrastPages = ['/', '/morse-code-audio-translator/', '/morse-code-alphabet/'];
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
      for (const pathName of contrastPages) {
        await page.goto(`${server.url}${pathName}`, { waitUntil: 'load' });
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
        const ratio = await page.evaluate(() => {
          const lin = (channel: number) => {
            const c = channel / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          };
          const parse = (value: string) => {
            const trimmed = value.trim();
            const hex = trimmed.match(/^#([0-9a-f]{6})$/i);
            if (hex) {
              const n = hex[1]!;
              return {
                r: Number.parseInt(n.slice(0, 2), 16),
                g: Number.parseInt(n.slice(2, 4), 16),
                b: Number.parseInt(n.slice(4, 6), 16),
              };
            }
            const m = trimmed.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
            if (!m) return null;
            return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
          };
          const lum = (rgb: { r: number; g: number; b: number }) =>
            0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
          const root = getComputedStyle(document.documentElement);
          const canvas = parse(root.getPropertyValue('--canvas')) ?? parse(getComputedStyle(document.body).backgroundColor);
          const line = parse(root.getPropertyValue('--line'));
          if (!canvas || !line) return 0;
          const [hi, lo] = lum(canvas) > lum(line) ? [lum(canvas), lum(line)] : [lum(line), lum(canvas)];
          return (hi + 0.05) / (lo + 0.05);
        });
        expect(ratio, pathName).toBeGreaterThanOrEqual(3);
      }
      await page.close();
    },
    120_000,
  );
});
