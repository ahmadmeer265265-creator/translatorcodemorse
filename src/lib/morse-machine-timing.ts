import {
  clampIambicWpm,
  DEFAULT_IAMBIC_WPM,
  IAMBIC_WPM_MAX,
  IAMBIC_WPM_MIN,
  iambicUnitMs,
} from './iambic-keyer';
import {
  eventsToMorse,
  eventsToText,
  type MorseGap,
  type MorseKeyEvent,
  type MorseMark,
} from './morse-key-events';

export const MACHINE_WPM_MIN = IAMBIC_WPM_MIN;
export const MACHINE_WPM_MAX = IAMBIC_WPM_MAX;
export const DEFAULT_MACHINE_WPM = DEFAULT_IAMBIC_WPM;

export const clampMachineWpm = clampIambicWpm;

/**
 * Straight-key decode profile. Learner is a timing object, not a WPM:
 * 400 / 2500 / no-auto-word cannot be expressed through machineTiming().
 */
export type StraightKeyTimingProfile = 'learner' | 'itu';

export type StraightKeyDecodeTiming = {
  dashThresholdMs: number;
  letterGapMs: number;
  /** Infinity = no auto word gap (word spaces come from Next letter). */
  wordGapMs: number;
};

/**
 * Provisional, uncalibrated. Learner straight-key decode only — playback and
 * the paddle/iambic keyer stay on ITU WPM units. Word gap is off: an auto
 * gap at 2.3×2500 ms is unusable; Next letter inserts the word space.
 */
export const LEARNER_STRAIGHT_KEY_TIMING: StraightKeyDecodeTiming = {
  dashThresholdMs: 400,
  letterGapMs: 2500,
  wordGapMs: Number.POSITIVE_INFINITY,
};

export function timingProfileFromStandardCheckbox(checked: boolean): StraightKeyTimingProfile {
  return checked ? 'itu' : 'learner';
}

export function standardCheckboxFromTimingProfile(profile: StraightKeyTimingProfile): boolean {
  return profile === 'itu';
}

export function straightKeyDecodeTiming(
  wpm: number = DEFAULT_MACHINE_WPM,
  profile: StraightKeyTimingProfile = 'learner',
): StraightKeyDecodeTiming {
  if (profile === 'learner') return LEARNER_STRAIGHT_KEY_TIMING;
  const timing = machineTiming(wpm);
  return {
    dashThresholdMs: timing.dashThresholdMs,
    letterGapMs: timing.letterGapMs,
    wordGapMs: timing.wordGapMs,
  };
}

export type MachineTiming = {
  wpm: number;
  unitMs: number;
  ditMs: number;
  dashMs: number;
  /** Midpoint between a 1-unit dit and a 3-unit dah. */
  dashThresholdMs: number;
  elementGapMs: number;
  letterGapMs: number;
  wordGapMs: number;
};

export type MachineDisplay = {
  morse: string;
  text: string;
  pending: string;
};

export type StraightKeyClock = {
  now: () => number;
};

export type StraightKeySession = {
  down: () => void;
  up: () => MorseKeyEvent[];
  tick: () => MorseKeyEvent[];
  nextLetter: () => MorseKeyEvent[];
  setWpm: (wpm: number) => void;
  setTimingProfile: (profile: StraightKeyTimingProfile) => void;
  setIdleCommit: (enabled: boolean) => void;
  events: () => MorseKeyEvent[];
  clear: () => void;
  snapshot: () => MachineDisplay;
  wpm: () => number;
  timingProfile: () => StraightKeyTimingProfile;
  decodeTiming: () => StraightKeyDecodeTiming;
  needsIdleTick: () => boolean;
  isDown: () => boolean;
};

export function machineTiming(wpm: number = DEFAULT_MACHINE_WPM): MachineTiming {
  const clamped = clampMachineWpm(wpm);
  const unitMs = iambicUnitMs(clamped);
  return {
    wpm: clamped,
    unitMs,
    ditMs: unitMs,
    dashMs: 3 * unitMs,
    dashThresholdMs: 2 * unitMs,
    elementGapMs: unitMs,
    letterGapMs: 3 * unitMs,
    wordGapMs: 7 * unitMs,
  };
}

export function classifyMachineMark(durationMs: number, wpm: number = DEFAULT_MACHINE_WPM): MorseMark {
  return durationMs < machineTiming(wpm).dashThresholdMs ? '.' : '-';
}

export function classifyMachineGap(gapMs: number, wpm: number = DEFAULT_MACHINE_WPM): MorseGap {
  const timing = machineTiming(wpm);
  if (gapMs >= timing.wordGapMs) return 'word';
  if (gapMs >= timing.letterGapMs) return 'letter';
  return 'element';
}

export function pendingMarks(events: readonly MorseKeyEvent[]): string {
  let pending = '';
  for (const event of events) {
    if (event.kind === 'mark') {
      pending += event.mark;
      continue;
    }
    if (event.gap !== 'element') pending = '';
  }
  return pending;
}

export function flushedEvents(events: readonly MorseKeyEvent[]): MorseKeyEvent[] {
  let lastFlush = -1;
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i]!;
    if (event.kind === 'gap' && event.gap !== 'element') lastFlush = i;
  }
  if (lastFlush === -1) return [];
  return events.slice(0, lastFlush + 1);
}

export function displayFromEvents(events: readonly MorseKeyEvent[]): MachineDisplay {
  return {
    morse: eventsToMorse(events),
    text: eventsToText(flushedEvents(events)).output,
    pending: pendingMarks(events),
  };
}

