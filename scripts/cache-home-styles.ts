import type { AstroIntegration } from 'astro';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

// Keep the existing inline CSS policy for interior routes. The homepage has
// a larger stylesheet that can be fetched in parallel and reused on visits.
// Only extract the merged, unqualified head style. Leave scoped, conditional
// or relative-URL styles alone so a change in Astro output is safe.
export const cacheHomeStyles: AstroIntegration = {
  name: 'cache-home-styles',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const file = new URL('index.html', dir);
      const html = await readFile(file, 'utf8');
      const head = html.slice(0, html.indexOf('</head>'));
      const styles = [...head.matchAll(/<style>([\s\S]*?)<\/style>/g)];
      if (styles.length !== 1) return;
      const [tag, css] = styles[0]!;
      if (!css || /@import\b|url\((?!["']?(?:data:|https?:|\/))/i.test(css)) return;

      const hash = createHash('sha256').update(css).digest('hex').slice(0, 16);
      const asset = '_astro/home.' + hash + '.css';
      await writeFile(new URL(asset, dir), css);
      const link = '<link rel="stylesheet" href="/' + asset + '">';
      await writeFile(file, html.replace(tag, link));
    },
  },
};
