import { describe, expect, it } from 'vitest';
import { INCLUDE_TIMING_READOUT } from './morse-machine-timing-readout';

describe('INCLUDE_TIMING_READOUT', () => {
  it('is compiled out unless CF_PAGES_BRANCH is a non-main preview', () => {
    expect(INCLUDE_TIMING_READOUT).toBe(false);
  });
});
