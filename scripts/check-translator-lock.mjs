import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const astro = 'dist/_astro';
const files = fs.readdirSync(astro).filter((name) => name.startsWith('Translator.astro_astro_type_script_index_0_lang.') && name.endsWith('.js') && !name.includes('Image') && !name.includes('American'));
const file = files[0];
const buf = fs.readFileSync(path.join(astro, file));
const gzip9 = zlib.gzipSync(buf, { level: 9 }).length;
const hash = file.match(/\.([A-Za-z0-9]+)\.js$/)?.[1];
const home = fs.readFileSync('dist/index.html', 'utf8');
const hits = [...home.matchAll(/Translator\.astro_astro_type_script_index_0_lang\.[A-Za-z0-9]+\.js/g)].length;
const cssHasRule = home.includes('cursor:pointer') || home.includes('cursor: pointer');
console.log(JSON.stringify({ file, hash, raw: buf.length, gzip9, hits, cssHasRule, lock: hash === 'BFwF2DBv' && buf.length === 19690 && gzip9 === 6083 && hits === 1 }, null, 2));
if (hash !== 'BFwF2DBv' || buf.length !== 19690 || gzip9 !== 6083 || hits !== 1) process.exit(1);
