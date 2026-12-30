import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** The build lists what a page needs in its <head> (see scripts/preload-modules.ts). Runs against dist/. */
const dist = path.join(process.cwd(), 'dist');
const pages = readdirSync(dist, { recursive: true, encoding: 'utf8' })
  .filter((name) => name.endsWith('.html') && !name.startsWith('embed'))
  .map((name) => [name.replaceAll('\\', '/'), readFileSync(path.join(dist, name), 'utf8')] as const);

describe('hints in the head', () => {
  it('finds all pages', () => {
    expect(pages.length).toBe(20);
  });

  it.each(pages)('%s asks for its scripts first, then for its fonts', (_name, html) => {
    const head = html.slice(0, html.indexOf('</head>'));
    const hints = [...head.matchAll(/<link rel="(modulepreload|preload)"[^>]*href="([^"]+)"/g)].map((hint) => [hint[1], hint[2]]);
    const kinds = hints.map(([kind]) => kind).join(' ');
    expect(kinds).toMatch(/^(modulepreload )*preload preload$/);
    // Both hints name the files the page's own CSS uses. A different address would load a font twice.
    const used = [...head.matchAll(/url\((\/_astro\/[^)]+\.woff2)\)/g)].map((font) => font[1]);
    expect(hints.filter(([kind]) => kind === 'preload').map(([, href]) => href)).toEqual(used);
  });
});
