import { afterEach, describe, expect, it, vi } from 'vitest';
import { openMicrophone } from './microphone-session';

function fixture() {
  const controller = new AbortController();
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] };
  const request = vi.fn(async () => stream);
  const resume = vi.fn(async () => {});
  const close = vi.fn(async () => {});
  class Context {
    state = 'running';
    resume = resume;
    close = close;
  }
  vi.stubGlobal('window', { AudioContext: Context, setTimeout, clearTimeout });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: request } });
  return { controller, request, resume, close, stop, stream };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('microphone startup', () => {
  it('unlocks audio during the tap and releases resources on stop', async () => {
    const { controller, request, resume, close, stop } = fixture();
    const starting = openMicrophone(controller.signal);
    expect(resume).toHaveBeenCalledBefore(request);
    expect(request).toHaveBeenCalledOnce();
    await starting;
    controller.abort();
    expect(stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('discards a late permission grant when the user leaves mic mode', async () => {
    const { controller, close, stop } = fixture();
    const starting = openMicrophone(controller.signal);
    controller.abort();
    await expect(starting).rejects.toMatchObject({ name: 'AbortError' });
    expect(stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('preserves permission errors and closes the unused context', async () => {
    const { controller, request, close } = fixture();
    request.mockRejectedValueOnce(new DOMException('Blocked', 'NotAllowedError'));
    await expect(openMicrophone(controller.signal)).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(close).toHaveBeenCalledOnce();
  });

  it('releases the stream if audio cannot start', async () => {
    const { controller, resume, close, stop } = fixture();
    resume.mockRejectedValueOnce(new Error('Audio blocked'));
    await expect(openMicrophone(controller.signal)).rejects.toThrow('Audio input did not start');
    expect(stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('limits the audio wait after permission, without timing out the permission prompt', async () => {
    vi.useFakeTimers();
    const { controller, request, resume, stream, stop } = fixture();
    request.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(stream), 5000)));
    resume.mockImplementationOnce(() => new Promise(() => {}));
    const result = expect(openMicrophone(controller.signal)).rejects.toThrow('Audio input did not start');
    await vi.advanceTimersByTimeAsync(5000);
    expect(stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000);
    await result;
    expect(stop).toHaveBeenCalledOnce();
  });
});
