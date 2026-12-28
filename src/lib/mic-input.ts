import { openMicrophone } from './microphone-session';
import {
  createMicDecoder,
  type MicDecoder,
  type MicDecoderState,
} from './mic-decode';

export type MicMountOptions = {
  root: HTMLElement;
  text: HTMLTextAreaElement;
  morse: HTMLTextAreaElement;
  announce: (message: string) => void;
  showSlash: () => boolean;
  onOutput: () => void;
  haltAudio: () => void;
};

export type MicModeHandle = {
  focusStart: () => void;
  stop: () => void;
  destroy: () => void;
  clear: () => void;
};

const BTN =
  'inline-flex min-h-11 items-center justify-center rounded-full border-2 border-line bg-canvas px-4 text-sm font-medium text-ink';
const PRIMARY =
  'inline-flex min-h-11 items-center justify-center rounded-full border-2 border-transparent bg-accent px-4 text-sm font-semibold text-on-accent';

/**
 * Map the 0–100 slider to an RMS threshold (0.02 sensitive … 0.12 strict).
 * Floor stays above typical CW tone-ramp / AnalyserNode bleed so letter gaps
 * (3 units) are not eaten into intra gaps at max sensitivity.
 */
const thresholdFor = (sensitivity: number) => 0.02 + ((100 - sensitivity) / 100) * 0.1;

