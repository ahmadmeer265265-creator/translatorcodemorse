import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LETTER_GAP_MS, formatTapLetterHint } from './tap-timing';

const src = readFileSync(resolve(import.meta.dirname, 'tap-input.ts'), 'utf8');

describe('tap pad markup', () => {
  it('has Next letter at 44px, Enter, calibrated hint, and no pending aria-live', () => {
    expect(src).toContain('data-tap-next');
    expect(src).toContain('Next letter');
    expect(src).toContain('min-h-11');
    expect(src).toContain('touch-manipulation');
    expect(src).toContain('event.key === \'Enter\'');
    expect(src).toContain('engine.nextLetter()');
    expect(src).toContain('engine.pressStart()');
    expect(src).toContain('engine.needsTick()');
    expect(src).toContain('data-tap-calibrate');
    expect(src).toContain('dashThresholdFromDits');
    expect(src).toContain('${TAP_PAD_HINT}');
    expect(src).toContain('formatTapLetterHint(LETTER_GAP_MS)');
    expect(src).toContain('min-h-6');
    expect(src).toContain('aria-live="off"');
    expect(src).not.toMatch(/data-tap-marks[^>]*aria-live="polite"/);
    expect(src).not.toContain('1.5 s');
    expect(formatTapLetterHint(LETTER_GAP_MS)).toContain('2.5 s');
  });
});
