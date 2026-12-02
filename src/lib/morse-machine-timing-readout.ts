/**
 * Preview-only timing log. Compiled in when Cloudflare Pages builds a
 * non-main branch. Local and production (main) builds stay clean.
 */
const branch = import.meta.env.CF_PAGES_BRANCH ?? '';
export const INCLUDE_TIMING_READOUT = branch !== '' && branch !== 'main';
