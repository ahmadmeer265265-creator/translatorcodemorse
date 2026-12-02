const preview = (process.argv[2] || 'https://round-2.translatorcodemorse.pages.dev').replace(/\/$/, '');
const needle = 'Morse Code Translator: Text to Morse & Morse to Text';
const deadline = Date.now() + 8 * 60 * 1000;

while (Date.now() < deadline) {
  try {
    const response = await fetch(`${preview}/`, { headers: { 'user-agent': 'wait-preview-r2/1.0' } });
    const html = await response.text();
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1]?.replaceAll('&amp;', '&') ?? '';
    const og = html.includes('/og/home-mir-labs.jpg');
    console.log(`${new Date().toISOString()} ${response.status} title=${title} og=${og}`);
    if (response.status === 200 && title === needle && og) {
      console.log('PREVIEW READY');
      process.exit(0);
    }
  } catch (error) {
    console.log(`${new Date().toISOString()} fetch error ${error.message}`);
  }
  await new Promise((resolve) => setTimeout(resolve, 15000));
}

console.error('PREVIEW TIMEOUT');
process.exit(1);
