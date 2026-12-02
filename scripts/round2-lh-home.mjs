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
const outFile = path.resolve(root, arg('--out', 'round-2-baseline/lh-r2-home.json'));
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

const outDir = path.join(root, '.lighthouse', 'r2-home');
fs.mkdirSync(outDir, { recursive: true });

function median(values) {
  const nums = [...values].sort((a, b) => a - b);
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
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`lh ${code} ${url} ${form}`))));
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

const hosts = [
  { name: 'prod', base: prodBase },
  { name: 'preview', base: previewBase },
];
const forms = ['mobile', 'desktop'];
const payload = { capturedAt: new Date().toISOString(), prodBase, previewBase, runs: {}, medians: {} };

for (const host of hosts) {
  for (const form of forms) {
    const runs = [];
    for (let i = 1; i <= 3; i += 1) {
      const outputPath = path.join(outDir, `${host.name}-${form}-r${i}.json`);
      console.log(`${host.name} ${form} run ${i}`);
      await runLh(`${host.base}/`, form, outputPath);
      const metrics = readMetrics(outputPath);
      runs.push(metrics);
      console.log(`  score=${metrics.score} lcp=${Math.round(metrics.lcp)} cls=${metrics.cls}`);
    }
    payload.runs[`${host.name}-${form}`] = runs;
    payload.medians[`${host.name}-${form}`] = {
      score: median(runs.map((run) => run.score)),
      lcp: median(runs.map((run) => run.lcp)),
      cls: median(runs.map((run) => run.cls)),
    };
  }
}

fs.writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`);
console.log(JSON.stringify(payload.medians, null, 2));
console.log(`wrote ${outFile}`);
