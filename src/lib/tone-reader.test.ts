import { describe, expect, it } from 'vitest';
import { createMicDecoder } from './mic-decode';
import { encode } from './morse';
import { buildTimeline } from './morse-audio';
import { createToneReader } from './tone-reader';

const RATE = 16_000;
type Faults = { cuts?: number; clicks?: number; at?: number; noise?: number; frameMs?: number };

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

  const context = { sampleRate: RATE, currentTime: 0 };
  const analyser = {
    context,
    fftSize: 2048,
    getFloatTimeDomainData(target: Float32Array) {
      const end = Math.round(context.currentTime * RATE);
      for (let i = 0; i < target.length; i += 1) target[i] = signal[end - target.length + i] ?? 0;
    },
  } as unknown as AnalyserNode;
  const decoder = createMicDecoder();
  const reader = createToneReader(analyser, (run) => decoder.push(run));
  for (let time = 0, frame = 0; time < signal.length / RATE; frame += 1) {
    time += (frameMs * (frame % 3 === 0 ? 1.4 : 0.8)) / 1000;
    context.currentTime = Math.min(time, signal.length / RATE);
    decoder.silence(reader.read(0.05)?.silenceMs ?? 0);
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
