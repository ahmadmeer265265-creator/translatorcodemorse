import { describe, expect, it } from 'vitest';
import { gapModelFor } from './audio-decode-file';
import { createMicDecoder } from './mic-decode';
import { encode } from './morse';
import { buildTimeline } from './morse-audio';
import { createToneReader, type Tuning } from './tone-reader';

const RATE = 16_000;
type Faults = { cuts?: number; clicks?: number; at?: number; noise?: number; frameMs?: number };
type Sound = { hz?: number; loud?: number; wave?: (turns: number) => number; farnsworthWpm?: number };

const sine = (turns: number) => Math.sin(2 * Math.PI * turns);
/** Morse as samples, with a silence before and after it. */
function tones(text: string, wpm: number, { hz = 637, loud = 0.4, wave = sine, farnsworthWpm = wpm }: Sound = {}) {
  const parts: number[][] = [Array<number>(0.4 * RATE).fill(0)];
  for (const { on, ms } of buildTimeline(encode(text).output, { wpm, farnsworthWpm })) {
    parts.push(Array.from({ length: Math.round((ms * RATE) / 1000) }, (_, i) => (on ? loud * wave((i * hz) / RATE) : 0)));
  }
  return [...parts.flat(), ...Array<number>(1.5 * RATE).fill(0)];
}

/** The same noise on every run. */
function noise(seed = 7) {
  let state = seed;
  return () => (state = (state * 16_807) % 2_147_483_647) / 1_073_741_823 - 1;
}

/** Sounds of 40 to 300 ms with pauses between them, as from a busy room. */
function bursts(sound: (i: number) => number, seconds = 12) {
  const random = noise(11);
  const out = Array<number>(seconds * RATE).fill(0);
  for (let at = 0.3; at < seconds - 0.6; at += 0.55 + 0.2 * random()) {
    const length = 0.17 + 0.13 * random();
    for (let i = 0; i < length * RATE; i += 1) out[Math.round(at * RATE) + i] = sound(i);
  }
  return out;
}

/** Plays Morse into a stand-in analyser, one screen frame at a time, and returns what the decoder reads. */
function listen(text: string, wpm: number, { cuts = 0, clicks = 0, at = 0.4, noise = 0, frameMs = 17 }: Faults = {}) {
  const count = (ms: number) => Math.round((ms * RATE) / 1000);
  const parts: number[][] = [Array<number>(count(400)).fill(0)];
  for (const { on, ms } of buildTimeline(encode(text).output, { wpm })) {
    const part = Array.from({ length: count(ms) }, (_, i) => (on ? 0.4 * Math.sin(i / 4) : 0));
    const from = count(ms * at);
    for (let i = from; i < from + count(on ? cuts : clicks); i += 1) part[i] = on ? 0 : 0.4 * Math.sin(i / 3);
    parts.push(part);
  }
  parts.push(Array<number>(count(1500)).fill(0));
  let seed = 7;
  const signal = Float32Array.from(parts.flat(), (value) => {
    seed = (seed * 16_807) % 2_147_483_647;
    return value + noise * (seed / 1_073_741_823 - 1);
  });

  return read(signal, { frameMs, threshold: 0.05 });
}

type Reading = { frameMs?: number; threshold?: number; tuning?: Tuning | ((second: number) => Tuning); decoder?: Parameters<typeof createMicDecoder>[0] };

/** What the decoder makes of the samples, one screen frame at a time. */
function read(signal: ArrayLike<number>, { frameMs = 17, threshold = 0.02, tuning = {}, decoder: options }: Reading = {}) {
  const context = { sampleRate: RATE, currentTime: 0 };
  const analyser = {
    context,
    fftSize: 2048,
    getFloatTimeDomainData(target: Float32Array) {
      const end = Math.round(context.currentTime * RATE);
      for (let i = 0; i < target.length; i += 1) target[i] = signal[end - target.length + i] ?? 0;
    },
  } as unknown as AnalyserNode;
  const decoder = createMicDecoder(options);
  const reader = createToneReader(analyser, (run) => decoder.push(run));
  for (let time = 0, frame = 0; time < signal.length / RATE; frame += 1) {
    time += (frameMs * (frame % 3 === 0 ? 1.4 : 0.8)) / 1000;
    context.currentTime = Math.min(time, signal.length / RATE);
    const heard = reader.read(threshold, typeof tuning === 'function' ? tuning(time) : tuning);
    decoder.silence(heard?.silenceMs ?? 0);
  }
  reader.finish();
  decoder.flush();
  return decoder.snapshot().text.trim();
}

const TEXT = 'PARIS SOS CQ 73';

describe('reading Morse from the microphone', () => {
  it.each([5, 8, 10, 13, 15, 18, 20, 25, 30, 40])('reads %i WPM', (wpm) => {
    expect(listen(TEXT, wpm)).toBe(TEXT);
  });

  // A cut or click near the start, the middle and the end of the mark or gap.
  const everywhere = (wpms: number[]) => wpms.flatMap((wpm) => [0.15, 0.4, 0.7].map((at) => ({ wpm, at })));

  it.each(everywhere([5, 13, 20, 30]))('ignores a 10 ms cut in every mark at $wpm WPM, $at of the way in', ({ wpm, at }) => {
    expect(listen(TEXT, wpm, { cuts: 10, at })).toBe(TEXT);
  });

  it.each(everywhere([5, 13, 20]))('ignores an 8 ms click in every gap at $wpm WPM, $at of the way in', ({ wpm, at }) => {
    expect(listen(TEXT, wpm, { clicks: 8, at })).toBe(TEXT);
  });

  it('reads through background noise', () => {
    expect(listen(TEXT, 20, { noise: 0.05 })).toBe(TEXT);
  });

  it('loses nothing when a busy phone draws three frames a second', () => {
    expect(listen(TEXT, 20, { frameMs: 230 })).toBe(TEXT);
  });
});

