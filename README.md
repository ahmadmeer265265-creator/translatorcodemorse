# Morse Code Translator

Static Astro site for [translatorcodemorse.com](https://translatorcodemorse.com).

Built by Mir Labs.

## Scripts

Use pnpm 12.9.1 through Corepack (`corepack enable`, then `corepack pnpm <script>`).

- `pnpm dev` — local dev server
- `pnpm build` — `astro build` plus `scripts/verify-dist.mjs`
- `pnpm preview` — serve `dist/`
- `pnpm test` — Vitest
- `pnpm lighthouse` — local Lighthouse on the built pages (mobile uses realistic `--throttling-method=simulate` / Slow 4G + 4× CPU)
- `node scripts/generate-icons.mjs` — regenerate PNG favicons and the Open Graph image into `public/` (run by hand; commit the PNGs)

## Guide figures on the homepage

The four figures in the homepage guide are drawn in HTML by `src/components/GuidePlate.astro`, with the tool's own
icons and the timing constants from `src/lib/tap-timing.ts`. There are no screenshots to regenerate. If a control is
renamed or moved, change its name there and in `HomeArticle.astro`. `translator-playbar.test.ts` checks that the guide
and the tool use the same names.

## Config you may need before deploy

| File | What to change |
|---|---|
| `src/config/site.ts` | `SITE_URL` (no trailing slash) and `CONTACT_EMAIL` |
| `src/config/pages.ts` | `lastUpdated` (`YYYY-MM-DD`) for each indexable path — edit by hand only when that page’s content materially changes |

## Cloudflare Pages

Use the pnpm `build` script so the dist verifier runs. Do not set the build command to `astro build` alone.

| Setting | Value |
|---|---|
| Framework preset | Astro |
| Build command | `pnpm build` |
| Build output directory | `dist` |
| Node.js version | `22` (`.nvmrc` and `engines`; or `NODE_VERSION=22`) |
| Package manager | pnpm (`packageManager` is `pnpm@12.9.1`) |

`pnpm build` is `astro build && node scripts/verify-dist.mjs`. The second step fails the deploy if a built JS file does not parse, the audio chunk is not lazy, JSON-LD is invalid, the sitemap is wrong, placeholder copy leaked into HTML, or an indexable page fails the title / description / H1 / canonical uniqueness checks.

## Pre-deploy checklist

1. Set `SITE_URL` and `CONTACT_EMAIL` in `src/config/site.ts`.
2. Confirm `lastUpdated` dates in `src/config/pages.ts` for pages whose content changed.
3. `corepack pnpm install --frozen-lockfile`
4. `corepack pnpm test`
5. `corepack pnpm build` (must print `verify-dist: ok`)
6. Optional: `corepack pnpm lighthouse` on a free port
7. Deploy `dist/` with Cloudflare Pages using the settings above

## Stack

Astro 7 (static), TypeScript strict, Tailwind 4, Vitest. No ads, analytics, or third-party client scripts.
