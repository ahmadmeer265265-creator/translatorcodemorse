import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const files = walk('dist').filter((file) => file.endsWith('.html') && !file.includes('404'));
const orgs = [];
const persons = [];
const titles = [];
for (const file of files) {
  const html = fs.readFileSync(file, 'utf8');
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1].trim() ?? '';
  titles.push({ file, title });
  for (const match of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    const data = JSON.parse(match[1]);
    const nodes = Array.isArray(data) ? data : [data];
    for (const node of nodes) {
      if (node['@type'] === 'Organization') orgs.push({ file, name: node.name, id: node['@id'] });
      if (node['@type'] === 'Person') {
        persons.push({ file, name: node.name, jobTitle: node.jobTitle, worksFor: node.worksFor, sameAs: node.sameAs });
      }
    }
  }
}
console.log('ORG count', orgs.length);
console.log('ORG names', [...new Set(orgs.map((row) => row.name))]);
console.log('PERSON', JSON.stringify(persons, null, 2));
console.log(
  'titles with | Morse Code Translator',
  titles.filter((row) => row.title.includes('| Morse Code Translator')).length,
);
console.log(
  'titles without suffix',
  titles.filter((row) => !row.title.includes('| Morse Code Translator')).map((row) => `${row.title} :: ${row.file}`),
);
const about = fs.readFileSync('dist/about/index.html', 'utf8');
console.log('about author', about.match(/<meta name="author" content="([^"]+)"/)?.[1]);
console.log('about made by', /Made by Mir Labs/.test(about));
console.log('about person', /"@type":"Person"/.test(about));
console.log(
  'home org',
  orgs.find((row) => /dist[\\/]index\.html$/.test(row.file)),
);
const astroDir = path.join('dist', '_astro');
const translator = fs
  .readdirSync(astroDir)
  .find((name) => name.startsWith('Translator.astro_astro_type_script_index_0_lang.') && name.endsWith('.js'));
const buf = fs.readFileSync(path.join(astroDir, translator));
const home = fs.readFileSync(path.join('dist', 'index.html'), 'utf8');
const refs = [...home.matchAll(/Translator\.astro_astro_type_script_index_0_lang\.[^"' ]+\.js/g)];
console.log('translator file', translator);
console.log('translator hash', translator.split('.').at(-2));
console.log('translator raw', buf.length);
console.log('translator gzip-9', gzipSync(buf, { level: 9 }).length);
console.log('translator homepage refs', refs.length);
