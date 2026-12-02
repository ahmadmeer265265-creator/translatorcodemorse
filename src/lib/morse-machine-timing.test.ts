import { describe, expect, it } from 'vitest';
import { iambicUnitMs } from './iambic-keyer';
import { eventsToText } from './morse-key-events';
import { encode } from './morse';
import {
  classifyMachineGap,
  classifyMachineMark,
  createStraightKeySession,
  DEFAULT_MACHINE_WPM,
  displayFromEvents,
  flushedEvents,
  LEARNER_STRAIGHT_KEY_TIMING,
  machineTiming,
  pendingMarks,
  runStraightKeyScript,
  standardCheckboxFromTimingProfile,
  straightKeyDecodeTiming,
  timingProfileFromStandardCheckbox,
} from './morse-machine-timing';

describe('machineTiming', () => {
  it('uses the same 1200/WPM unit as the iambic keyer', () => {
    for (const wpm of [5, 20, 40]) {
      const timing = machineTiming(wpm);
      expect(timing.unitMs).toBe(iambicUnitMs(wpm));
      expect(timing.ditMs).toBe(timing.unitMs);
      expect(timing.dashMs).toBe(3 * timing.unitMs);
      expect(timing.dashThresholdMs).toBe(2 * timing.unitMs);
      expect(timing.elementGapMs).toBe(timing.unitMs);
      expect(timing.letterGapMs).toBe(3 * timing.unitMs);
      expect(timing.wordGapMs).toBe(7 * timing.unitMs);
    }
  });

  it('clamps to 5–40 WPM', () => {
    expect(machineTiming(1).wpm).toBe(5);
    expect(machineTiming(99).wpm).toBe(40);
    expect(machineTiming(DEFAULT_MACHINE_WPM).unitMs).toBe(60);
  });
});

describe('classifyMachineMark / classifyMachineGap', () => {
  it('splits dit and dah at two units', () => {
    const { dashThresholdMs } = machineTiming(20);
    expect(classifyMachineMark(dashThresholdMs - 1, 20)).toBe('.');
    expect(classifyMachineMark(dashThresholdMs, 20)).toBe('-');
    expect(classifyMachineMark(1, 20)).toBe('.');
    expect(classifyMachineMark(5_000, 20)).toBe('-');
  });

  it('uses 3-unit letter gaps and 7-unit word gaps', () => {
    const { letterGapMs, wordGapMs } = machineTiming(20);
    expect(classifyMachineGap(letterGapMs - 1, 20)).toBe('element');
    expect(classifyMachineGap(letterGapMs, 20)).toBe('letter');
    expect(classifyMachineGap(wordGapMs - 1, 20)).toBe('letter');
    expect(classifyMachineGap(wordGapMs, 20)).toBe('word');
  });

  it('scales the same ratios at 5 WPM and 40 WPM', () => {
    expect(classifyMachineMark(machineTiming(5).dashThresholdMs - 1, 5)).toBe('.');
    expect(classifyMachineMark(machineTiming(5).dashThresholdMs, 5)).toBe('-');
    expect(classifyMachineGap(machineTiming(40).letterGapMs, 40)).toBe('letter');
    expect(classifyMachineGap(machineTiming(40).wordGapMs, 40)).toBe('word');
  });
});

