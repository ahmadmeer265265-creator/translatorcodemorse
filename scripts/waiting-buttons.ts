import type { AstroIntegration } from 'astro';
import { readdir, readFile, writeFile } from 'node:fs/promises';

// Already switched off, or answered by its own markup before the page scripts run (data-instant).
const BUTTON = /<button\b(?![^>]*\s(?:disabled|data-instant|aria-disabled)[\s=>])/g;

/**
 * A page can be read before its scripts have arrived, and a tap on a tool in that time is lost. So every button
 * that needs a script is served as aria-disabled. The last script in BaseLayout lifts that, and waiting.css
 * shows it. aria-disabled keeps the button in the tab order, so keyboard focus stays where it is.
 */
export function markWaitingButtons(html: string): string {
  const start = html.indexOf('<main');
  const end = html.lastIndexOf('</main>');
  if (start < 0 || end < start) return html;
  const main = html.slice(start, end).replace(BUTTON, '<button aria-disabled="true"');
  return html.slice(0, start) + main + html.slice(end);
}

export const waitingButtons: AstroIntegration = {
  name: 'waiting-buttons',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      for (const file of await readdir(dir, { recursive: true })) {
        const name = file.replaceAll('\\', '/');
        if (!name.endsWith('.html') || name.startsWith('embed/')) continue;
        const url = new URL(name, dir);
        const html = await readFile(url, 'utf8');
        const next = markWaitingButtons(html);
        if (next !== html) await writeFile(url, next);
      }
    },
  },
};