export function createStraightKeySession(options: {
  clock: StraightKeyClock;
  wpm?: number;
  timingProfile?: StraightKeyTimingProfile;
}): StraightKeySession {
  let wpm = clampMachineWpm(options.wpm ?? DEFAULT_MACHINE_WPM);
  let profile: StraightKeyTimingProfile = options.timingProfile ?? 'learner';
  let idleCommit = true;
  const all: MorseKeyEvent[] = [];
  let downAt: number | null = null;
  let lastUpAt: number | null = null;
  let letterEmitted = false;
  let wordEmitted = false;

  const timingNow = () => straightKeyDecodeTiming(wpm, profile);

  const classifyGap = (gapMs: number): MorseGap => {
    const timing = timingNow();
    if (gapMs >= timing.wordGapMs) return 'word';
    if (gapMs >= timing.letterGapMs) return 'letter';
    return 'element';
  };

  const emitIdle = (idleMs: number): MorseKeyEvent[] => {
    const timing = timingNow();
    const emitted: MorseKeyEvent[] = [];
    if (idleMs >= timing.letterGapMs && !letterEmitted) {
      all.push({ kind: 'gap', gap: 'letter' });
      emitted.push(all[all.length - 1]!);
      letterEmitted = true;
    }
    if (idleMs >= timing.wordGapMs && letterEmitted && !wordEmitted) {
      all.push({ kind: 'gap', gap: 'word' });
      emitted.push(all[all.length - 1]!);
      wordEmitted = true;
    }
    return emitted;
  };

  const pushGap = (gap: MorseGap): MorseKeyEvent => {
    const event: MorseKeyEvent = { kind: 'gap', gap };
    all.push(event);
    return event;
  };

  return {
    down() {
      if (downAt !== null) return;
      downAt = options.clock.now();
    },
    up() {
      if (downAt === null) return [];
      const now = options.clock.now();
      const duration = Math.max(0, now - downAt);
      const idle = lastUpAt === null ? 0 : Math.max(0, downAt - lastUpAt);
      downAt = null;
      lastUpAt = now;

      const emitted: MorseKeyEvent[] = [];
      if (idle > 0 && all.length > 0) {
        const kind = classifyGap(idle);
        if (kind === 'element') {
          emitted.push(pushGap('element'));
        } else {
          emitted.push(...emitIdle(idle));
        }
      }

      const mark: MorseMark = duration < timingNow().dashThresholdMs ? '.' : '-';
      all.push({ kind: 'mark', mark });
      emitted.push(all[all.length - 1]!);
      letterEmitted = false;
      wordEmitted = false;
      return emitted;
    },
    tick() {
      if (!idleCommit || downAt !== null || lastUpAt === null) return [];
      return emitIdle(options.clock.now() - lastUpAt);
    },
    nextLetter() {
      const emitted: MorseKeyEvent[] = [];
      if (downAt !== null) emitted.push(...this.up());
      if (pendingMarks(all)) {
        if (!letterEmitted) {
          emitted.push(pushGap('letter'));
          letterEmitted = true;
        }
        return emitted;
      }
      if (!letterEmitted && all.length > 0) {
        emitted.push(pushGap('letter'));
        letterEmitted = true;
      }
      if (!wordEmitted) {
        emitted.push(pushGap('word'));
        wordEmitted = true;
        letterEmitted = true;
      } else {
        emitted.push(pushGap('word'));
      }
      lastUpAt = options.clock.now();
      return emitted;
    },
    setWpm(next) {
      wpm = clampMachineWpm(next);
    },
    setTimingProfile(next) {
      profile = next === 'itu' ? 'itu' : 'learner';
    },
    setIdleCommit(enabled) {
      idleCommit = enabled;
    },
    events: () => all.slice(),
    clear() {
      all.length = 0;
      downAt = null;
      lastUpAt = null;
      letterEmitted = false;
      wordEmitted = false;
    },
    snapshot: () => displayFromEvents(all),
    wpm: () => wpm,
    timingProfile: () => profile,
    decodeTiming: () => timingNow(),
    needsIdleTick: () => {
      if (!idleCommit || downAt !== null || lastUpAt === null) return false;
      if (!letterEmitted) return true;
      return Number.isFinite(timingNow().wordGapMs) && !wordEmitted;
    },
    isDown: () => downAt !== null,
  };
}

export type StraightKeyScriptStep =
  | { t: number; action: 'down' | 'up' | 'tick' }
  | { t: number; action: 'wpm'; wpm: number };

export function runStraightKeyScript(
  script: readonly StraightKeyScriptStep[],
  options: { wpm?: number; until?: number; timingProfile?: StraightKeyTimingProfile } = {},
): MorseKeyEvent[] {
  const wpm = options.wpm ?? DEFAULT_MACHINE_WPM;
  const timingProfile = options.timingProfile ?? 'learner';
  let time = 0;
  const session = createStraightKeySession({ clock: { now: () => time }, wpm, timingProfile });
  const sorted = [...script].sort((a, b) => a.t - b.t);

  for (const step of sorted) {
    time = step.t;
    if (step.action === 'down') session.down();
    else if (step.action === 'up') session.up();
    else if (step.action === 'wpm') session.setWpm(step.wpm);
    else session.tick();
  }

  const lastT = sorted.length > 0 ? sorted[sorted.length - 1]!.t : 0;
  const letterMs = session.decodeTiming().letterGapMs;
  time = options.until ?? lastT + letterMs;
  session.tick();
  return session.events();
}