describe('straight-key session', () => {
  it('decodes SOS from short and long holds at 20 WPM', () => {
    const unit = machineTiming(20).unitMs;
    const events = runStraightKeyScript(
      [
        { t: 0, action: 'down' },
        { t: unit, action: 'up' },
        { t: 2 * unit, action: 'down' },
        { t: 3 * unit, action: 'up' },
        { t: 4 * unit, action: 'down' },
        { t: 5 * unit, action: 'up' },
        { t: 5 * unit + 3 * unit, action: 'tick' },
        { t: 9 * unit, action: 'down' },
        { t: 12 * unit, action: 'up' },
        { t: 13 * unit, action: 'down' },
        { t: 16 * unit, action: 'up' },
        { t: 17 * unit, action: 'down' },
        { t: 20 * unit, action: 'up' },
        { t: 23 * unit, action: 'tick' },
        { t: 24 * unit, action: 'down' },
        { t: 25 * unit, action: 'up' },
        { t: 26 * unit, action: 'down' },
        { t: 27 * unit, action: 'up' },
        { t: 28 * unit, action: 'down' },
        { t: 29 * unit, action: 'up' },
      ],
      { timingProfile: 'itu' },
    );
    expect(displayFromEvents(events).text).toBe('SOS');
    expect(displayFromEvents(events).morse).toBe(encode('SOS').output);
  });

  it('does not decode an in-progress letter until the 3-unit gap', () => {
    const unit = machineTiming(20).unitMs;
    let time = 0;
    const session = createStraightKeySession({ clock: { now: () => time }, wpm: 20, timingProfile: 'itu' });
    session.down();
    time = unit;
    session.up();
    expect(session.snapshot()).toMatchObject({ morse: '.', text: '', pending: '.' });
    time = unit + 3 * unit;
    session.tick();
    expect(session.snapshot()).toMatchObject({ morse: '.', text: 'E', pending: '' });
  });

  it('inserts a word gap after 7 units idle', () => {
    const unit = machineTiming(20).unitMs;
    const events = runStraightKeyScript(
      [
        { t: 0, action: 'down' },
        { t: unit, action: 'up' },
        { t: unit + 7 * unit, action: 'down' },
        { t: unit + 7 * unit + 3 * unit, action: 'up' },
      ],
      { wpm: 20, until: unit + 7 * unit + 3 * unit + 3 * unit, timingProfile: 'itu' },
    );
    expect(eventsToText(flushedEvents(events)).output).toBe('E T');
  });

  it('measures idle from release to the next press, not through the hold', () => {
    const unit = machineTiming(20).unitMs;
    let time = 0;
    const session = createStraightKeySession({ clock: { now: () => time }, wpm: 20, timingProfile: 'itu' });
    session.down();
    time = unit;
    session.up();
    time = unit + unit;
    session.down();
    time = unit + unit + 3 * unit;
    session.up();
    time = unit + unit + 3 * unit + 3 * unit;
    session.tick();
    expect(session.snapshot().text).toBe('A');
    expect(pendingMarks(session.events())).toBe('');
  });

  it('applies a new WPM to later presses without using homepage tap thresholds', () => {
    let time = 0;
    const session = createStraightKeySession({ clock: { now: () => time }, wpm: 40, timingProfile: 'itu' });
    session.down();
    time = 100;
    session.up();
    expect(session.snapshot().pending).toBe('-');
    session.setWpm(5);
    time = 200;
    session.down();
    time = 300;
    session.up();
    expect(session.snapshot().pending.endsWith('.')).toBe(true);
  });
});

