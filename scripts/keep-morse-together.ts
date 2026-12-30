import type { AstroIntegration } from 'astro';
import { readdir, readFile, writeFile } from 'node:fs/promises';

// Code, attributes and drawings are copied through untouched. Only visible text is searched.
const SKIP =
  /<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<textarea[\s\S]*?<\/textarea>|<svg[\s\S]*?<\/svg>|<pre[\s\S]*?<\/pre>|<select[\s\S]*?<\/select>|<!--[\s\S]*?-->|<[^>]+>/g;
// One Morse letter: two or more marks with a dash among them, not part of a word, a range or a number.
const LETTER = /(?<![\w.\-&#;])(?=[.]*-)[.-]{2,}(?![\w-])/g;

/**
 * Browsers may break a line after any hyphen, so "-.-." can end up as "-." on one line and "-." on the next,
 * which reads as two other letters. This keeps the marks of one letter together. The text itself is unchanged.
 */
export function keepMorseTogether(html: string): string {
  const start = html.indexOf('<main');
  const end = html.lastIndexOf('</main>');
  if (start < 0 || end < start) return html;
  const main = html.slice(start, end);
  let out = '';
  let from = 0;
  const wrap = (text: string) => text.replace(LETTER, (marks) => `<span class="morse-letter">${marks}</span>`);
  for (const tag of main.matchAll(SKIP)) {
    out += wrap(main.slice(from, tag.index)) + tag[0];
    from = tag.index + tag[0].length;
  }
  return html.slice(0, start) + out + wrap(main.slice(from)) + html.slice(end);
}

export const keepMorse: AstroIntegration = {
  name: 'keep-morse-together',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      for (const file of await readdir(dir, { recursive: true })) {
        if (!file.endsWith('.html')) continue;
        const url = new URL(file.replaceAll('\\', '/'), dir);
        const html = await readFile(url, 'utf8');
        const next = keepMorseTogether(html);
        if (next !== html) await writeFile(url, next);
      }
    },
  },
};
