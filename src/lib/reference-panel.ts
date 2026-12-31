import { buildTimeline } from './morse-audio';
import { playMorse, downloadWav, prepareWav, type PlaybackHandle, type AudioSettings } from './morse-player';
import { copySignal, createSignalDisplay, makeMarks, notify } from './signal-display';

export function mountReference(root: HTMLElement) {
  const speed = root.querySelector<HTMLSelectElement>('#speed')!;
  const play = root.querySelector<HTMLButtonElement>('#play')!;
  const label = play.querySelector('span')!;
  const result = root.querySelector<HTMLElement>('#result')!;
  const chosen = root.querySelector('#chosen');
  const card = root.querySelector('#cardCode');
  const entries = [...root.querySelectorAll<HTMLButtonElement>('[data-ch]')];
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-view]')];
  const display = createSignalDisplay(root);
  const sample = root.querySelector<HTMLElement>('[data-phrase]');
  const picker = root.querySelector<HTMLSelectElement>('[data-character]');
  const beads = root.querySelectorAll<SVGRectElement>('[data-counting-row] rect');
  let char = sample?.dataset.phrase ?? 'SOS';
  const playLabel = () => (char === 'I LOVE YOU' ? 'Play' : 'Play ' + char);
  // The distress signal is sent continuously, without letter gaps.
  let code = sample?.dataset.pattern ?? '...---...';
  let ctx: AudioContext | undefined;
  let handle: PlaybackHandle | undefined;
  let generation = 0;
  const settings = (): AudioSettings => ({
    wpm: Number(speed.value),
    farnsworthWpm: Number(speed.value),
    volume: 0.5,
    frequency: 600,
    soundType: 'cw',
    waveform: 'sine',
    repeat: false,
    flash: false,
    vibration: false,
  });

  function idle() {
    handle = undefined;
    display.reset();
    play.classList.remove('is-playing');
    label.textContent = playLabel();
  }
  function stop() {
    generation++;
    handle?.stop(false);
    idle();
  }
  async function listen() {
    const id = ++generation;
    play.classList.add('is-playing');
    label.textContent = 'Stop';
    try {
      ctx ??= new AudioContext({ latencyHint: 'interactive' });
      if (ctx.state !== 'running') await ctx.resume();
      if (id !== generation) return;
      handle = playMorse(ctx, code, settings(), {
        onProgress: display.progress,
        setState(state) {
          if (state === 'finished' || state === 'idle') idle();
        },
        onGroup() {},
        onFlash() {},
        status() {},
        vibrate() {},
      });
    } catch {
      if (id === generation) {
        idle();
        notify(root, 'Audio unavailable. Please try again.');
      }
    }
  }

  function choose(entry: HTMLButtonElement, sound: boolean) {
    stop();
    char = entry.dataset.ch!;
    code = entry.dataset.code!;
    const group = entry.dataset.set;
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.view === group));
    for (const button of entries) {
      button.hidden = button.dataset.set !== group;
      button.setAttribute('aria-pressed', String(button === entry));
    }
    if (chosen) {
      chosen.textContent = char;
      result.replaceChildren(makeMarks(code));
      result.setAttribute('aria-label', code);
    }
    if (picker) {
      picker.value = code;
      // The first rail has ten beads and a 48-unit gap. Count from the left.
      beads.forEach((bead, i) => bead.setAttribute('x', String(4 + 17 * i + (i < Number(char) ? 0 : 48))));
    }
    if (card) {
      root.querySelector('#bigCharacter')!.textContent = char;
      let x = 0;
      card.replaceChildren();
      for (const mark of code) {
        const size = mark === '.' ? 9 : 25;
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        for (const [attr, value] of Object.entries({ x, y: -4.5, width: size, height: 9, rx: 4.5 }))
          rect.setAttribute(attr, String(value));
        card.append(rect);
        x += size + 6;
      }
      const width = x - 6;
      card.setAttribute(
        'transform',
        'translate(107 113) scale(' + Math.min(1, 153 / width) + ') translate(' + -width / 2 + ' 0)',
      );
    }
    label.textContent = playLabel();
    display.draw(buildTimeline(code, settings()));
    if (sound) void listen();
  }

  play.addEventListener('click', () => (play.classList.contains('is-playing') ? stop() : void listen()));
  speed.addEventListener('change', () => {
    stop();
    display.draw(buildTimeline(code, settings()));
  });
  root
    .querySelector('[data-copy="code"]')!
    .addEventListener('click', () => void copySignal(root, chosen || sample ? code : '... --- ...'));
  root.querySelector('#save')?.addEventListener('click', () => {
    const wav = prepareWav(code, settings());
    if (wav && 'bytes' in wav) downloadWav(wav.bytes, char.toLowerCase().replaceAll(' ', '-') + '.wav');
  });
  for (const tab of tabs)
    tab.addEventListener('click', () =>
      choose(
        entries.find((b) => b.dataset.set === tab.dataset.view)!,
        false,
      ),
    );
  for (const button of entries) button.addEventListener('click', () => choose(button, true));
  for (const pair of root.querySelectorAll<HTMLButtonElement>('[data-pair]')) {
    pair.addEventListener('click', () =>
      choose(
        entries.find((b) => b.dataset.ch === pair.dataset.pair)!,
        true,
      ),
    );
  }
  if (picker) {
    picker.addEventListener('change', () => {
      const digit = entries.find((entry) => entry.dataset.code === picker.value);
      if (digit) choose(digit, false);
    });
    // Keep the printable chart and its fragment links. Both views share one player.
    for (const row of document.querySelectorAll<HTMLTableRowElement>('.morse-chart tbody tr')) {
      const entry = entries.find((button) => button.dataset.ch === row.id);
      const cell = row.cells[1];
      if (!entry || !cell) continue;
      const button = document.createElement('button');
      button.className = 'folio-row';
      button.type = 'button';
      button.textContent = cell.textContent;
      button.setAttribute('aria-label', entry.getAttribute('aria-label')!);
      button.addEventListener('click', () => choose(entry, true));
      cell.replaceChildren(button);
    }
  }
  window.addEventListener('pagehide', stop);
  // A digit picked before this script arrived is kept.
  const first = entries.find((entry) => entry.dataset.code === picker?.value) ?? entries[0];
  if (first) choose(first, false);
  else display.draw(buildTimeline(code, settings()));
}