describe('Learner straight-key timing profile', () => {
  it('is a timing object, not a WPM, with dash < letter and no auto word gap', () => {
    const { dashThresholdMs, letterGapMs, wordGapMs } = LEARNER_STRAIGHT_KEY_TIMING;
    expect(dashThresholdMs).toBe(400);
    expect(letterGapMs).toBe(2500);
    expect(Number.isFinite(wordGapMs)).toBe(false);
    expect(dashThresholdMs).toBeLessThan(letterGapMs);
    expect(straightKeyDecodeTiming(5, 'learner')).toEqual(LEARNER_STRAIGHT_KEY_TIMING);
    expect(straightKeyDecodeTiming(40, 'learner')).toEqual(LEARNER_STRAIGHT_KEY_TIMING);
    expect(straightKeyDecodeTiming(20, 'learner').letterGapMs).not.toBe(machineTiming(20).letterGapMs);
    expect(DEFAULT_MACHINE_WPM).toBe(20);
  });

  it('is live: 250ms is a dot and 450ms is a dash (ITU 20 WPM reads 250ms as a dash)', () => {
    expect(classifyMachineMark(250, 20)).toBe('-');
    expect(classifyMachineMark(450, 20)).toBe('-');

    let time = 0;
    const session = createStraightKeySession({ clock: { now: () => time }, wpm: 20 });
    expect(session.timingProfile()).toBe('learner');
    session.down();
    time = 250;
    session.up();
    expect(session.snapshot().pending).toBe('.');

    time = 400;
    session.down();
    time = 850;
    session.up();
    expect(session.snapshot().pending.endsWith('-')).toBe(true);
  });

  it('keeps a 1500ms idle in the same letter and starts a new letter at 2500ms', () => {
    let time = 0;
    const session = createStraightKeySession({ clock: { now: () => time }, wpm: 20 });
    session.down();
    time = 80;
    session.up();
    time = 80 + 1500;
    session.down();
    time = 80 + 1500 + 80;
    session.up();
    expect(session.snapshot()).toMatchObject({ pending: '..', text: '' });

    time = 80 + 1500 + 80 + 2500;
    session.tick();
    expect(session.snapshot()).toMatchObject({ pending: '', text: 'I' });
  });

  it('does not insert an auto word space on Learner (Next letter does that)', () => {
    let time = 0;
    const session = createStraightKeySession({ clock: { now: () => time }, wpm: 20 });
    session.down();
    time = 80;
    session.up();
    time = 80 + 20_000;
    session.tick();
    expect(session.snapshot().text).toBe('E');
    expect(session.events().some((event) => event.kind === 'gap' && event.gap === 'word')).toBe(false);
  });

  it('skips idle commit when Character practice is on', () => {
    let time = 0;
    const session = createStraightKeySession({ clock: { now: () => time }, wpm: 20 });
    session.setIdleCommit(false);
    session.down();
    time = 80;
    session.up();
    time = 80 + 20_000;
    session.tick();
    expect(session.needsIdleTick()).toBe(false);
    expect(session.snapshot()).toMatchObject({ pending: '.', text: '' });
  });

  it('synthetic: 4 fast dits that split as EEEE under ITU group as H under Learner', () => {
    const presses = [
      { tDown: 0, tUp: 80 },
      { tDown: 280, tUp: 360 },
      { tDown: 560, tUp: 640 },
      { tDown: 840, tUp: 920 },
    ];

    const itu = runStraightKeyScript(
      presses.flatMap(({ tDown, tUp }) => [
        { t: tDown, action: 'down' as const },
        { t: tUp, action: 'up' as const },
      ]),
      { wpm: 20, timingProfile: 'itu', until: 920 + machineTiming(20).letterGapMs },
    );
    expect(displayFromEvents(itu).text).toBe('EEEE');

    const learner = runStraightKeyScript(
      presses.flatMap(({ tDown, tUp }) => [
        { t: tDown, action: 'down' as const },
        { t: tUp, action: 'up' as const },
      ]),
      { wpm: 20, until: 920 + LEARNER_STRAIGHT_KEY_TIMING.letterGapMs },
    );
    expect(displayFromEvents(learner).text).toBe('H');
    expect(displayFromEvents(learner).morse).toBe('....');
  });

  it('reload leaves the checkbox and the effective gap matching (Learner, not persisted)', () => {
    let time = 0;
    const session = createStraightKeySession({ clock: { now: () => time }, wpm: DEFAULT_MACHINE_WPM });
    session.setTimingProfile('itu');
    expect(session.decodeTiming().letterGapMs).toBe(machineTiming(20).letterGapMs);

    const checkboxDefault = false;
    const reloadedProfile = timingProfileFromStandardCheckbox(checkboxDefault);
    const reloaded = createStraightKeySession({
      clock: { now: () => time },
      wpm: DEFAULT_MACHINE_WPM,
      timingProfile: reloadedProfile,
    });
    expect(reloadedProfile).toBe('learner');
    expect(standardCheckboxFromTimingProfile(reloaded.timingProfile())).toBe(checkboxDefault);
    expect(reloaded.decodeTiming().letterGapMs).toBe(LEARNER_STRAIGHT_KEY_TIMING.letterGapMs);
    expect(reloaded.decodeTiming()).toEqual(
      straightKeyDecodeTiming(DEFAULT_MACHINE_WPM, reloaded.timingProfile()),
    );
  });

  it('Next letter flushes a pending letter, or inserts a word space when nothing is pending', () => {
    let time = 0;
    const session = createStraightKeySession({ clock: { now: () => time }, wpm: 20 });
    session.down();
    time = 80;
    session.up();
    time = 160;
    session.down();
    time = 240;
    session.up();
    time = 320;
    session.down();
    time = 400;
    session.up();
    expect(session.snapshot()).toMatchObject({ text: '', pending: '...' });
    session.nextLetter();
    expect(session.snapshot()).toMatchObject({ text: 'S', pending: '' });
    session.nextLetter();
    expect(session.snapshot().text).toBe('S');
    expect(session.events().some((event) => event.kind === 'gap' && event.gap === 'word')).toBe(true);
  });

  it('ITU still waits for a word gap after the letter gap', () => {
    let time = 0;
    const session = createStraightKeySession({
      clock: { now: () => time },
      wpm: 20,
      timingProfile: 'itu',
    });
    session.down();
    time = 80;
    session.up();
    time = 80 + machineTiming(20).letterGapMs;
    session.tick();
    expect(session.needsIdleTick()).toBe(true);
    time = 80 + machineTiming(20).wordGapMs;
    session.tick();
    expect(session.needsIdleTick()).toBe(false);
  });

  it('stops needing idle ticks after the letter gap on Learner (no word wait)', () => {
    let time = 0;
    const session = createStraightKeySession({ clock: { now: () => time }, wpm: 20 });
    expect(session.needsIdleTick()).toBe(false);
    session.down();
    time = 80;
    session.up();
    expect(session.needsIdleTick()).toBe(true);
    time = 80 + LEARNER_STRAIGHT_KEY_TIMING.letterGapMs;
    session.tick();
    expect(session.needsIdleTick()).toBe(false);
  });
});

