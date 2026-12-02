/** Write a live-region node only when the string actually changed. */
export function writeTextIfChanged(node: { textContent: string | null }, next: string): boolean {
  const current = node.textContent ?? '';
  if (current === next) return false;
  node.textContent = next;
  return true;
}

/** Announcement for committed text only — never pending marks. */
export function committedTextDelta(previous: string, next: string): string {
  if (next === previous) return '';
  if (next.startsWith(previous)) return next.slice(previous.length);
  return next;
}

/**
 * MutationObserver stand-in for the 5s idle gate: replay 40ms ticks against
 * frozen Morse/text snapshots and count DOM writes.
 */
export function countIdleLiveRegionWrites(options: {
  snapshot: { morse: string; text: string };
  intervalMs?: number;
  idleMs?: number;
}): number {
  const intervalMs = options.intervalMs ?? 40;
  const idleMs = options.idleMs ?? 5_000;
  const morse = { textContent: options.snapshot.morse };
  const text = { textContent: options.snapshot.text };
  let writes = 0;
  for (let t = 0; t < idleMs; t += intervalMs) {
    if (writeTextIfChanged(morse, options.snapshot.morse)) writes += 1;
    if (writeTextIfChanged(text, options.snapshot.text)) writes += 1;
  }
  return writes;
}