describe('sounds that are not Morse', () => {
  const random = noise();
  let slow = 0;

  it.each([
    ['silence', Array<number>(4 * RATE).fill(0)],
    ['very quiet noise', Array.from({ length: 4 * RATE }, () => 0.01 * random())],
    ['a hiss that goes on', Array.from({ length: 4 * RATE }, (_, i) => (i > RATE && i < 3 * RATE ? 0.2 * random() : 0))],
    ['bursts of hiss', bursts(() => 0.4 * random())],
    ['bursts of rumble', bursts(() => (slow = 0.97 * slow + 0.12 * random()))],
    ['rattling', bursts((i) => 0.5 * random() * (i % 700 < 200 ? 1 : 0.05))],
  ])('%s writes nothing', (_, signal) => {
    expect(read(signal)).toBe('');
    expect(read(signal, { tuning: { frequencyHz: 650 } })).toBe('');
  });

  it('bursts before, between and after the words leave the words alone', () => {
    const quiet = [...bursts(() => 0.3 * random(), 3), ...tones('SOS', 18), ...bursts(() => 0.3 * random(), 3), ...tones('PARIS', 18)];
    expect(read(quiet).replace(/\s+/g, ' ')).toBe('SOS PARIS');
  });
});

describe('every kind of tone', () => {
  it.each([220, 440, 637, 1010, 1500, 2400, 3900])('reads %i Hz without being told the pitch', (hz) => {
    for (const loud of [0.035, 0.6]) expect(read(tones(TEXT, 20, { hz, loud }))).toBe(TEXT);
  });

  it.each([
    ['a square wave', (turns: number) => Math.sign(sine(turns))],
    ['a sawtooth', (turns: number) => 2 * (turns % 1) - 1],
    ['a buzzer, louder in its overtones', (turns: number) => (sine(turns) + 3 * sine(3 * turns) + 3 * sine(5 * turns)) / 5],
    ['a whistle that wavers', (turns: number) => sine(turns + 6 * sine(turns / 220))],
  ])('reads %s', (_, wave) => {
    for (const wpm of [8, 13, 20]) expect(read(tones(TEXT, wpm, { wave }))).toBe(TEXT);
  });

  it('reads on when the pitch changes', () => {
    expect(read([...tones('SOS', 20, { hz: 500 }), ...tones('PARIS', 20, { hz: 900 })]).replace(/\s+/g, ' ')).toBe('SOS PARIS');
  });

  it('reads a loud tone in a room that echoes', () => {
    const echo = tones(TEXT, 18);
    for (const [ms, part] of [[13, 0.45], [29, 0.3], [47, 0.16]] as const) {
      const back = (ms * RATE) / 1000;
      for (let i = echo.length - 1; i >= back; i -= 1) echo[i]! += part * echo[i - back]!;
    }
    expect(read(echo)).toBe(TEXT);
  });

  it('hears a sender of a tenth of the strength soon after a loud one', () => {
    expect(read([...tones('SOS', 20, { loud: 0.6 }), ...tones('PARIS', 20, { loud: 0.06 })]).replace(/\s+/g, ' ')).toBe('SOS PARIS');
  });

  it('keeps Farnsworth spacing apart when both speeds are set by hand', () => {
    const decoder = { lockUnitMs: 60, gapModel: gapModelFor(20, 8) };
    expect(read(tones(TEXT, 20, { farnsworthWpm: 8 }), { decoder })).toBe(TEXT);
  });
});

describe('a pitch set by hand', () => {
  const at650: Tuning = { frequencyHz: 650 };

  it.each([300, 450, 800, 1000, 1500])('does not take a tone of %i Hz for one of 650', (hz) => {
    for (const loud of [0.05, 0.3, 1]) expect(read(tones('SOS', 20, { hz, loud }), { tuning: at650 })).toBe('');
  });

  it.each([8, 13, 20, 30])('reads 650 Hz at %i WPM, weak and strong, and a little beside it', (wpm) => {
    for (const loud of [0.035, 0.8]) expect(read(tones(TEXT, wpm, { hz: 650, loud }), { tuning: at650 })).toBe(TEXT);
    for (const hz of [630, 670]) expect(read(tones(TEXT, wpm, { hz }), { tuning: at650 })).toBe(TEXT);
  });

  it('reads it beside a steady tone of another pitch, and in noise', () => {
    const random = noise();
    const beside = tones(TEXT, 18, { hz: 650, loud: 0.3 });
    expect(read(beside.map((x, i) => x + 0.25 * sine((i * 1500) / RATE)), { tuning: at650 })).toBe(TEXT);
    expect(read(beside.map((x) => x + 0.15 * random()), { tuning: at650 })).toBe(TEXT);
  });

  it('listens wider or sharper with Filter Q', () => {
    const near = tones('SOS', 13, { hz: 760 });
    expect(read(near, { tuning: { frequencyHz: 650, filterQ: 2 } })).toBe('SOS');
    expect(read(near, { tuning: { frequencyHz: 650, filterQ: 20 } })).toBe('');
    expect(read(tones('SOS', 13, { hz: 650 }), { tuning: { frequencyHz: 650, filterQ: 30 } })).toBe('SOS');
  });

  it('counts from the moment it is changed', () => {
    const first = tones('SOS', 20, { hz: 1500 });
    const text = read([...first, ...tones('PARIS', 20, { hz: 1500 })], { tuning: (second) => (second < first.length / RATE ? at650 : { frequencyHz: 1500 }) });
    expect(text).toBe('PARIS');
  });
});
