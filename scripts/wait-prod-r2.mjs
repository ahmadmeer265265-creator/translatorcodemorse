function decode(value) {
  return value.replaceAll('&amp;', '&').replaceAll('&quot;', '"');
}

const prod = 'https://translatorcodemorse.com';
const needle = 'Morse Code Translator: Text to Morse & Morse to Text';
const deadline = Date.now() + 8 * 60 * 1000;

while (Date.now() < deadline) {
  try {
    const response = await fetch(`${prod}/`, {
      headers: { 'user-agent': 'wait-prod-r2/1.0', 'cache-control': 'no-cache' },
    });
    const html = await response.text();
    const title = decode(html.match(/<title>([^<]+)<\/title>/)?.[1] ?? '');
    const og = html.includes('/og/home-mir-labs.jpg');
    const hash = html.match(/Translator\.astro_astro_type_script_index_0_lang\.([A-Za-z0-9]+)\.js/)?.[1] ?? '';
    console.log(`${new Date().toISOString()} ${response.status} title=${title} og=${og} hash=${hash}`);
    if (response.status === 200 && title === needle && og && hash === 'BFwF2DBv') {
      console.log('PRODUCTION READY');
      process.exit(0);
    }
  } catch (error) {
    console.log(`${new Date().toISOString()} fetch error ${error.message}`);
  }
  await new Promise((resolve) => setTimeout(resolve, 15000));
}

console.error('PRODUCTION TIMEOUT');
process.exit(1);
