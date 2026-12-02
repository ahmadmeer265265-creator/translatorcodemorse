/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly CF_PAGES_BRANCH?: string;
}

declare module '*?at';
declare module '*?mm';
/** Second module id for morse-runs so the image page does not share the homepage chunk. */
declare module '*?image';
