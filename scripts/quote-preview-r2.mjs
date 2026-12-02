const preview = 'https://round-2.translatorcodemorse.pages.dev';
const prod = 'https://translatorcodemorse.com';

function decode(value) {
  return value.replaceAll('&amp;', '&').replaceAll('&quot;', '"');
}

async function page(base) {
  const response = await fetch(`${base}/`, { headers: { 'user-agent': 'quote-preview-r2/1.0' } });
  const html = await response.text();
  const title = decode(html.match(/<title>([^<]+)<\/title>/)?.[1] ?? '');
  const desc = decode(html.match(/name="description" content="([^"]+)"/)?.[1] ?? '');
  const h1 = html.match(/<h1[^>]*>([^<]+)<\/h1>/)?.[1] ?? '';
  const sub = html.match(/This free Morse code converter[^<]+/)?.[0]
    ?? html.match(/<h1[\s\S]{0,400}?<p[^>]*>([^<]+)<\/p>/)?.[1]
    ?? '';
  const og = html.match(/property="og:image" content="([^"]+)"/)?.[1] ?? '';
  const alt = decode(html.match(/property="og:image:alt" content="([^"]+)"/)?.[1] ?? '');
  const tw = html.match(/name="twitter:image" content="([^"]+)"/)?.[1] ?? '';
  const robots = html.match(/name="robots" content="([^"]+)"/)?.[1] ?? '';
  const canonical = html.match(/rel="canonical" href="([^"]+)"/)?.[1] ?? '';
  return {
    status: response.status,
    title,
    titleLen: [...title].length,
    desc,
    descLen: [...desc].length,
    h1,
    sub,
    og,
    alt,
    tw,
    robots,
    canonical,
    xRobots: response.headers.get('x-robots-tag') ?? '',
    permissions: response.headers.get('permissions-policy') ?? '',
  };
}

async function redirects(base) {
  const urls = [
    '/morse-code-alphabet-and-numbers/',
    '/morse-code-alphabet-and-numbers',
    '/404',
    '/404/',
    '/mo',
    '/sitemap.xml',
    '/.well-known/security.txt',
    '/favicon.svg',
    '/site.webmanifest',
  ];
  const rows = [];
  for (const url of urls) {
    const response = await fetch(`${base}${url}`, {
      redirect: 'manual',
      headers: { 'user-agent': 'quote-preview-r2/1.0' },
    });
    rows.push({
      url,
      status: response.status,
      location: response.headers.get('location') ?? '',
    });
  }
  return rows;
}

const [previewHome, prodHome, previewRedirects, prodRedirects] = await Promise.all([
  page(preview),
  page(prod),
  redirects(preview),
  redirects(prod),
]);

console.log(JSON.stringify({ previewHome, prodHome, previewRedirects, prodRedirects }, null, 2));
