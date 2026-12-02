/**
 * PageSpeed Insights (median of 3) for ranking-protection.
 * Usage:
 *   node scripts/round2-psi.mjs --prod https://translatorcodemorse.com --preview https://round-2.translatorcodemorse.pages.dev --out round-2-baseline/psi-r1.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}

const prodBase = (arg('--prod', 'https://translatorcodemorse.com') || '').replace(/\/$/, '');
const previewBase = (arg('--preview', 'https://round-2.translatorcodemorse.pages.dev') || '').replace(/\/$/, '');
const outFile = path.resolve(root, arg('--out', 'round-2-baseline/psi-r1.json'));
const runs = Number(arg('--runs', '3'));
const only = arg('--only', '');

const baseline = JSON.parse(fs.readFileSync(path.join(root, 'round-2-baseline/baseline.json'), 'utf8'));
const paths = only
  ? only.split(',').map((p) => (p.startsWith('/') ? p : `/${p}`))
  : baseline.pages.map((page) => new URL(page.url).pathname);

async function psi(url, strategy) {
  const api = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
  api.searchParams.set('url', url);
  api.searchParams.set('strategy', strategy);
  api.searchParams.set('category', 'PERFORMANCE');
  const response = await fetch(api);
  const json = await response.json();
  if (!response.ok) {
    return { error: json.error?.message || `HTTP ${response.status}`, score: null, lcp: null, cls: null };
  }
  const lhr = json.lighthouseResult;
  const metrics = lhr?.audits || {};
  return {
    score: Math.round((lhr?.categories?.performance?.score ?? 0) * 100),
    lcp: metrics['largest-contentful-paint']?.numericValue ?? null,
    cls: metrics['cumulative-layout-shift']?.numericValue ?? null,
  };
}

function median(values) {
  const nums = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

const results = [];
fs.mkdirSync(path.dirname(outFile), { recursive: true });

for (const pathname of paths) {
  const row = { path: pathname, mobile: {}, desktop: {} };
  for (const strategy of ['mobile', 'desktop']) {
    const prodRuns = [];
    const previewRuns = [];
    for (let i = 0; i < runs; i += 1) {
      const prodUrl = `${prodBase}${pathname}`;
      const previewUrl = `${previewBase}${pathname}`;
      process.stdout.write(`${strategy} ${pathname} run ${i + 1}/${runs} prod...\n`);
      const prod = await psi(prodUrl, strategy);
      process.stdout.write(`${strategy} ${pathname} run ${i + 1}/${runs} preview...\n`);
      const preview = await psi(previewUrl, strategy);
      prodRuns.push(prod);
      previewRuns.push(preview);
      fs.writeFileSync(outFile, `${JSON.stringify({ updatedAt: new Date().toISOString(), results }, null, 2)}\n`);
    }
    const pack = (list) => ({
      runs: list,
      score: median(list.map((r) => r.score)),
      lcp: median(list.map((r) => r.lcp)),
      cls: median(list.map((r) => r.cls)),
    });
    row[strategy] = { prod: pack(prodRuns), preview: pack(previewRuns) };
    const drop = row[strategy].prod.score != null && row[strategy].preview.score != null
      ? row[strategy].prod.score - row[strategy].preview.score
      : null;
    const lcpWorse =
      row[strategy].prod.lcp != null && row[strategy].preview.lcp != null
        ? row[strategy].preview.lcp > row[strategy].prod.lcp
        : null;
    const clsWorse =
      row[strategy].prod.cls != null && row[strategy].preview.cls != null
        ? row[strategy].preview.cls > row[strategy].prod.cls
        : null;
    row[strategy].drop = drop;
    row[strategy].lcpWorse = lcpWorse;
    row[strategy].clsWorse = clsWorse;
    row[strategy].fail = (drop != null && drop > 2) || lcpWorse || clsWorse;
  }
  results.push(row);
  fs.writeFileSync(outFile, `${JSON.stringify({ updatedAt: new Date().toISOString(), results }, null, 2)}\n`);
}

console.log(`wrote ${outFile}`);
for (const row of results) {
  console.log(
    `${row.path}\tmobile ${row.mobile.prod.score}->${row.mobile.preview.score} drop=${row.mobile.drop} LCP ${Math.round(row.mobile.prod.lcp)}->${Math.round(row.mobile.preview.lcp)} CLS ${row.mobile.prod.cls}->${row.mobile.preview.cls} ${row.mobile.fail ? 'FAIL' : 'PASS'}\tdesktop ${row.desktop.prod.score}->${row.desktop.preview.score} drop=${row.desktop.drop} LCP ${Math.round(row.desktop.prod.lcp)}->${Math.round(row.desktop.preview.lcp)} CLS ${row.desktop.prod.cls}->${row.desktop.preview.cls} ${row.desktop.fail ? 'FAIL' : 'PASS'}`,
  );
}
