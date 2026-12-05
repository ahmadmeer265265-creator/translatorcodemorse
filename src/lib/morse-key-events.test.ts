import { describe, expect, it } from 'vitest';
import { decode, encode } from './morse';
import {
  classifyTapGap,
  classifyTapMark,
  eventsToMorse,
  eventsToText,
  morseStringToEvents,
  tapPressesToEvents,
} from './morse-key-events';
import { DOT_MAX_MS, LETTER_GAP_MS, WORD_GAP_MS, runTapSequence } from './tap-timing';

describe('classifyTapMark', () => {
  it('treats a press shorter than the dash threshold as a dot', () => {
    expect(classifyTapMark(0)).toBe('.');
    expect(classifyTapMark(1)).toBe('.');
    expect(classifyTapMark(DOT_MAX_MS - 1)).toBe('.');
  });

  it('treats the dash threshold and slower holds as a dash', () => {
    expect(classifyTapMark(DOT_MAX_MS)).toBe('-');
    expect(classifyTapMark(5_000)).toBe('-');
    expect(classifyTapMark(1_000_000)).toBe('-');
  });

  it('treats a negative duration as a dot (same < threshold rule as the homepage pad)', () => {
    expect(classifyTapMark(-1)).toBe('.');
  });
});

describe('classifyTapGap', () => {
  it('keeps sub-letter pauses as element gaps', () => {
    expect(classifyTapGap(0)).toBe('element');
    expect(classifyTapGap(1)).toBe('element');
    expect(classifyTapGap(LETTER_GAP_MS - 1)).toBe('element');
  });

  it('closes a letter at the calibrated gap and does not auto-insert a word space', () => {
    expect(classifyTapGap(LETTER_GAP_MS)).toBe('letter');
    expect(classifyTapGap(1_500)).toBe('element');
    expect(classifyTapGap(10_000)).toBe('letter');
    expect(Number.isFinite(WORD_GAP_MS)).toBe(false);
  });
});

describe('tapPressesToEvents', () => {
  it('matches the homepage tap engine on SOS', () => {
    const presses = [
      { durationMs: 50, gapAfterMs: 40 },
      { durationMs: 50, gapAfterMs: 40 },
      { durationMs: 50, gapAfterMs: LETTER_GAP_MS },
      { durationMs: DOT_MAX_MS, gapAfterMs: 40 },
      { durationMs: DOT_MAX_MS, gapAfterMs: 40 },
      { durationMs: DOT_MAX_MS, gapAfterMs: LETTER_GAP_MS },
      { durationMs: 50, gapAfterMs: 40 },
      { durationMs: 50, gapAfterMs: 40 },
      { durationMs: 50, gapAfterMs: LETTER_GAP_MS },
    ];
    const tap = runTapSequence(
      presses.map((press) => ({ pressMs: press.durationMs, gapAfterMs: press.gapAfterMs })),
    );
    const events = tapPressesToEvents(presses);
    expect(eventsToText(events).output).toBe(tap.text.trim());
    expect(eventsToMorse(events)).toBe(tap.morse);
  });

  it('matches the homepage tap engine on a very fast S (1ms dits, 1ms gaps)', () => {
    const presses = [
      { durationMs: 1, gapAfterMs: 1 },
      { durationMs: 1, gapAfterMs: 1 },
      { durationMs: 1, gapAfterMs: LETTER_GAP_MS },
    ];
    expect(
      runTapSequence(presses.map((press) => ({ pressMs: press.durationMs, gapAfterMs: press.gapAfterMs })))
        .text,
    ).toBe('S');
    expect(eventsToText(tapPressesToEvents(presses)).output).toBe('S');
  });

  it('matches the homepage tap engine on a very slow O (long dashes)', () => {
    const presses = [
      { durationMs: 5_000, gapAfterMs: 50 },
      { durationMs: 5_000, gapAfterMs: 50 },
      { durationMs: 5_000, gapAfterMs: LETTER_GAP_MS },
    ];
    expect(
      runTapSequence(presses.map((press) => ({ pressMs: press.durationMs, gapAfterMs: press.gapAfterMs })))
        .text,
    ).toBe('O');
    expect(eventsToText(tapPressesToEvents(presses)).output).toBe('O');
  });

  it('treats the letter gap as a letter break and an explicit word break as a word space', () => {
    const letter = tapPressesToEvents([
      { durationMs: 50, gapAfterMs: LETTER_GAP_MS },
      { durationMs: DOT_MAX_MS, gapAfterMs: LETTER_GAP_MS },
    ]);
    expect(eventsToText(letter).output).toBe('ET');

    const word = tapPressesToEvents([
      { durationMs: 50, gapAfterMs: 0 },
      { wordBreak: true },
      { durationMs: DOT_MAX_MS, gapAfterMs: LETTER_GAP_MS },
    ]);
    expect(eventsToText(word).output).toBe('E T');
    expect(eventsToMorse(word)).toBe('. / -');
  });

  it('inserts a word gap on an explicit word break', () => {
    const events = tapPressesToEvents([
      { durationMs: 50, gapAfterMs: 0 },
      { wordBreak: true },
      { durationMs: DOT_MAX_MS, gapAfterMs: 0 },
    ]);
    expect(eventsToText(events).output).toBe('E T');
  });
});

describe('morseStringToEvents', () => {
  it('round-trips through the homepage encode/decode engine', () => {
    const samples = ['SOS', 'HELLO WORLD', 'K', 'ET', '109'];
    for (const sample of samples) {
      const morse = encode(sample).output;
      const events = morseStringToEvents(morse);
      expect(eventsToMorse(events)).toBe(morse);
      expect(eventsToText(events).output).toBe(decode(morse).output);
    }
  });

  it('returns an empty stream for blank Morse', () => {
    expect(morseStringToEvents('')).toEqual([]);
    expect(morseStringToEvents('   ')).toEqual([]);
  });
});

describe('eventsToMorse trailing flush (Check lock)', () => {
  it('flushes the trailing letter so Check scores an unflushed last letter', () => {
    const events = [
      { kind: 'mark' as const, mark: '.' as const },
      { kind: 'gap' as const, gap: 'element' as const },
      { kind: 'mark' as const, mark: '.' as const },
      { kind: 'gap' as const, gap: 'element' as const },
      { kind: 'mark' as const, mark: '.' as const },
      { kind: 'gap' as const, gap: 'element' as const },
      { kind: 'mark' as const, mark: '.' as const },
    ];
    expect(eventsToMorse(events)).toBe('....');
    expect(eventsToText(events).output).toBe('H');
  });
});
