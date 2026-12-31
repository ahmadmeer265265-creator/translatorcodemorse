export type ToneRun = { type: 'mark' | 'space'; durationMs: number };
/** A pitch set by hand, and how sharply to listen around it. Without one, every pitch is heard. */
export type Tuning = { frequencyHz?: number; filterQ?: number };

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
 * Next to a tone, anything this much weaker counts as silence. A room and a
 * sharp filter ring on after a loud mark, and would fill the gap behind it.
 */
const FAINT = 0.3;
/** A loud tone is forgotten by half every 400 ms, so a weaker sender is heard soon. */
const FADE = 2 ** (-STEP_MS / 400);

/** A pitch may waver by this many steps of 25 Hz within a mark, as in a whistle. */
const WAVER = 3;

/**
 * How much of a sound its two strongest pitches hold from start to end: most of
 * a beep, a buzzer or a whistle, but little of a knock, a hiss or a word.
 */
function pitchShare(sound: Float32Array, sampleRate: number, lowHz: number, highHz: number) {
  // 16,000 samples a second are plenty here, and a few short looks say enough about a long mark.
  const every = Math.max(1, Math.round(sampleRate / 16_000));
  const size = Math.round((sampleRate / every) * 0.02);
  const looks = Math.floor(sound.length / every / size);
  const part = new Float32Array(size);
  const powers: number[][] = [];
  let all = 0;
  for (let look = 0; look < looks; look += Math.max(1, Math.floor(looks / 5))) {
    for (let i = 0; i < size; i += 1) {
      let sum = 0;
      for (let j = 0; j < every; j += 1) sum += sound[(look * size + i) * every + j]!;
      part[i] = sum;
      all += sum ** 2;
    }
    const power: number[] = [];
    for (let hz = lowHz; hz <= highHz; hz += 25) {
      const turn = 2 * Math.cos((2 * Math.PI * hz * every) / sampleRate);
      let last = 0;
      let before = 0;
      for (let i = 0; i < size; i += 1) {
        const now = part[i]! + turn * last - before;
        before = last;
        last = now;
      }
      power.push((2 / size) * (last ** 2 + before ** 2 - turn * last * before));
    }
    powers.push(power);
  }
  if (all === 0) return 1;
  const total = powers[0]!.map((_, k) => powers.reduce((sum, power) => sum + power[k]!, 0));
  /** The strongest pitch overall, followed through every look. Taken out, so that the next call finds another one. */
  const takeStrongest = () => {
    const k = total.indexOf(Math.max(...total));
    total.fill(0, Math.max(0, k - 2 * WAVER), k + 2 * WAVER + 1);
    return powers.reduce((sum, power) => sum + Math.max(...power.slice(Math.max(0, k - WAVER), k + WAVER + 1)), 0);
  };
  return (takeStrongest() + takeStrongest()) / all;
}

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
  /** The position of the oldest sample at hand. */
  let first = next;
  let elapsed = 0;
  let toneStart: number | null = null;
  let toneEnd = 0;
  /** Null until the first mark ends: silence before it is not a gap. */
  let gapStart: number | null = null;
  /** The samples of the open mark. */
  let from = 0;
  let to = 0;
  /** The tone that the rest is measured against, and the one before the open mark. */
  let strength = 0;
  let earlier = 0;
  let hz: number | undefined;
  let q = 8;
  let [x1, x2, y1, y2] = [0, 0, 0, 0];

  /** Knocks, speech and hiss reach the microphone too. A mark is one tone, and at the pitch set by hand if there is one. */
  const isTone = () => {
    const sound = samples.subarray(Math.max(0, from - first), to - first);
    // After a long stall there may be nothing left to look at.
    if (sound.length < step * 4) return true;
    if (!hz) return pitchShare(sound, sampleRate, 200, 5000) >= 0.6;
    // The filter copes with other sounds beside the tone, so it may be a smaller part of the whole.
    const near = Math.max(25, hz / q / 2);
    return pitchShare(sound, sampleRate, hz - near, hz + near) >= 0.35;
  };

  const endMark = () => {
    if (toneStart === null) return;
    if (toneEnd - toneStart >= CLICK_MS && isTone()) {
      if (gapStart !== null) push({ type: 'space', durationMs: toneStart - gapStart });
      push({ type: 'mark', durationMs: toneEnd - toneStart });
      gapStart = toneEnd;
    } else {
      strength = earlier;
    }
    toneStart = null;
  };

  return {
    /**
     * Reads what arrived since the last call: the loudest step, and the silence so far. Null when nothing is new.
     * With a pitch set by hand, only tones near it are marks.
     */
    read(threshold: number, tuning: Tuning = {}): { peak: number; silenceMs: number } | null {
      const end = position();
      if (end - next < step) return null;
      analyser.getFloatTimeDomainData(samples);
      first = end - samples.length;
      if (next < first) {
        elapsed += ((first - next) * 1000) / sampleRate;
        next = first;
      }
      ({ frequencyHz: hz, filterQ: q = 8 } = tuning);
      // The band-pass filter of the file decoder, one sample at a time.
      const turn = (2 * Math.PI * (hz ?? 0)) / sampleRate;
      const alpha = Math.sin(turn) / (2 * q);
      const levelOf = (sum: number) => Math.sqrt(sum / step);
      let peak = 0;
      for (; next + step <= end; next += step, elapsed += STEP_MS) {
        let all = 0;
        let tuned = 0;
        for (let i = next - first; i < next - first + step; i += 1) {
          const x = samples[i]!;
          all += x ** 2;
          if (!hz) continue;
          const y = (alpha * (x - x2) + 2 * Math.cos(turn) * y1 - (1 - alpha) * y2) / (1 + alpha);
          x2 = x1;
          x1 = x;
          y2 = y1;
          y1 = y;
          tuned += y ** 2;
        }
        peak = Math.max(peak, levelOf(all));
        const level = levelOf(hz ? tuned : all);
        const faded = strength * FADE;
        strength = Math.max(level, faded);
        if (level >= Math.max(threshold, strength * FAINT)) {
          if (toneStart === null) {
            toneStart = elapsed;
            from = next;
            earlier = faded;
          }
          toneEnd = elapsed + STEP_MS;
          to = next + step;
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
