const needle = 'button:not(:disabled)';
const url = 'https://translatorcodemorse.com/';
const deadline = Date.now() + 8 * 60 * 1000;

while (Date.now() < deadline) {
  try {
    const response = await fetch(url, {
      headers: { 'user-agent': 'wait-prod-cursor/1.0', 'cache-control': 'no-cache' },
    });
    const html = await response.text();
    const has = html.includes(needle);
    const hash = html.match(/Translator\.astro_astro_type_script_index_0_lang\.([A-Za-z0-9]+)\.js/)?.[1] ?? '';
    console.log(`${new Date().toISOString()} ${response.status} rule=${has} hash=${hash}`);
    if (response.status === 200 && has) {
      console.log('PRODUCTION READY');
      process.exit(0);
    }
  } catch (error) {
    console.log(`${new Date().toISOString()} ${error.message}`);
  }
  await new Promise((resolve) => setTimeout(resolve, 15000));
}
console.error('PRODUCTION TIMEOUT');
process.exit(1);
