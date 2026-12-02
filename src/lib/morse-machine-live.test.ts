import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  committedTextDelta,
  countIdleLiveRegionWrites,
  writeTextIfChanged,
} from './morse-machine-live';

describe('machine live-region writes', () => {
  it('does not write when the text is unchanged', () => {
    const node = { textContent: 'H' };
    expect(writeTextIfChanged(node, 'H')).toBe(false);
    expect(node.textContent).toBe('H');
    expect(writeTextIfChanged(node, 'HI')).toBe(true);
    expect(node.textContent).toBe('HI');
  });

  it('announces only newly committed letters, not pending marks', () => {
    expect(committedTextDelta('E', 'ET')).toBe('T');
    expect(committedTextDelta('', 'S')).toBe('S');
    expect(committedTextDelta('S', 'S')).toBe('');
  });

  it('MutationObserver idle gate: 0 writes over 5s when nothing changed', () => {
    expect(countIdleLiveRegionWrites({ snapshot: { morse: '....', text: 'H' } })).toBe(0);
  });

  it('records 0 MutationObserver-style callbacks over 5s idle', () => {
    vi.useFakeTimers();
    const node = { textContent: 'H' };
    let mutations = 0;
    const host = {
      get textContent() {
        return node.textContent;
      },
      set textContent(value: string) {
        if (value === node.textContent) return;
        node.textContent = value;
        mutations += 1;
      },
    };
    const id = setInterval(() => {
      writeTextIfChanged(host, 'H');
    }, 40);
    vi.advanceTimersByTime(5_000);
    clearInterval(id);
    expect(mutations).toBe(0);
  });
});

afterEach(() => {
  vi.useRealTimers();
});
