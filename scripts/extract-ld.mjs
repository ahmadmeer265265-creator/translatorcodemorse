import fs from 'node:fs';

function blocks(file) {
  const html = fs.readFileSync(file, 'utf8');
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) =>
    JSON.parse(match[1]),
  );
}

for (const file of process.argv.slice(2)) {
  console.log(`=== ${file} ===`);
  console.log(JSON.stringify(blocks(file), null, 2));
}
