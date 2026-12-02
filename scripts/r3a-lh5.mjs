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

if (!chrome) {
  console.error('Chrome not found');
  process.exit(1);
}

const outDir = path.join(root, '.lighthouse', 'r3a-lh5');
fs.mkdirSync(outDir, { recursive: true });
const url = process.argv[2] || 'https://round-2.translatorcodemorse.pages.dev/morse-code-machine/';
const runs = Number(process.argv[3] || 5);
const label = process.argv[4] || 'preview';

function runLh(target, outputPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        lighthouseBin,
        target,
        '--quiet',
        '--output=json',
        `--output-path=${outputPath}`,
        '--only-categories=performance',
        `--chrome-path=${chrome}`,
        '--chrome-flags=--headless=new --no-sandbox --disable-gpu',
        '--form-factor=mobile',
        '--throttling-method=simulate',
      ],
      { cwd: root, stdio: 'inherit' },
    );
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`lighthouse exited ${code} for ${target}`));
    });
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

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const results = [];
for (let i = 1; i <= runs; i += 1) {
  const outputPath = path.join(outDir, `${label}-${i}.json`);
  console.log(`LH ${label} ${i}/${runs} ${url}`);
  await runLh(url, outputPath);
  const metrics = readMetrics(outputPath);
  console.log(JSON.stringify(metrics));
  results.push(metrics);
}

const summary = {
  url,
  label,
  runs: results,
  scores: results.map((row) => row.score),
  medianScore: median(results.map((row) => row.score)),
  medianCls: median(results.map((row) => row.cls)),
  medianLcp: median(results.map((row) => row.lcp)),
  baseline: 98,
  drop: 98 - median(results.map((row) => row.score)),
};
console.log('SUMMARY', JSON.stringify(summary, null, 2));
fs.writeFileSync(path.join(outDir, `${label}-summary.json`), `${JSON.stringify(summary, null, 2)}\n`);
if (summary.drop > 2) {
  console.error(`STOP: median ${summary.medianScore} is more than 2 points below baseline 98`);
  process.exit(2);
}
if (summary.medianCls > 0) {
  console.error(`STOP: median CLS ${summary.medianCls} > 0`);
  process.exit(2);
}
console.log(`PASS median ${summary.medianScore} (drop ${summary.drop}) CLS ${summary.medianCls}`);
