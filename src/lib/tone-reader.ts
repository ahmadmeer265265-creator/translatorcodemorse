export type ToneRun = { type: 'mark' | 'space'; durationMs: number };

const STEP_MS = 5;
/**
 * A shorter silence belongs to the mark it interrupts. Room echo or a dropped
 * audio block can cut a tone for a few milliseconds, and a mark split in two
 * halves the learned dot, so the letters after it all read as dashes.
 * The shortest real gap at 40 WPM is 30 ms.
 */
const DIP_MS = 15;
/** A shorter sound is a click, and the gap it falls in goes on. */
const CLICK_MS = 20;

/**
 * Reads marks and gaps from the microphone in 5 ms steps of the audio itself.
 * One reading per screen frame loses short gaps when a phone is busy, and a
 * longer measuring window makes every mark longer and every gap shorter.
 */
export function createToneReader(analyser: AnalyserNode, push: (run: ToneRun) => void) {
  analyser.fftSize = 16384;
  const { sampleRate } = analyser.context;
  const samples = new Float32Array(analyser.fftSize);
  const step = Math.round((sampleRate * STEP_MS) / 1000);
  const position = () => Math.round(analyser.context.currentTime * sampleRate);
  let next = position();
  let elapsed = 0;
  let toneStart: number | null = null;
  let toneEnd = 0;
  /** Null until the first mark ends: silence before it is not a gap. */
  let gapStart: number | null = null;

  const endMark = () => {
    if (toneStart === null) return;
    if (toneEnd - toneStart >= CLICK_MS) {
      if (gapStart !== null) push({ type: 'space', durationMs: toneStart - gapStart });
      push({ type: 'mark', durationMs: toneEnd - toneStart });
      gapStart = toneEnd;
    }
    toneStart = null;
  };

  return {
    /** Reads what arrived since the last call: the loudest step, and the silence so far. Null when nothing is new. */
    read(threshold: number): { peak: number; silenceMs: number } | null {
      const end = position();
      if (end - next < step) return null;
      analyser.getFloatTimeDomainData(samples);
      const first = end - samples.length;
      if (next < first) {
        elapsed += ((first - next) * 1000) / sampleRate;
        next = first;
      }
      let peak = 0;
      for (; next + step <= end; next += step, elapsed += STEP_MS) {
        let sum = 0;
        for (let i = next - first; i < next - first + step; i += 1) sum += samples[i]! ** 2;
        const level = Math.sqrt(sum / step);
        peak = Math.max(peak, level);
        if (level >= threshold) {
          toneStart ??= elapsed;
          toneEnd = elapsed + STEP_MS;
        } else if (elapsed - toneEnd >= DIP_MS) {
          endMark();
        }
      }
      return { peak, silenceMs: toneStart === null && gapStart !== null ? elapsed - gapStart : 0 };
    },
    /** Hands over the mark or gap that is still open. */
    finish() {
      endMark();
      if (gapStart !== null && elapsed > gapStart) push({ type: 'space', durationMs: elapsed - gapStart });
      gapStart = null;
    },
  };
}
