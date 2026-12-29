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
  let char = 'SOS';
  // The distress signal is sent continuously, without letter gaps.
  let code = '...---...';
  let ctx: AudioContext | undefined;
  let handle: PlaybackHandle | undefined;
  let generation = 0;
  const settings = (): AudioSettings => ({
    wpm: Number(speed.value),
    farnsworthWpm: Number(speed.value),
    volume: 0.27,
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
    label.textContent = 'Play ' + char;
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
    if (card && chosen) {
      chosen.textContent = char;
      root.querySelector('#bigCharacter')!.textContent = char;
      result.replaceChildren(makeMarks(code));
      result.setAttribute('aria-label', code);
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
    label.textContent = 'Play ' + char;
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
    .addEventListener('click', () => void copySignal(root, chosen ? code : '... --- ...'));
  root.querySelector('#save')?.addEventListener('click', () => {
    const wav = prepareWav(code, settings());
    if (wav && 'bytes' in wav) downloadWav(wav.bytes, 'sos.wav');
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
  window.addEventListener('pagehide', stop);
  if (entries[0]) choose(entries[0], false);
  else display.draw(buildTimeline(code, settings()));
}
