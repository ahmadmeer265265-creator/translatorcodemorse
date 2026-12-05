import { describe, expect, it } from 'vitest';
import {
  DOT_MAX_MS,
  LETTER_GAP_MS,
  WORD_GAP_MS,
  createTapEngine,
  dashThresholdFromDits,
  formatTapLetterHint,
  runTapSequence,
} from './tap-timing';

const DIT = 80;
const DASH = DOT_MAX_MS + 100;

describe('tap timing', () => {
  it('maps a short press to a dot and a long press to a dash', () => {
    expect(runTapSequence([{ pressMs: DOT_MAX_MS - 1, gapAfterMs: LETTER_GAP_MS }]).marks).toBe('');
    expect(runTapSequence([{ pressMs: DOT_MAX_MS - 1, gapAfterMs: LETTER_GAP_MS }]).text).toBe('E');
    expect(runTapSequence([{ pressMs: DOT_MAX_MS, gapAfterMs: LETTER_GAP_MS }]).text).toBe('T');
    expect(runTapSequence([{ pressMs: DOT_MAX_MS - 1, gapAfterMs: 0 }]).marks).toBe('.');
    expect(runTapSequence([{ pressMs: DOT_MAX_MS, gapAfterMs: 0 }]).marks).toBe('-');
  });

  it('builds a full letter (K = -.-) and auto-decodes after the letter gap', () => {
    const mid = runTapSequence([
      { pressMs: DASH, gapAfterMs: 50 },
      { pressMs: DIT, gapAfterMs: 50 },
      { pressMs: DASH, gapAfterMs: 0 },
    ]);
    expect(mid.marks).toBe('-.-');
    expect(mid.text).toBe('');

    const done = runTapSequence([
      { pressMs: DASH, gapAfterMs: 50 },
      { pressMs: DIT, gapAfterMs: 50 },
      { pressMs: DASH, gapAfterMs: LETTER_GAP_MS },
    ]);
    expect(done.marks).toBe('');
    expect(done.text).toBe('K');
    expect(done.morse).toBe('-.-');
    expect(done.announcement).toEqual({ kind: 'letter', text: 'K' });
  });

  it('does not auto-insert a word space; Next letter does', () => {
    const result = runTapSequence([
      { pressMs: DIT, gapAfterMs: LETTER_GAP_MS },
      { pressMs: DIT, gapAfterMs: 0 },
    ]);
    expect(result.text).toBe('E');
    expect(Number.isFinite(WORD_GAP_MS)).toBe(false);

    const spaced = runTapSequence([
      { pressMs: DIT, gapAfterMs: LETTER_GAP_MS },
      { nextLetter: true },
      { pressMs: DIT, gapAfterMs: LETTER_GAP_MS },
    ]);
    expect(spaced.text).toBe('E E');
    expect(spaced.morse).toBe('. / .');
  });

  it('manual Word break flushes a pending letter then inserts a space', () => {
    let time = 0;
    const engine = createTapEngine({ now: () => time });
    engine.press(DIT);
    time = 100;
    const snap = engine.wordBreak();
    expect(snap.text).toBe('E ');
    expect(snap.morse).toBe('.');
    expect(snap.announcement?.kind).toBe('word');
  });

  it('supports back-to-back taps with no gap', () => {
    const snap = runTapSequence([
      { pressMs: DIT, gapAfterMs: 0 },
      { pressMs: DIT, gapAfterMs: 0 },
      { pressMs: DIT, gapAfterMs: LETTER_GAP_MS },
    ]);
    expect(snap.text).toBe('S');
    expect(snap.morse).toBe('...');
  });

  it('maps an unrecognized mark sequence to #', () => {
    const snap = runTapSequence([
      { pressMs: DIT, gapAfterMs: 20 },
      { pressMs: DIT, gapAfterMs: 20 },
      { pressMs: DIT, gapAfterMs: 20 },
      { pressMs: DIT, gapAfterMs: 20 },
      { pressMs: DIT, gapAfterMs: 20 },
      { pressMs: DIT, gapAfterMs: LETTER_GAP_MS },
    ]);
    expect(snap.text).toBe('#');
    expect(snap.morse).toBe('......');
  });

  it('undo removes the last mark only', () => {
    let time = 0;
    const engine = createTapEngine({ now: () => time });
    engine.press(DASH);
    time = 10;
    engine.press(DIT);
    expect(engine.snapshot().marks).toBe('-.');
    engine.undoMark();
    expect(engine.snapshot().marks).toBe('-');
  });

  it('treats a 1ms press as a dot and a 5s press as a dash', () => {
    expect(runTapSequence([{ pressMs: 1, gapAfterMs: LETTER_GAP_MS }]).text).toBe('E');
    expect(runTapSequence([{ pressMs: 5_000, gapAfterMs: LETTER_GAP_MS }]).text).toBe('T');
  });

  it('keeps ambiguous durations on the documented side of each threshold', () => {
    expect(runTapSequence([{ pressMs: DOT_MAX_MS - 1, gapAfterMs: 0 }]).marks).toBe('.');
    expect(runTapSequence([{ pressMs: DOT_MAX_MS, gapAfterMs: 0 }]).marks).toBe('-');
    expect(runTapSequence([{ pressMs: DIT, gapAfterMs: LETTER_GAP_MS - 1 }]).text).toBe('');
    expect(runTapSequence([{ pressMs: DIT, gapAfterMs: LETTER_GAP_MS }]).text).toBe('E');
  });

  it('keeps a 150ms dit after 700ms idle in the same letter', () => {
    const snap = runTapSequence([
      { pressMs: DIT, gapAfterMs: 700 },
      { pressMs: 150, gapAfterMs: 0 },
    ]);
    expect(snap.marks).toBe('..');
    expect(snap.text).toBe('');
  });

  it('starts a new letter after the calibrated letter gap', () => {
    const snap = runTapSequence([
      { pressMs: DIT, gapAfterMs: LETTER_GAP_MS },
      { pressMs: DIT, gapAfterMs: LETTER_GAP_MS },
    ]);
    expect(snap.text).toBe('EE');
  });

  it('decodes three relaxed 1s-apart taps as S', () => {
    const snap = runTapSequence([
      { pressMs: DIT, gapAfterMs: 1000 },
      { pressMs: DIT, gapAfterMs: 1000 },
      { pressMs: DIT, gapAfterMs: LETTER_GAP_MS },
    ]);
    expect(snap.text).toBe('S');
    expect(snap.morse).toBe('...');
  });

  it('measures idle as press start minus previous release, not release-to-release', () => {
    const snap = runTapSequence([
      { pressMs: DIT, gapAfterMs: 2300 },
      { pressMs: DASH, gapAfterMs: 0 },
    ]);
    expect(snap.marks).toBe('.-');
    expect(snap.text).toBe('');

    const letter = runTapSequence([
      { pressMs: DIT, gapAfterMs: 2300 },
      { pressMs: DASH, gapAfterMs: LETTER_GAP_MS },
    ]);
    expect(letter.text).toBe('A');
  });

  it('does not flush a letter while the key is held', () => {
    let time = 0;
    const engine = createTapEngine({ now: () => time });
    engine.pressStart();
    time = DIT;
    engine.press(DIT);
    time = DIT + 100;
    engine.tick();
    engine.pressStart();
    const hold = LETTER_GAP_MS + 500;
    const steps = 20;
    const step = hold / steps;
    for (let i = 0; i < steps; i += 1) {
      time += step;
      const mid = engine.tick();
      expect(mid.marks).toBe('.');
      expect(mid.text).toBe('');
    }
    const done = engine.press(hold);
    expect(done.marks).toBe('.-');
    expect(done.text).toBe('');
  });

  it('endLetter flushes pending marks without inserting a space', () => {
    const snap = runTapSequence([{ pressMs: DIT, gapAfterMs: 0 }, { endLetter: true }]);
    expect(snap.text).toBe('E');
    expect(snap.marks).toBe('');
    expect(snap.announcement).toEqual({ kind: 'letter', text: 'E' });
  });

  it('Next letter with nothing pending inserts a word space', () => {
    const snap = runTapSequence([
      { pressMs: DIT, gapAfterMs: 0 },
      { endLetter: true },
      { nextLetter: true },
    ]);
    expect(snap.text).toBe('E ');
    expect(snap.morse).toBe('.');
    expect(snap.announcement).toEqual({ kind: 'word', text: ' ' });
  });

  it('stops the idle timer after Next letter flushes a word space', () => {
    let time = 0;
    const engine = createTapEngine({ now: () => time });
    engine.press(DIT);
    engine.endLetter();
    expect(engine.snapshot().text).toBe('E');
    expect(engine.needsTick()).toBe(false);
    engine.nextLetter();
    expect(engine.snapshot().text).toBe('E ');
    expect(engine.needsTick()).toBe(false);
  });

  it('needsTick is false while held and after the letter is flushed with no word wait', () => {
    let time = 0;
    const engine = createTapEngine({ now: () => time });
    expect(engine.needsTick()).toBe(false);
    engine.pressStart();
    expect(engine.needsTick()).toBe(false);
    time = DIT;
    engine.press(DIT);
    expect(engine.needsTick()).toBe(true);
    time = DIT + LETTER_GAP_MS;
    engine.tick();
    expect(engine.snapshot().text).toBe('E');
    expect(engine.needsTick()).toBe(false);
  });

  it('formats the pad hint from the letter-gap constant', () => {
    expect(formatTapLetterHint(LETTER_GAP_MS)).toBe('Pause 2.5 s between letters, or press Next letter.');
    expect(formatTapLetterHint(LETTER_GAP_MS)).not.toMatch(/1\.5 s/);
  });

  it('sets dash threshold from five dits with 300–700 clamp', () => {
    expect(dashThresholdFromDits([100, 110, 90, 100, 105])).toBe(300);
    expect(dashThresholdFromDits([200, 210, 190, 200, 205])).toBe(440);
    expect(dashThresholdFromDits([400, 400, 400, 400, 400])).toBe(700);
  });

  it('applies a calibrated dash threshold in memory only', () => {
    let time = 0;
    const engine = createTapEngine({ now: () => time });
    engine.setDashThreshold(dashThresholdFromDits([200, 200, 200, 200, 200]));
    expect(engine.dashThreshold()).toBe(440);
    engine.press(439);
    expect(engine.snapshot().marks).toBe('.');
    engine.clear();
    engine.press(440);
    expect(engine.snapshot().marks).toBe('-');
  });
});
