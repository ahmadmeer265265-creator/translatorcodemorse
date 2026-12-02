function decode(value) {
  return value.replaceAll('&amp;', '&').replaceAll('&quot;', '"');
}

const prod = 'https://translatorcodemorse.com';
const needle = 'Tap for a dot, hold for a dash. Press Next letter (or Enter) when a letter is done.';
const deadline = Date.now() + 8 * 60 * 1000;

while (Date.now() < deadline) {
  try {
    const home = await fetch(`${prod}/`, {
      headers: { 'user-agent': 'wait-prod-r3a/1.0', 'cache-control': 'no-cache' },
    });
    const homeHtml = await home.text();
    const hash = homeHtml.match(/Translator\.astro_astro_type_script_index_0_lang\.([A-Za-z0-9]+)\.js/)?.[1] ?? '';
    const machine = await fetch(`${prod}/morse-code-machine/`, {
      headers: { 'user-agent': 'wait-prod-r3a/1.0', 'cache-control': 'no-cache' },
    });
    const html = await machine.text();
    const hint = html.includes(needle);
    const next = html.includes('data-next-letter');
    const itu = html.includes('Standard (ITU) timing');
    const timing = html.includes('data-timing-readout');
    const js = html.match(/MorseMachine\.astro_astro_type_script_index_0_lang\.([A-Za-z0-9_-]+)\.js/)?.[1] ?? '';
    console.log(
      `${new Date().toISOString()} home=${home.status} hash=${hash} machine=${machine.status} hint=${hint} next=${next} itu=${itu} timing=${timing} js=${js}`,
    );
    if (home.status === 200 && hash === 'BFwF2DBv' && machine.status === 200 && hint && next && itu && !timing) {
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
