import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lighthouseBin = path.join(root, 'node_modules', 'lighthouse', 'cli', 'index.js');
const chrome =
  [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].find((candidate) => candidate && fs.existsSync(candidate)) ?? '';
const outDir = path.join(root, '.lighthouse', 'r1-median');
fs.mkdirSync(outDir, { recursive: true });
const existing = JSON.parse(fs.readFileSync(path.join(root, 'round-2-baseline/lh-r1.json'), 'utf8'));
const prodBase = 'https://translatorcodemorse.com';
const previewBase = 'https://round-2.translatorcodemorse.pages.dev';

const targets = [
  { path: '/', form: 'mobile' },
  { path: '/', form: 'desktop' },
  { path: '/american-morse-code-translator/', form: 'mobile' },
  { path: '/morse-code-audio-translator/', form: 'mobile' },
  { path: '/morse-code-audio-translator/', form: 'desktop' },
  { path: '/widgets/', form: 'mobile' },
  { path: '/morse-code-machine/', form: 'mobile' },
];

function median(values) {
  const nums = [...values].filter((v) => typeof v === 'number').sort((a, b) => a - b);
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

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
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`lh ${code}`))));
  });
}

function readMetrics(file) {
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    score: Math.round((report.categories?.performance?.score ?? 0) * 100),
    lcp: report.audits?.['largest-contentful-paint']?.numericValue ?? null,
    cls: report.audits?.['cumulative-layout-shift']?.numericValue ?? null,
  };
}

const rows = [];
for (const target of targets) {
  const row = existing.results.find((item) => item.path === target.path);
  const firstProd = row[target.form].prod;
  const firstPreview = row[target.form].preview;
  const prodRuns = [firstProd];
  const previewRuns = [firstPreview];
  for (let i = 2; i <= 3; i += 1) {
    const prodPath = path.join(outDir, `prod-${target.form}${target.path.replaceAll('/', '_')}-r${i}.json`);
    const previewPath = path.join(outDir, `preview-${target.form}${target.path.replaceAll('/', '_')}-r${i}.json`);
    console.log(`${target.form} ${target.path} prod run ${i}`);
    await runLh(`${prodBase}${target.path}`, target.form, prodPath);
    prodRuns.push(readMetrics(prodPath));
    console.log(`${target.form} ${target.path} preview run ${i}`);
    await runLh(`${previewBase}${target.path}`, target.form, previewPath);
    previewRuns.push(readMetrics(previewPath));
  }
  const prod = {
    score: median(prodRuns.map((r) => r.score)),
    lcp: median(prodRuns.map((r) => r.lcp)),
    cls: median(prodRuns.map((r) => r.cls)),
    runs: prodRuns,
  };
  const preview = {
    score: median(previewRuns.map((r) => r.score)),
    lcp: median(previewRuns.map((r) => r.lcp)),
    cls: median(previewRuns.map((r) => r.cls)),
    runs: previewRuns,
  };
  const drop = prod.score - preview.score;
  const lcpWorse = preview.lcp > prod.lcp;
  const clsWorse = preview.cls > prod.cls;
  const fail = drop > 2 || lcpWorse || clsWorse;
  rows.push({ path: target.path, form: target.form, prod, preview, drop, lcpWorse, clsWorse, fail });
  console.log(
    `MEDIAN ${target.form} ${target.path} score ${prod.score}->${preview.score} drop=${drop} LCP ${Math.round(prod.lcp)}->${Math.round(preview.lcp)} CLS ${prod.cls}->${preview.cls} ${fail ? 'FAIL' : 'PASS'}`,
  );
}

const outFile = path.join(root, 'round-2-baseline/lh-r1-median.json');
fs.writeFileSync(outFile, `${JSON.stringify({ updatedAt: new Date().toISOString(), rows }, null, 2)}\n`);
console.log(`wrote ${outFile}`);
