import type { Segment } from './morse-audio';

// Use the duration of each tone to shape the existing playback fill.
// The clip path is updated on input/resize, never on the audio clock.
export function mountWave(track: HTMLElement, useIdleMask = false) {
  let tones: { from: number; to: number }[] = [];
  let duration = 0;
  let frame = 0;
  function draw() {
    frame = 0;
    if (!duration && useIdleMask) {
      track.style.removeProperty('clip-path');
      track.style.removeProperty('mask');
      return;
    }
    const width = track.clientWidth;
    const height = track.clientHeight;
    if (!width || !height) return;
    const count = Math.max(32, Math.min(180, Math.round(width / 4.5)));
    const step = width / count;
    let path = '';
    let idx = 0;
    for (let i = 0; i < count; i++) {
      const t = (duration * (i + 0.5)) / count;
      while (idx < tones.length && tones[idx]!.to < t) idx++;
      const tone = tones[idx];
      const amplitude =
        tone && t >= tone.from
          ? 13 +
            24 * Math.sin((Math.PI * (t - tone.from)) / (tone.to - tone.from)) * (0.7 + 0.3 * Math.cos(3.7 * idx)) +
            6 * Math.sin(i * 2.4)
          : 3.5 + Math.abs(4 * Math.cos(i * 0.68));
      const h = ((duration ? amplitude : 3) * height) / 48;
      const r = Math.min(step * 0.29, h / 2);
      const bar = h - 2 * r;
      const x = (i + 0.5) * step - r;
      const y = (height - bar) / 2;
      path += `M${x} ${y}a${r} ${r} 0 0 1 ${2 * r} 0v${bar}a${r} ${r} 0 0 1 ${-2 * r} 0Z`;
    }
    track.style.clipPath = `path("${path}")`;
    if (track.style.clipPath) track.style.mask = 'none';
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  new ResizeObserver(schedule).observe(track);
  return (segments: Segment[]) => {
    duration = 0;
    tones = [];
    for (const seg of segments) {
      if (seg.on) tones.push({ from: duration, to: duration + seg.ms });
      duration += seg.ms;
    }
    schedule();
  };
}
