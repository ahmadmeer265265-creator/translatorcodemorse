/**
 * Local Lighthouse (simulate throttling) prod vs preview for ranking-protection PageSpeed.
 * PSI API quota was exceeded; this is the same Lighthouse engine PageSpeed uses.
 */
import { spawn } from 'node:child_process';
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
const outFile = path.resolve(root, arg('--out', 'round-2-baseline/lh-r1.json'));
const lighthouseBin = path.join(root, 'node_modules', 'lighthouse', 'cli', 'index.js');
const chrome =
  [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].find((candidate) => candidate && fs.existsSync(candidate)) ?? '';

if (!chrome) {
  console.error('Chrome not found');
  process.exit(1);
}

const baseline = JSON.parse(fs.readFileSync(path.join(root, 'round-2-baseline/baseline.json'), 'utf8'));
const paths = baseline.pages.map((page) => new URL(page.url).pathname);
const desktopPaths = new Set(['/', '/about/', '/privacy/', '/morse-code-audio-translator/']);
const outDir = path.join(root, '.lighthouse', 'r1');
fs.mkdirSync(outDir, { recursive: true });

function runLh(url, form, outputPath) {
  return new Promise((resolve, reject) => {
    const lhArgs = [
      lighthouseBin,
      url,
      '--quiet',
      '--output=json',
      `--output-path=${outputPath}`,
      '--only-categories=performance',
      `--chrome-path=${chrome}`,
      '--chrome-flags=--headless=new --no-sandbox --disable-gpu',
    ];
    if (form === 'desktop') lhArgs.push('--preset=desktop');
    else lhArgs.push('--form-factor=mobile', '--throttling-method=simulate');
    const child = spawn(process.execPath, lhArgs, { cwd: root, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`lighthouse exited ${code} for ${url} ${form}`));
    });
  });
}

function readMetrics(file) {
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    score: Math.round((report.categories?.performance?.score ?? 0) * 100),
    lcp: report.audits?.['largest-contentful-paint']?.numericValue ?? null,
    cls: report.audits?.['cumulative-layout-shift']?.numericValue ?? null,
    throttling: report.configSettings?.throttlingMethod,
    formFactor: report.configSettings?.formFactor,
  };
}

const results = [];
fs.mkdirSync(path.dirname(outFile), { recursive: true });

async function measure(host, pathname, form) {
  const url = `${host}${pathname}`;
  const slug = `${host.includes('round-2') ? 'preview' : 'prod'}-${form}${pathname.replaceAll('/', '_') || '_home'}`;
  const outputPath = path.join(outDir, `${slug}.json`);
  await runLh(url, form, outputPath);
  return readMetrics(outputPath);
}

for (const pathname of paths) {
  const forms = desktopPaths.has(pathname) ? ['mobile', 'desktop'] : ['mobile'];
  const row = { path: pathname };
  for (const form of forms) {
    console.log(`LH ${form} ${pathname} prod`);
    const prod = await measure(prodBase, pathname, form);
    console.log(`LH ${form} ${pathname} preview`);
    const preview = await measure(previewBase, pathname, form);
    const drop = prod.score - preview.score;
    const lcpWorse = preview.lcp > prod.lcp;
    const clsWorse = preview.cls > prod.cls;
    const fail = drop > 2 || lcpWorse || clsWorse;
    row[form] = { prod, preview, drop, lcpWorse, clsWorse, fail };
    console.log(
      `  score ${prod.score}->${preview.score} drop=${drop} LCP ${Math.round(prod.lcp)}->${Math.round(preview.lcp)} CLS ${prod.cls}->${preview.cls} ${fail ? 'FAIL' : 'PASS'}`,
    );
  }
  results.push(row);
  fs.writeFileSync(outFile, `${JSON.stringify({ updatedAt: new Date().toISOString(), results }, null, 2)}\n`);
}

console.log(`wrote ${outFile}`);
