const preview = (process.argv[2] || 'https://round-2.translatorcodemorse.pages.dev').replace(/\/$/, '');
const url = `${preview}/morse-code-machine/`;
const needle = 'Tap for a dot, hold for a dash. Press Next letter (or Enter) when a letter is done.';
const deadline = Date.now() + 8 * 60 * 1000;

while (Date.now() < deadline) {
  try {
    const response = await fetch(url, { headers: { 'user-agent': 'wait-preview-r3a/1.0', 'cache-control': 'no-cache' } });
    const html = await response.text();
    const hasHint = html.includes(needle);
    const hasPad = html.includes('data-pad-kind');
    const hasTiming = html.includes('data-timing-readout');
    const machineJs = html.match(/MorseMachine\.astro_astro_type_script_index_0_lang\.([A-Za-z0-9_-]+)\.js/)?.[1] ?? '';
    console.log(`${new Date().toISOString()} ${response.status} hint=${hasHint} pad=${hasPad} timing=${hasTiming} js=${machineJs}`);
    if (response.status === 200 && hasHint && hasPad) {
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
