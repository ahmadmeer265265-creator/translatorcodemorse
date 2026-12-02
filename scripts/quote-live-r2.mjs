function decode(value) {
  return value.replaceAll('&amp;', '&').replaceAll('&quot;', '"');
}

const prod = 'https://translatorcodemorse.com';
const response = await fetch(`${prod}/`, {
  headers: { 'user-agent': 'quote-live-r2/1.0', 'cache-control': 'no-cache' },
});
const html = await response.text();
const title = decode(html.match(/<title>([^<]+)<\/title>/)?.[1] ?? '');
const desc = decode(html.match(/name="description" content="([^"]+)"/)?.[1] ?? '');
const og = html.match(/property="og:image" content="([^"]+)"/)?.[1] ?? '';
const alt = decode(html.match(/property="og:image:alt" content="([^"]+)"/)?.[1] ?? '');
const tw = html.match(/name="twitter:image" content="([^"]+)"/)?.[1] ?? '';
const h1 = html.match(/<h1[^>]*>([^<]+)<\/h1>/)?.[1] ?? '';
const sub = html.match(/This free Morse code converter[^<]+/)?.[0]?.trim() ?? '';
const scriptSrc = html.match(/src="(\/_astro\/Translator\.astro_astro_type_script_index_0_lang\.[A-Za-z0-9]+\.js)"/)?.[1] ?? '';
const hash = scriptSrc.match(/\.([A-Za-z0-9]+)\.js$/)?.[1] ?? '';
const scriptHits = [...html.matchAll(/Translator\.astro_astro_type_script_index_0_lang\.[A-Za-z0-9]+\.js/g)];

const jpeg = await fetch(`${prod}/og/home-mir-labs.jpg`, { headers: { 'user-agent': 'quote-live-r2/1.0' } });
const jpegBuf = Buffer.from(await jpeg.arrayBuffer());
const js = await fetch(`${prod}${scriptSrc}`, { headers: { 'user-agent': 'quote-live-r2/1.0' } });
const jsBuf = Buffer.from(await js.arrayBuffer());

console.log(JSON.stringify({
  status: response.status,
  title,
  description: desc,
  h1,
  sentence: sub,
  ogImage: og,
  ogImageAlt: alt,
  twitterImage: tw,
  translatorScriptSrc: scriptSrc,
  translatorHash: hash,
  translatorScriptHits: scriptHits.length,
  translatorJsStatus: js.status,
  translatorJsBytes: jsBuf.length,
  ogJpegStatus: jpeg.status,
  ogJpegType: jpeg.headers.get('content-type'),
  ogJpegBytes: jpegBuf.length,
}, null, 2));
