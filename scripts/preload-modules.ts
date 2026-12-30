import type { AstroIntegration } from 'astro';
import { readdir, readFile, writeFile } from 'node:fs/promises';

const ENTRY = /<script type="module" src="\/_astro\/([^"]+\.js)"/g;
// Static imports only. Code behind import() stays on demand.
const IMPORT = /(?:\bfrom|\bimport)\s*"\.\/([^"]+\.js)"/g;

/**
 * Page scripts share small files. Without a hint the browser discovers them one level at a time, and every
 * level costs a round trip on a phone. This lists each page's full set in its <head>, so they load together.
 */
export const preloadModules: AstroIntegration = {
  name: 'preload-modules',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      const imports = new Map<string, string[]>();
      const importsOf = async (name: string) => {
        if (!imports.has(name)) {
          const code = await readFile(new URL(`_astro/${name}`, dir), 'utf8');
          imports.set(name, [...code.matchAll(IMPORT)].map((match) => match[1]!));
        }
        return imports.get(name)!;
      };
      let pages = 0;
      for (const file of await readdir(dir, { recursive: true })) {
        if (!file.endsWith('.html')) continue;
        const url = new URL(file.replaceAll('\\', '/'), dir);
        const html = await readFile(url, 'utf8');
        const files = new Set([...html.matchAll(ENTRY)].map((match) => match[1]!));
        // A Set visits items added while it is being read, so this walks the whole graph.
        for (const name of files) for (const next of await importsOf(name)) files.add(next);
        if (!files.size) continue;
        const links = [...files].map((name) => `<link rel="modulepreload" href="/_astro/${name}">`).join('');
        await writeFile(url, html.replace('</head>', () => `${links}</head>`));
        pages += 1;
      }
      logger.info(`module files listed on ${pages} pages`);
    },
  },
};
