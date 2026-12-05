import { MORSE_ALPHABET } from './morse';

/** Press shorter than this is a dot; >= this is a dash. Learner-calibrated. */
export const DOT_MAX_MS = 400;
/** Idle gap after release that closes the current letter. */
export const LETTER_GAP_MS = 2500;
/**
 * Auto word gap is off. Next letter with nothing pending inserts the space.
 * Kept as Infinity so helpers can still branch on Number.isFinite(WORD_GAP_MS).
 */
export const WORD_GAP_MS = Number.POSITIVE_INFINITY;

const MORSE_TO_CHAR = new Map(MORSE_ALPHABET.map((entry) => [entry.code, entry.char]));

export const TAP_PAD_HINT = 'Tap, then pause or press Next letter';

export function formatTapLetterHint(letterGapMs: number): string {
  const seconds = letterGapMs / 1000;
  const shown = Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(1);
  return `Pause ${shown} s between letters, or press Next letter.`;
}

/** dashThreshold = clamp(2.2 × median(dit), 300, 700). Memory-only. */
export function dashThresholdFromDits(dits: readonly number[]): number {
  const sorted = [...dits].filter((ms) => Number.isFinite(ms) && ms >= 0).sort((a, b) => a - b);
  if (sorted.length === 0) return DOT_MAX_MS;
  const mid = Math.floor((sorted.length - 1) / 2);
  const median =
    sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid]! + sorted[mid + 1]!) / 2;
  return Math.min(700, Math.max(300, Math.round(2.2 * median)));
}

export type TapClock = {
  now: () => number;
};

export type TapAnnouncement = {
  kind: 'letter' | 'word';
  text: string;
};

export type TapSnapshot = {
  marks: string;
  text: string;
  morse: string;
  announcement: TapAnnouncement | null;
};

export type TapEngine = {
  pressStart: () => void;
  press: (durationMs: number) => TapSnapshot;
  tick: () => TapSnapshot;
  endLetter: () => TapSnapshot;
  nextLetter: () => TapSnapshot;
  wordBreak: () => TapSnapshot;
  undoMark: () => TapSnapshot;
  clear: () => TapSnapshot;
  snapshot: () => TapSnapshot;
  needsTick: () => boolean;
  setDashThreshold: (ms: number) => void;
  dashThreshold: () => number;
};

