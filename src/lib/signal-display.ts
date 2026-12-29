import type { Segment } from './morse-audio';

export function makeMarks(code: string) {
  const marks = document.createDocumentFragment();
  for (const mark of code) {
    const bit = document.createElement('i');
    bit.className = mark === '-' ? 'mark d' : 'mark';
    marks.append(bit);
  }
  return marks;
}

export function showCode(result: HTMLElement, value: string) {
  const content = document.createDocumentFragment();
  for (const group of value.trim().split(/\s+/)) {
    if (!group) continue;
    const token = document.createElement('span');
    if (group === '/') {
      token.className = 'slash';
      token.textContent = '/';
    } else {
      token.className = 'token';
      const marks = document.createElement('span');
      marks.className = 'marks';
      marks.append(makeMarks(group));
      token.append(marks);
    }
    content.append(token);
  }
  if (!content.childNodes.length) {
    const hint = document.createElement('small');
    hint.textContent = 'Your Morse code will appear here';
    content.append(hint);
  }
  result.replaceChildren(content);
  result.setAttribute('aria-label', value || 'No Morse code');
  result.scrollTop = 0;
}

export function notify(root: HTMLElement, message: string) {
  const notice = root.querySelector<HTMLOutputElement>('.edition-note')!;
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(Number(notice.dataset.timer));
  notice.dataset.timer = String(
    window.setTimeout(() => {
      notice.hidden = true;
    }, 2200),
  );
}

export async function copySignal(root: HTMLElement, value: string) {
  try {
    await navigator.clipboard.writeText(value);
    notify(root, 'Copied');
  } catch {
    notify(root, value);
  }
}

// Both the strip and the artwork follow playback time. No second animation loop.
export function createSignalDisplay(root: HTMLElement) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const art = root.querySelector<SVGElement>('.art')!;
  const strip = root.querySelector<HTMLElement>('#wave');
  const time = root.querySelector<HTMLElement>('#time');
  const result = root.querySelector<HTMLElement>('#result')!;
  const card = root.querySelector('#cardCode');
  const bars = Array.from({ length: strip ? 122 : 0 }, () => document.createElement('i'));
  strip?.replaceChildren(...bars);
  let marks: HTMLElement[] = [];
  let ends: number[] = [];
  let indices: number[] = [];
  let last = -1;
  let lit = 0;
  let position = 0;

  function highlight(index: number) {
    if (index === last) return;
    marks[last]?.classList.remove('active');
    card?.children[last]?.classList.remove('shining');
    last = index;
    marks[index]?.classList.add('active');
    card?.children[index]?.classList.add('shining');
    art.classList.toggle('pulse', index >= 0);
    if (index >= 0 && strip && result.scrollHeight > result.clientHeight) {
      const rect = marks[index]?.getBoundingClientRect();
      const box = result.getBoundingClientRect();
      if (rect && (rect.bottom > box.bottom || rect.top < box.top)) result.scrollTop += rect.top - box.top - 10;
    }
  }

  function reset() {
    highlight(-1);
    art.classList.remove('tuning', 'pulse');
    position = 0;
    while (lit) bars[--lit]!.classList.remove('lit');
  }

  function draw(timeline: Segment[]) {
    reset();
    marks = [...result.querySelectorAll<HTMLElement>('.mark')];
    let total = 0;
    let index = 0;
    ends = timeline.map((seg) => (total += seg.ms));
    indices = timeline.map((seg) => (seg.on ? index++ : -1));
    const seconds = Math.ceil(total / 1000);
    if (time) time.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    let part = 0;
    bars.forEach((bar, i) => {
      const ms = (i / bars.length) * total;
      while (part < ends.length - 1 && ms >= ends[part]!) part++;
      const height = timeline[part]?.on
        ? 30 + Math.round(58 * (0.5 + 0.5 * Math.sin(i * 4.22 + i * i * 0.023)) + 9 * Math.sin(i))
        : 10;
      bar.style.height = height + '%';
    });
  }

  function progress(seconds: number, duration: number) {
    if (reduced.matches || !duration) return;
    art.classList.add('tuning');
    while (position < ends.length && seconds * 1000 >= ends[position]!) position++;
    highlight(indices[position] ?? -1);
    const goal = Math.min(bars.length, Math.floor((seconds / duration) * bars.length));
    while (lit < goal) bars[lit++]!.classList.add('lit');
  }
  return { draw, progress, reset };
}
