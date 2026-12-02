import fs from 'node:fs';

const payload = JSON.parse(fs.readFileSync('round-2-baseline/preview-r2.json', 'utf8'));
console.log('robots.txt same:', payload.robotsSame);
console.log('sitemap URL list same:', payload.sitemapUrlsSame);
console.log('FAIL', payload.rows.filter((row) => row.verdict === 'FAIL').length, '/', payload.rows.length);
console.log('URL\tstatus\tcanonical\trobots\ttitle\tmeta\tH1\tH2\twords\torg\tperson\tlinks\tog\tverdict');
for (const row of payload.rows) {
  console.log(
    [
      row.url,
      row.status,
      row.canonical,
      row.robots,
      row.title,
      row.meta,
      row.h1,
      row.h2,
      row.words,
      row.org,
      row.person,
      row.links,
      row.og === 'same' ? 'same' : 'CHANGED',
      row.verdict,
    ].join('\t'),
  );
}