export function mountMicMode(options: MicMountOptions): MicModeHandle {
  const { root, text, morse, announce, showSlash, onOutput, haltAudio } = options;

  const decoder: MicDecoder = createMicDecoder({ showSlash: showSlash() });
  let session: AbortController | null = null;
  let analyser: AnalyserNode | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let rafId = 0;
  let running = false;
  // One clock for both input samples and decoder gaps, independent of display FPS.
  let markStart: number | null = null;
  let spaceStart: number | null = null;
  let lastSample = 0;
  /** Announce throttle: avoid spamming the live region on every frame. */
  let lastAnnounce = 0;
  /** Recent letter count for "still listening" heartbeat announcements. */
  let lettersSinceHeartbeat = 0;
  let sampleBuf: Float32Array<ArrayBuffer> | null = null;

  const shell = document.createElement('div');
  shell.dataset.micShell = '';
  shell.className = 'grid gap-2';
  shell.innerHTML = `
    <p class="text-sm font-semibold">Listen (mic)</p>
    <p class="text-xs text-muted" data-mic-privacy>
      Audio is analyzed on this device only. It is never recorded or sent anywhere.
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <button type="button" class="${PRIMARY}" data-mic-toggle aria-pressed="false">Start listening</button>
    </div>
    <div
      class="h-3 w-full max-w-sm overflow-hidden rounded-full border border-line bg-canvas"
      role="meter"
      aria-label="Microphone level"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow="0"
      data-mic-meter
    >
      <div class="h-full w-0 bg-accent transition-none" data-mic-bar></div>
    </div>
    <label class="grid min-h-11 content-center gap-1 text-sm" data-mic-sens-row>
      <span class="flex items-baseline justify-between gap-3 font-medium">
        <span>Pickup sensitivity</span>
        <output data-mic-sens-value>70</output>
      </span>
      <input class="h-11 w-full max-w-sm" type="range" min="0" max="100" value="70" data-mic-sens />
    </label>
    <p class="min-h-6 font-mono text-lg tracking-widest text-ink" data-mic-marks aria-live="off"></p>
    <p class="hidden text-xs text-muted" data-mic-error role="alert"></p>
  `;
  root.append(shell);

  const toggle = shell.querySelector('[data-mic-toggle]') as HTMLButtonElement;
  const meter = shell.querySelector('[data-mic-meter]') as HTMLElement;
  const bar = shell.querySelector('[data-mic-bar]') as HTMLElement;
  const sens = shell.querySelector('[data-mic-sens]') as HTMLInputElement;
  const sensValue = shell.querySelector('[data-mic-sens-value]') as HTMLOutputElement;
  const marksEl = shell.querySelector('[data-mic-marks]') as HTMLElement;
  const errorEl = shell.querySelector('[data-mic-error]') as HTMLElement;

  const setError = (message: string) => {
    if (!message) {
      errorEl.textContent = '';
      errorEl.classList.add('hidden');
      return;
    }
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
  };

  const applyState = (state: MicDecoderState) => {
    marksEl.textContent = state.marks || ' ';
    text.value = state.text;
    morse.value = state.morse;
    onOutput();
  };

  const announceNow = (message: string) => {
    lastAnnounce = performance.now();
    announce(message);
  };

  const teardownAudio = () => {
    session?.abort();
    session = null;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    running = false;
    markStart = spaceStart = null;
    source?.disconnect();
    analyser?.disconnect();
    source = null;
    analyser = null;
    sampleBuf = null;
    bar.style.width = '0%';
    meter.setAttribute('aria-valuenow', '0');
  };

  const setListeningUi = (listening: boolean) => {
    toggle.textContent = listening ? 'Stop listening' : 'Start listening';
    toggle.setAttribute('aria-pressed', listening ? 'true' : 'false');
  };

  const feedMark = (durationMs: number) => {
    decoder.push({ type: 'mark', durationMs });
    const state = decoder.snapshot();
    applyState(state);
    const lastEvent = state.events[state.events.length - 1];
    if (lastEvent?.kind === 'letter') {
      lettersSinceHeartbeat += 1;
      const now = performance.now();
      // Announce each letter but throttle to ~1 per 350ms so fast decode
      // does not spam the live region; also give an occasional heartbeat.
      if (now - lastAnnounce > 350) {
        announceNow(`Letter ${lastEvent.letter.char}`);
        lettersSinceHeartbeat = 0;
      } else if (lettersSinceHeartbeat >= 4) {
        announceNow('Decoding…');
        lettersSinceHeartbeat = 0;
      }
    } else if (lastEvent?.kind === 'word') {
      announceNow('Word break');
    }
  };

  const feedSpace = (durationMs: number) => {
    const prevLetters = decoder.snapshot().text.length;
    decoder.push({ type: 'space', durationMs });
    const state = decoder.snapshot();
    applyState(state);
    if (state.text.length > prevLetters) {
      const lastEvent = state.events[state.events.length - 1];
      if (lastEvent?.kind === 'letter') {
        const now = performance.now();
        if (now - lastAnnounce > 350) announceNow(`Letter ${lastEvent.letter.char}`);
      }
    }
  };

  // A single reading per animation frame loses short gaps when mobile rendering
  // stalls. Consume only the new part of the analyser history in 5 ms windows.
  const readInput = () => {
    if (!analyser || !sampleBuf) return;
    const { sampleRate, currentTime } = analyser.context;
    const end = Math.round(currentTime * sampleRate);
    const windowSize = Math.round(sampleRate / 200);
    if (end - lastSample < windowSize) return;
    analyser.getFloatTimeDomainData(sampleBuf);
    const first = end - sampleBuf.length;
    lastSample = Math.max(lastSample, first);
    const threshold = thresholdFor(Number(sens.value));
    let peak = 0;
    while (lastSample + windowSize <= end) {
      const start = lastSample - first;
      let sum = 0;
      for (let i = start; i < start + windowSize; i += 1) {
        const value = sampleBuf[i]!;
        sum += value * value;
      }
      const level = Math.sqrt(sum / windowSize);
      peak = Math.max(peak, level);
      const now = (lastSample * 1000) / sampleRate;
      lastSample += windowSize;
      if (level >= threshold && markStart === null) {
        if (spaceStart !== null) feedSpace(now - spaceStart);
        spaceStart = null;
        markStart = now;
      } else if (level < threshold && markStart !== null) {
        feedMark(now - markStart);
        markStart = null;
        spaceStart = now;
      }
    }
    if (spaceStart !== null) {
      const before = decoder.snapshot();
      const after = decoder.silence((lastSample * 1000) / sampleRate - spaceStart);
      if (after.text !== before.text || after.marks !== before.marks) applyState(after);
    }
    const pct = Math.min(100, Math.round(peak * 400));
    bar.style.width = `${pct}%`;
    meter.setAttribute('aria-valuenow', String(pct));
  };

  const tick = () => {
    if (!running) return;
    readInput();
    rafId = requestAnimationFrame(tick);
  };

  const start = async () => {
    setError('');
    haltAudio();
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This feature needs microphone support, which this browser does not provide.');
      announceNow('Microphone is not supported in this browser.');
      return;
    }
    if (!window.isSecureContext) {
      setError('This feature needs a secure connection (https) to use the microphone.');
      announceNow('A secure connection is required for the microphone.');
      return;
    }
    const current = new AbortController();
    session = current;
    toggle.textContent = 'Starting… Cancel';
    announceNow('Starting microphone. Allow access if prompted.');
    try {
      const { ctx, stream } = await openMicrophone(current.signal);
      if (current.signal.aborted) return;
      source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 16384;
      sampleBuf = new Float32Array(analyser.fftSize);
      lastSample = Math.round(ctx.currentTime * ctx.sampleRate);
      source.connect(analyser);
      stream.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (current.signal.aborted) return;
        stop(true);
        setError('Microphone disconnected. Check your device and try again.');
      }, { once: true });
    } catch (err) {
      if (current.signal.aborted) return;
      teardownAudio();
      setListeningUi(false);
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setError('Microphone access was denied. Allow microphone access in your browser’s site settings to use this mode.');
        announceNow('Microphone access was denied.');
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        setError('No microphone was found on this device.');
        announceNow('No microphone was found.');
      } else {
        setError('Could not start the microphone. Check that no other app is using it and try again.');
        announceNow('Could not start the microphone.');
      }
      return;
    }

    decoder.reset();
    applyState(decoder.snapshot());
    marksEl.textContent = ' ';
    running = true;
    markStart = null;
    spaceStart = null;
    setListeningUi(true);
    announceNow('Listening. Send Morse code near the microphone.');
    rafId = requestAnimationFrame(tick);
  };

  const stop = (silent = false, flush = true) => {
    if (!session) return;
    if (running && analyser && flush) {
      // Flush the last signal only when capture actually started.
      readInput();
      const now = (lastSample * 1000) / analyser.context.sampleRate;
      if (markStart !== null) feedMark(now - markStart);
      if (spaceStart !== null) feedSpace(now - spaceStart);
      decoder.flush();
      applyState(decoder.snapshot());
    }
    teardownAudio();
    setListeningUi(false);
    if (!silent) announceNow('Stopped listening.');
  };

  // Manual edits take precedence over the last microphone snapshot.
  const onEdit = () => stop(false, false);
  text.addEventListener('input', onEdit);
  morse.addEventListener('input', onEdit);

  toggle.addEventListener('click', () => {
    if (session) stop();
    else void start();
  });

  sens.addEventListener('input', () => {
    sensValue.textContent = sens.value;
  });

  // Stop the mic if the tab is hidden while listening (covers navigation
  // away / minimize), so the microphone is never held in the background.
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') stop(true);
  };
  const onPageHide = () => stop(true);
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('visibilitychange', onVisibility);

  marksEl.textContent = ' ';

  return {
    focusStart() {
      toggle.focus();
    },
    stop,
    destroy() {
      text.removeEventListener('input', onEdit);
      morse.removeEventListener('input', onEdit);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      stop(true);
      shell.remove();
    },
    clear() {
      decoder.reset();
      applyState(decoder.snapshot());
      marksEl.textContent = ' ';
    },
  };
}
