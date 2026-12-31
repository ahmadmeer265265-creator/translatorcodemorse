import { buildTimeline } from './morse-audio';

export function mountIllustration(plate: HTMLElement) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const action = plate.querySelector<HTMLButtonElement>('.folio-touch');
  let timer: number;
  const animate = () => {
    if (reduced.matches) return;
    window.clearTimeout(timer);
    plate.classList.add('is-engaged');
    timer = window.setTimeout(() => plate.classList.remove('is-engaged'), 950);
  };
  action?.addEventListener('click', animate);
  action?.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') animate();
  });

  if (plate.dataset.scene === 'camera') {
    const file = document.querySelector('[data-image-translator] [data-file]');
    file?.addEventListener('change', animate);
    document.querySelectorAll('[data-sample], [data-camera-shutter]').forEach(button =>
      button.addEventListener('click', animate));
  }

  const player = plate.querySelector<HTMLElement>('.folio-sample');
  if (player) mountExample(plate, player, reduced);
}

// The article examples are independent of the translator and never request the mic.
function mountExample(plate: HTMLElement, player: HTMLElement, reduced: MediaQueryList) {
  const play = player.querySelector<HTMLButtonElement>('[data-listen]')!;
  const rate = player.querySelector<HTMLSelectElement>('[data-rate]')!;
  const pick = player.querySelector<HTMLSelectElement>('[data-character]');
  const marks = player.querySelector<HTMLElement>('.folio-marks')!;
  const message = player.querySelector<HTMLOutputElement>('output')!;
  const card = plate.querySelector<SVGGElement>('#cardCode');
  const letter = plate.querySelector('#bigCharacter');
  const label = player.querySelector('strong');
  const beacon = plate.dataset.scene === 'beacon';
  let code = player.dataset.code!;
  let voice: OscillatorNode | undefined;
  let audio: AudioContext | undefined;
  let frame = 0;
  let expiry: number;
  let markList: HTMLElement[] = [];

  function announce(text: string) {
    message.textContent = text;
    message.hidden = false;
    clearTimeout(expiry);
    expiry = window.setTimeout(() => { message.hidden = true; }, 2700);
  }
  function button(active: boolean) {
    const verb = active ? 'Stop' : 'Play';
    const name = pick?.selectedOptions[0]?.textContent ?? label?.textContent;
    play.setAttribute('aria-label', verb + ' ' + name + ' in Morse code');
    play.querySelector('span')!.textContent = verb;
    play.querySelector('path')!.setAttribute('d', active ? 'M3 3h14v14H3Z' : 'M4 2L18 10L4 18Z');
  }
  function stop() {
    cancelAnimationFrame(frame);
    if (voice) {
      // A second tap can cancel playback while the browser is still resuming audio.
      if (voice.onended) {
        voice.onended = null;
        voice.stop();
      }
      voice.disconnect();
      voice = undefined;
    }
    plate.classList.remove('is-playing', 'is-keyed');
    plate.querySelectorAll('.is-sounding').forEach(el => el.classList.remove('is-sounding'));
    button(false);
  }
  function paint() {
    stop();
    code = pick?.value ?? code;
    const written = beacon ? '... --- ...' : code;
    marks.replaceChildren();
    marks.setAttribute('aria-label', written);
    for (const group of written.split(' ')) {
      const chunk = document.createElement('span');
      if (group === '/') chunk.textContent = '/';
      else for (const mark of group) {
        const bit = document.createElement('i');
        if (mark === '-') bit.className = 'dash';
        chunk.append(bit);
      }
      marks.append(chunk);
    }
    markList = Array.from(marks.querySelectorAll('i'));
    if (card && letter && pick) {
      letter.textContent = pick.selectedOptions[0]!.textContent;
      card.replaceChildren();
      let width = 0;
      for (const mark of code) {
        const size = mark === '.' ? 9 : 25;
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('x', String(width));
        rect.setAttribute('y', '-4.5');
        rect.setAttribute('width', String(size));
        rect.setAttribute('height', '9');
        rect.setAttribute('rx', '4.5');
        card.append(rect);
        width += size + 6;
      }
      width -= 6;
      card.setAttribute('transform', 'translate(107 113) scale(' + Math.min(1, 153 / width) + ') translate(' + (-width / 2) + ' 0)');
    }
  }

  async function listen() {
    if (voice) { stop(); return; }
    try {
      const ctx = audio ??= new AudioContext({ latencyHint: 'interactive' });
      const osc = voice = ctx.createOscillator();
      button(true);
      if (ctx.state !== 'running') await ctx.resume();
      if (voice !== osc) return;
      const gain = ctx.createGain();
      osc.frequency.value = 600;
      osc.connect(gain).connect(ctx.destination);
      gain.gain.value = 0;
      const start = ctx.currentTime + 0.015;
      let cursor = start;
      const cues: { from: number; to: number }[] = [];
      for (const segment of buildTimeline(code, { wpm: Number(rate.value) })) {
        const end = cursor + segment.ms / 1000;
        if (segment.on) {
          gain.gain.setValueAtTime(0, cursor);
          gain.gain.linearRampToValueAtTime(0.22, cursor + 0.005);
          gain.gain.setValueAtTime(0.22, end - 0.005);
          gain.gain.linearRampToValueAtTime(0, end);
          cues.push({ from: cursor, to: end });
        }
        cursor = end;
      }
      osc.onended = () => { if (voice === osc) stop(); };
      osc.start(start);
      osc.stop(cursor + 0.01);
      plate.classList.add('is-playing');
      let last = -1;
      const tick = () => {
        if (voice !== osc || reduced.matches) return;
        const t = ctx.currentTime;
        const index = cues.findIndex(c => c.from <= t && t < c.to);
        if (index !== last) {
          markList[last]?.classList.remove('is-sounding');
          markList[index]?.classList.add('is-sounding');
          card?.children[last]?.classList.remove('is-sounding');
          card?.children[index]?.classList.add('is-sounding');
          plate.classList.toggle('is-keyed', index >= 0);
          last = index;
        }
        frame = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      stop();
      announce('Audio unavailable. Try another browser.');
    }
  }
  player.querySelector('[data-clip]')?.addEventListener('click', async () => {
    const value = beacon ? '... --- ...' : code;
    try { await navigator.clipboard.writeText(value); announce('Morse code copied'); }
    catch { announce(value); }
  });
  play.addEventListener('click', listen);
  rate.addEventListener('change', stop);
  pick?.addEventListener('change', paint);
  window.addEventListener('pagehide', stop);
  paint();

  // Keep the original text, native anchors and printable table intact.
  if (pick) {
    document.querySelectorAll<HTMLTableRowElement>('.morse-chart tbody tr').forEach(row => {
      const cell = row.cells[1];
      if (!cell) return;
      const playRow = document.createElement('button');
      playRow.type = 'button';
      playRow.className = 'folio-row';
      playRow.textContent = cell.textContent;
      playRow.setAttribute('aria-label', 'Play ' + row.cells[0]!.textContent!.trim() + ' ' + cell.textContent);
      playRow.addEventListener('click', () => {
        pick.value = cell.textContent!.trim();
        paint();
        void listen();
      });
      cell.replaceChildren(playRow);
    });
  }
}