export function createTapEngine(clock: TapClock, showSlash = true): TapEngine {
  let marks: Array<'.' | '-'> = [];
  let text = '';
  /** Words as arrays of Morse letter codes */
  let words: string[][] = [[]];
  let lastReleaseMs: number | null = null;
  let announcement: TapAnnouncement | null = null;
  let letterFlushedForRelease = false;
  let wordFlushedForRelease = false;
  let holding = false;
  let dashMaxMs = DOT_MAX_MS;

  const wordSep = showSlash ? ' / ' : '   ';

  const rebuildMorse = () =>
    words
      .map((word) => word.join(' '))
      .filter((word) => word.length > 0)
      .join(wordSep);

  const snap = (): TapSnapshot => ({
    marks: marks.join(''),
    text,
    morse: rebuildMorse(),
    announcement,
  });

  const appendLetter = (code: string): TapAnnouncement => {
    const char = MORSE_TO_CHAR.get(code) ?? '#';
    const word = words[words.length - 1]!;
    word.push(code);
    text += char;
    return { kind: 'letter', text: char };
  };

  const appendWordSpace = (): TapAnnouncement | null => {
    if (text.length === 0 || text.endsWith(' ')) return null;
    words.push([]);
    text += ' ';
    return { kind: 'word', text: ' ' };
  };

  const flushLetter = () => {
    if (marks.length === 0) return;
    const code = marks.join('');
    marks = [];
    announcement = appendLetter(code);
    letterFlushedForRelease = true;
  };

  const applyIdle = (idleMs: number) => {
    if (marks.length > 0 && idleMs >= LETTER_GAP_MS) {
      flushLetter();
    }
    if (
      Number.isFinite(WORD_GAP_MS) &&
      marks.length === 0 &&
      idleMs >= WORD_GAP_MS &&
      !wordFlushedForRelease &&
      text.length > 0 &&
      !text.endsWith(' ')
    ) {
      const wordAnn = appendWordSpace();
      if (wordAnn) {
        announcement = wordAnn;
        wordFlushedForRelease = true;
      }
    }
  };

  return {
    pressStart() {
      holding = true;
    },

    press(durationMs) {
      announcement = null;
      holding = false;
      const now = clock.now();

      if (lastReleaseMs !== null) {
        const idle = Math.max(0, now - durationMs - lastReleaseMs);
        applyIdle(idle);
      }

      const mark: '.' | '-' = durationMs < dashMaxMs ? '.' : '-';
      marks.push(mark);
      lastReleaseMs = now;
      letterFlushedForRelease = false;
      wordFlushedForRelease = false;
      return snap();
    },

    tick() {
      announcement = null;
      if (holding || lastReleaseMs === null) return snap();
      applyIdle(clock.now() - lastReleaseMs);
      return snap();
    },

    endLetter() {
      announcement = null;
      holding = false;
      if (marks.length > 0) flushLetter();
      lastReleaseMs = clock.now();
      letterFlushedForRelease = true;
      wordFlushedForRelease = false;
      return snap();
    },

    nextLetter() {
      if (marks.length > 0) return this.endLetter();
      announcement = null;
      holding = false;
      const wordAnn = appendWordSpace();
      if (wordAnn) announcement = wordAnn;
      lastReleaseMs = clock.now();
      letterFlushedForRelease = true;
      wordFlushedForRelease = true;
      return snap();
    },

    wordBreak() {
      announcement = null;
      holding = false;
      if (marks.length > 0) flushLetter();
      const wordAnn = appendWordSpace();
      if (wordAnn) announcement = wordAnn;
      lastReleaseMs = clock.now();
      letterFlushedForRelease = true;
      wordFlushedForRelease = true;
      return snap();
    },

    undoMark() {
      announcement = null;
      if (marks.length > 0) marks.pop();
      return snap();
    },

    clear() {
      marks = [];
      text = '';
      words = [[]];
      lastReleaseMs = null;
      announcement = null;
      letterFlushedForRelease = false;
      wordFlushedForRelease = false;
      holding = false;
      return snap();
    },

    snapshot: snap,

    needsTick() {
      if (holding || lastReleaseMs === null) return false;
      if (marks.length > 0) return true;
      return (
        Number.isFinite(WORD_GAP_MS) &&
        !wordFlushedForRelease &&
        text.length > 0 &&
        !text.endsWith(' ')
      );
    },

    setDashThreshold(ms) {
      if (!Number.isFinite(ms)) return;
      dashMaxMs = Math.min(700, Math.max(300, ms));
    },

    dashThreshold: () => dashMaxMs,
  };
}

function advanceTicks(engine: TapEngine, time: { now: number }, ms: number): TapSnapshot {
  if (!Number.isFinite(ms) || ms <= 0) return engine.snapshot();
  const steps = Math.max(1, Math.ceil(ms / 25));
  const step = ms / steps;
  let last = engine.snapshot();
  for (let i = 0; i < steps; i += 1) {
    time.now += step;
    last = engine.tick();
  }
  return last;
}

/** Deterministic helper: idle, then press duration (ticks during hold), then release. */
export function runTapSequence(
  events: Array<
    | { pressMs: number; gapAfterMs: number }
    | { wordBreak: true }
    | { undo: true }
    | { endLetter: true }
    | { nextLetter: true }
  >,
  showSlash = true,
): TapSnapshot {
  const time = { now: 0 };
  const engine = createTapEngine({ now: () => time.now }, showSlash);
  let last = engine.snapshot();
  for (const event of events) {
    if ('wordBreak' in event) {
      last = engine.wordBreak();
      continue;
    }
    if ('undo' in event) {
      last = engine.undoMark();
      continue;
    }
    if ('endLetter' in event) {
      last = engine.endLetter();
      continue;
    }
    if ('nextLetter' in event) {
      last = engine.nextLetter();
      continue;
    }
    engine.pressStart();
    last = advanceTicks(engine, time, event.pressMs);
    last = engine.press(event.pressMs);
    last = advanceTicks(engine, time, event.gapAfterMs);
  }
  return last;
}
