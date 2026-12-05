import { INCLUDE_TIMING_READOUT } from './morse-machine-timing-readout';
import {
  LETTER_GAP_MS,
  TAP_PAD_HINT,
  createTapEngine,
  dashThresholdFromDits,
  formatTapLetterHint,
  type TapEngine,
  type TapSnapshot,
} from './tap-timing';

export type TapMountOptions = {
  root: HTMLElement;
  text: HTMLTextAreaElement;
  morse: HTMLTextAreaElement;
  announce: (message: string) => void;
  vibrateEnabled: () => boolean;
  showSlash: () => boolean;
  onOutput: () => void;
  haltAudio: () => void;
};

export type TapModeHandle = {
  focusPad: () => void;
  destroy: () => void;
  clear: () => void;
  syncFromSettings: () => void;
};

const PAD_CLASS =
  'tap-pad flex min-h-[88px] w-full max-w-sm cursor-pointer touch-manipulation select-none items-center justify-center rounded-2xl border-2 border-line bg-canvas px-4 py-6 text-center text-sm font-semibold text-ink outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-[pressed=true]:border-accent data-[pressed=true]:bg-accent data-[pressed=true]:text-on-accent';
const BTN =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border-2 border-line bg-canvas px-3 text-sm font-medium text-ink';

export function mountTapMode(options: TapMountOptions): TapModeHandle {
  const { root, text, morse, announce, vibrateEnabled, showSlash, onOutput, haltAudio } = options;

  let engine: TapEngine = createTapEngine({ now: () => performance.now() }, showSlash());
  let pressStarted: number | null = null;
  let tickTimer = 0;
  let pointerId: number | null = null;
  let lastMarks = '';
  let lastText = '';
  let lastMorse = '';
  let calibrating = false;
  let lastReleaseMs: number | null = null;
  const calSamples: number[] = [];
  const timingRows: string[] = [];

  const shell = document.createElement('div');
  shell.dataset.tapShell = '';
  shell.className = 'grid gap-2';
  shell.innerHTML = `
    <p class="text-sm font-semibold">Tap input</p>
    <p class="min-h-6 text-sm text-ink" data-tap-hint>${TAP_PAD_HINT}</p>
    <p class="min-h-6 text-sm text-muted" data-tap-pause-hint>${formatTapLetterHint(LETTER_GAP_MS)}</p>
    <button type="button" class="${PAD_CLASS}" data-tap-pad aria-label="${TAP_PAD_HINT}. Short press for dot, long press for dash. Enter for Next letter.">
      ${TAP_PAD_HINT}
    </button>
    <p class="min-h-6 font-mono text-lg tracking-widest text-ink" data-tap-marks aria-live="off"></p>
    <div class="flex flex-wrap gap-2">
      <button type="button" class="${BTN}" data-tap-next>Next letter</button>
      <button type="button" class="${BTN}" data-tap-word>Word break</button>
      <button type="button" class="${BTN}" data-tap-undo>Backspace</button>
      <button type="button" class="${BTN}" data-tap-calibrate>Calibrate</button>
    </div>
    ${
      INCLUDE_TIMING_READOUT
        ? `<aside class="text-xs text-muted" data-tap-timing hidden>
            <p class="font-semibold">Timing (preview)</p>
            <pre data-tap-timing-log></pre>
          </aside>`
        : ''
    }
  `;
  root.append(shell);

  const pad = shell.querySelector('[data-tap-pad]') as HTMLButtonElement;
  const marksEl = shell.querySelector('[data-tap-marks]') as HTMLElement;
  const nextBtn = shell.querySelector('[data-tap-next]') as HTMLButtonElement;
  const wordBtn = shell.querySelector('[data-tap-word]') as HTMLButtonElement;
  const undoBtn = shell.querySelector('[data-tap-undo]') as HTMLButtonElement;
  const calibrateBtn = shell.querySelector('[data-tap-calibrate]') as HTMLButtonElement;
  const timingLog = INCLUDE_TIMING_READOUT
    ? shell.querySelector<HTMLElement>('[data-tap-timing-log]')
    : null;
  const timingPanel = INCLUDE_TIMING_READOUT
    ? shell.querySelector<HTMLElement>('[data-tap-timing]')
    : null;

  const applySnapshot = (snap: TapSnapshot) => {
    const changed = snap.marks !== lastMarks || snap.text !== lastText || snap.morse !== lastMorse;
    if (changed) {
      lastMarks = snap.marks;
      lastText = snap.text;
      lastMorse = snap.morse;
      marksEl.textContent = snap.marks || '\u00a0';
      text.value = snap.text;
      morse.value = snap.morse;
      onOutput();
    }
    if (snap.announcement?.kind === 'letter') {
      announce(`Letter ${snap.announcement.text}`);
    } else if (snap.announcement?.kind === 'word') {
      announce('Word break');
    }
  };

  const clearTick = () => {
    if (tickTimer) window.clearInterval(tickTimer);
    tickTimer = 0;
  };

  const syncTick = () => {
    if (!engine.needsTick()) {
      clearTick();
      return;
    }
    if (tickTimer) return;
    tickTimer = window.setInterval(() => {
      applySnapshot(engine.tick());
      if (!engine.needsTick()) clearTick();
    }, 50);
  };

  const logTiming = (durationMs: number, idleMs: number) => {
    if (!INCLUDE_TIMING_READOUT || !timingLog || !timingPanel) return;
    timingRows.push(
      `${Math.round(durationMs)}ms press, ${Math.round(idleMs)}ms idle → ${durationMs < engine.dashThreshold() ? 'dit' : 'dah'}`,
    );
    if (timingRows.length > 12) timingRows.shift();
    timingPanel.hidden = false;
    timingLog.textContent = timingRows.join('\n');
  };

  const finishCalibrate = () => {
    calibrating = false;
    const next = dashThresholdFromDits(calSamples);
    engine.setDashThreshold(next);
    calSamples.length = 0;
    announce(`Dash threshold ${next} milliseconds`);
  };

  const onPressStart = (event: PointerEvent) => {
    if (pressStarted !== null) return;
    event.preventDefault();
    pressStarted = performance.now();
    pad.dataset.pressed = 'true';
    pointerId = event.pointerId;
    try {
      pad.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    if (!calibrating) {
      engine.pressStart();
      clearTick();
    }
    if (vibrateEnabled()) {
      try {
        navigator.vibrate?.(12);
      } catch {
        // ignore
      }
    }
  };

  const onPressEnd = (event: PointerEvent) => {
    if (pressStarted === null) return;
    if (pointerId !== null && event.pointerId !== pointerId) return;
    event.preventDefault();
    const now = performance.now();
    const duration = now - pressStarted;
    const idle = lastReleaseMs === null ? 0 : Math.max(0, pressStarted - lastReleaseMs);
    lastReleaseMs = now;
    pressStarted = null;
    pointerId = null;
    pad.dataset.pressed = 'false';
    try {
      pad.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    haltAudio();
    if (calibrating) {
      calSamples.push(duration);
      announce(`Tap ${calSamples.length} of 5`);
      if (calSamples.length >= 5) finishCalibrate();
      return;
    }
    logTiming(duration, idle);
    applySnapshot(engine.press(duration));
    syncTick();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (pressStarted !== null) return;
      haltAudio();
      applySnapshot(engine.nextLetter());
      syncTick();
      return;
    }
    if (event.code !== 'Space' && event.key !== ' ') return;
    if (document.activeElement !== pad && !pad.contains(document.activeElement)) return;
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    if (pressStarted !== null) return;
    pressStarted = performance.now();
    pad.dataset.pressed = 'true';
    if (!calibrating) {
      engine.pressStart();
      clearTick();
    }
    if (vibrateEnabled()) {
      try {
        navigator.vibrate?.(12);
      } catch {
        // ignore
      }
    }
  };

  const onKeyUp = (event: KeyboardEvent) => {
    if (event.code !== 'Space' && event.key !== ' ') return;
    if (pressStarted === null) return;
    if (document.activeElement !== pad && !pad.contains(document.activeElement)) return;
    event.preventDefault();
    const now = performance.now();
    const duration = now - pressStarted;
    const idle = lastReleaseMs === null ? 0 : Math.max(0, pressStarted - lastReleaseMs);
    lastReleaseMs = now;
    pressStarted = null;
    pad.dataset.pressed = 'false';
    haltAudio();
    if (calibrating) {
      calSamples.push(duration);
      announce(`Tap ${calSamples.length} of 5`);
      if (calSamples.length >= 5) finishCalibrate();
      return;
    }
    logTiming(duration, idle);
    applySnapshot(engine.press(duration));
    syncTick();
  };

  pad.addEventListener('pointerdown', onPressStart);
  pad.addEventListener('pointerup', onPressEnd);
  pad.addEventListener('pointercancel', onPressEnd);
  pad.addEventListener('keydown', onKeyDown);
  pad.addEventListener('keyup', onKeyUp);

  nextBtn.addEventListener('click', () => {
    haltAudio();
    applySnapshot(engine.nextLetter());
    syncTick();
  });
  wordBtn.addEventListener('click', () => {
    haltAudio();
    applySnapshot(engine.wordBreak());
    syncTick();
  });
  undoBtn.addEventListener('click', () => {
    applySnapshot(engine.undoMark());
  });
  calibrateBtn.addEventListener('click', () => {
    calibrating = true;
    calSamples.length = 0;
    announce('Tap five times to set dash length');
  });

  marksEl.textContent = '\u00a0';

  return {
    focusPad() {
      pad.focus();
    },
    destroy() {
      clearTick();
      shell.remove();
    },
    clear() {
      calibrating = false;
      calSamples.length = 0;
      lastReleaseMs = null;
      applySnapshot(engine.clear());
      clearTick();
    },
    syncFromSettings() {
      engine = createTapEngine({ now: () => performance.now() }, showSlash());
      lastMarks = '';
      lastText = '';
      lastMorse = '';
      marksEl.textContent = '\u00a0';
      clearTick();
    },
  };
}
