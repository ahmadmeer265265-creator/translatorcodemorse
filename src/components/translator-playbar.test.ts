/**
 * Contract for the homepage player, read from the page visitors get.
 * Runs against dist/, so build first.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { DOT_MAX_MS, LETTER_GAP_MS } from '../lib/tap-timing';

describe('homepage player', () => {
  let html = '';
  let desk = '';
  let player = '';

  beforeAll(() => {
    html = readFileSync(path.join(process.cwd(), 'dist', 'index.html'), 'utf8');
    desk = html.slice(html.indexOf('data-translator '), html.indexOf('class="vt-reading"'));
    player = desk.slice(desk.indexOf('data-playbar'), desk.indexOf('id="vt-settings"'));
  });

  /** The whole element that carries the given attribute. */
  const button = (attribute: string) => {
    const at = player.indexOf(attribute);
    expect(at, attribute).toBeGreaterThan(-1);
    return player.slice(player.lastIndexOf('<button', at), player.indexOf('</button>', at));
  };

  it('is the vintage desk, once, with no leftover of the old dock', () => {
    expect(html.match(/id="translator-play"/g)).toHaveLength(1);
    expect(desk).toContain('class="vt-player"');
    expect(html).not.toContain('playbar-actions');
    expect(html).not.toContain('dock-btn');
  });

  it('has one Play button that turns into Stop, and a separate Pause', () => {
    expect(button('id="translator-play"')).toContain('aria-label="Play"');
    expect(button('id="translator-play"')).toMatch(/class="play-btn-label">Play</);
    expect(button('id="translator-pause"')).toContain('aria-label="Pause"');
    expect(player).not.toContain('translator-stop');
  });

  it('starts with Flash off for a new visitor', () => {
    expect(button('data-flash-toggle')).toContain('aria-pressed="false"');
    expect(player).toContain('data-flash-lit="false"');
  });

  it('puts progress and time beside Play, then the tools', () => {
    const order = ['id="translator-play"', 'id="translator-pause"', 'data-play-progress', 'data-play-time', 'class="vt-tools"'];
    const places = order.map((name) => player.indexOf(name));
    expect(places.every((at) => at > -1)).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
  });

  it('gives every icon-only control a full name', () => {
    expect(button('id="translator-repeat"')).toContain('aria-label="Loop playback"');
    expect(button('data-flash-toggle')).toContain('aria-label="Flash player border"');
    expect(button('id="translator-wav"')).toContain('aria-label="Download WAV"');
    expect(player).toContain('aria-label="Share or create puzzle"');
    expect(player).toContain('aria-label="More actions"');
  });
});

describe('homepage guide', () => {
  it('names controls that exist and the timing that ships', () => {
    const html = readFileSync(path.join(process.cwd(), 'dist', 'index.html'), 'utf8');
    const desk = html.slice(0, html.indexOf('class="vt-reading"'));
    const guide = html.slice(html.indexOf('class="vt-reading"'));
    for (const name of ['Preferences', 'Quick reference', 'Save Morse as TXT', 'Hide text', 'Random']) {
      expect(desk, name).toContain(name);
      expect(guide, name).toContain(name);
    }
    expect(guide).toContain(`${DOT_MAX_MS} ms`);
    expect(guide).toContain(`${LETTER_GAP_MS / 1000} seconds`);
    expect(guide).not.toMatch(/200 ?ms|800ms|2000ms|Export TXT option/);
  });
});
