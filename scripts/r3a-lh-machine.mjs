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

const outDir = path.join(root, '.lighthouse', 'r3a-v45');
fs.mkdirSync(outDir, { recursive: true });

function runLh(url, outputPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        lighthouseBin,
        url,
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
      else reject(new Error(`lighthouse exited ${code} for ${url}`));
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
  return sorted[Math.floor(sorted.length / 2)];
}

const jobs = [
  ['prod', 'https://translatorcodemorse.com/morse-code-machine/'],
  ['local', 'http://127.0.0.1:4321/morse-code-machine/'],
];

const all = {};
for (const [label, url] of jobs) {
  const runs = [];
  for (let i = 1; i <= 3; i += 1) {
    const outputPath = path.join(outDir, `${label}-${i}.json`);
    console.log(`LH ${label} ${i} ${url}`);
    await runLh(url, outputPath);
    const metrics = readMetrics(outputPath);
    console.log(JSON.stringify(metrics));
    runs.push(metrics);
  }
  all[label] = {
    runs,
    medianScore: median(runs.map((run) => run.score)),
    medianCls: median(runs.map((run) => run.cls)),
  };
}

console.log('MEDIAN', JSON.stringify({
  prod: { score: all.prod.medianScore, cls: all.prod.medianCls },
  local: { score: all.local.medianScore, cls: all.local.medianCls },
}, null, 2));
