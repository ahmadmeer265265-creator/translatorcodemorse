# Fonts

Both files are cut down from the Google Fonts releases under the SIL Open Font License 1.1 (see the OFL files).
Vite adds a content hash to their URLs, so the one-year cache on `/_astro/*` is safe.

| File | Use | Contains |
|---|---|---|
| `dm-sans.woff2` | Body and controls | Every character of the original file, weights 400 to 800 |
| `newsreader.woff2` | Headings | Latin letters, digits and heading punctuation, weight 600 |

They are not preloaded on purpose. On a slow phone the preload held back the first paint by about 0.19 s and brought
the fonts forward by only 0.08 s. Text shows in a system font first and then swaps.

The system font is scaled to the same width with `size-adjust` (`src/styles/masthead.css`), so the swap does not move
the page. The percentages come from the text of all 18 pages: DM Sans is 105% as wide as Arial and 105.5% as wide as
Roboto, bold 103% of Arial Bold, and Newsreader 88% of Georgia Bold. Measure again if either font file changes.

If a heading needs a new character, or a rule needs a weight outside these ranges, build the file again from the
original release:

```sh
fonttools varLib.instancer dm-sans.woff2 wght=400:800 -o dm.ttf
pyftsubset dm.ttf --unicodes='*' --layout-features='*' --flavor=woff2 --output-file=dm-sans.woff2
pyftsubset newsreader.woff2 --layout-features='*' --flavor=woff2 --output-file=newsreader.woff2 \
  --unicodes=U+0020-007E,U+00A0,U+00A9,U+00AB,U+00B7,U+00BB,U+00D7,U+00E9,U+00ED,U+2013-2014,U+2018-2019,U+201C-201D,U+2022,U+2026,U+2212
```
