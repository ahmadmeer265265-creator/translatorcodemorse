// Resume in the original tap. Waiting for the permission prompt first can
// lose transient user activation on mobile browsers.
export async function openMicrophone(signal: AbortSignal) {
  const AudioCtx = window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) throw new Error('Web Audio is unavailable');
  const ctx = new AudioCtx();
  let stream: MediaStream | undefined;
  const release = () => {
    stream?.getTracks().forEach(track => track.stop());
    void ctx.close().catch(() => {});
  };
  signal.addEventListener('abort', release, { once: true });
  try {
    const ready = ctx.resume().then(() => true, () => false);
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    // A permission prompt can outlive the mode or even the page.
    if (signal.aborted) {
      stream.getTracks().forEach(track => track.stop());
      throw new DOMException('Cancelled', 'AbortError');
    }
    let timeout: number | undefined;
    try {
      const stalled = new Promise<false>(resolve => {
        timeout = window.setTimeout(() => resolve(false), 3000);
      });
      if (!await Promise.race([ready, stalled]) || ctx.state !== 'running') {
        throw new Error('Audio input did not start');
      }
    } finally {
      window.clearTimeout(timeout);
    }
    return { ctx, stream };
  } catch (error) {
    signal.removeEventListener('abort', release);
    if (!signal.aborted) release();
    throw error;
  }
}
