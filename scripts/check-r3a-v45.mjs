import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const astro = path.join(root, 'dist', '_astro');
const files = fs.readdirSync(astro);
const translator = files.find((name) => name.includes('Translator.astro') && name.endsWith('.js') && !name.includes('Image') && !name.includes('American'));
const machine = files.find((name) => name.includes('MorseMachine.astro') && name.endsWith('.js'));
if (!translator || !machine) {
  console.error({ translator, machine, files: files.filter((name) => name.endsWith('.js')) });
  process.exit(1);
}

function report(name) {
  const buf = fs.readFileSync(path.join(astro, name));
  const gzip9 = zlib.gzipSync(buf, { level: 9 }).length;
  return { name, raw: buf.length, gzip9 };
}

const tokens = ['data-timing-readout', 'data-timing-copy', 'Copy timings', 'Timing (preview)'];
const hits = [];
function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (/\.(html|js|css|mjs|json|txt|xml)$/i.test(name)) {
      const text = fs.readFileSync(full, 'utf8');
      for (const token of tokens) {
        if (text.includes(token)) hits.push(`${path.relative(root, full)} :: ${token}`);
      }
    }
  }
}
walk(path.join(root, 'dist'));

const t = report(translator);
const m = report(machine);
const prodMachine = { raw: 17672, gzip9: 6038 };
const v44Machine = { raw: 19848, gzip9: 6810 };
console.log(JSON.stringify({ translator: t, machine: m, vsProd: m.gzip9 - prodMachine.gzip9, vsV44: m.gzip9 - v44Machine.gzip9, phase2BudgetLeft: 2048 - (m.gzip9 - prodMachine.gzip9), timingHits: hits }, null, 2));
