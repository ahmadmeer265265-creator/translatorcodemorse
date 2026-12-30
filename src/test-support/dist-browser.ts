import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { chromium, type Browser } from 'playwright';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= 'D:\\pw-browsers';

const DIST = path.join(process.cwd(), 'dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

export interface DistBrowser {
  browser: Browser;
  url: (route: string) => string;
  close: () => Promise<void>;
}

/** Serves the built site and opens a browser, so tests see what visitors get. Build first. */
export async function openDist(args: string[] = []): Promise<DistBrowser> {
  if (!existsSync(DIST)) throw new Error('dist/ missing: run pnpm build first');
  const server = http.createServer((req, res) => {
    let name = decodeURIComponent((req.url || '/').split('?')[0]!);
    if (name.endsWith('/')) name += 'index.html';
    try {
      const data = readFileSync(path.join(DIST, name.replace(/^[/\\]+/, '')));
      res.writeHead(200, { 'content-type': MIME[path.extname(name)] ?? 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ args });
  const { port } = server.address() as AddressInfo;
  return {
    browser,
    url: (route) => `http://127.0.0.1:${port}${route}`,
    close: async () => {
      await browser.close();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
