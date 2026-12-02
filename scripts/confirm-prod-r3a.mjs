import zlib from 'node:zlib';

const prod = 'https://translatorcodemorse.com';
const ua = { headers: { 'user-agent': 'confirm-prod-r3a/1.0', 'cache-control': 'no-cache' } };

const home = await fetch(`${prod}/`, ua);
const homeHtml = await home.text();
const translatorSrc = homeHtml.match(/src="([^"]*Translator\.astro_astro_type_script_index_0_lang\.[^"]+\.js)"/)?.[1];
const translatorHits = [...homeHtml.matchAll(/Translator\.astro_astro_type_script_index_0_lang\.[A-Za-z0-9]+\.js/g)];
if (!translatorSrc) throw new Error('translator script src missing');
const translatorUrl = new URL(translatorSrc, prod).href;
const translatorRes = await fetch(translatorUrl, ua);
const translatorBuf = Buffer.from(await translatorRes.arrayBuffer());
const translatorGzip = zlib.gzipSync(translatorBuf, { level: 9 }).length;
const hash = translatorSrc.match(/\.([A-Za-z0-9]+)\.js$/)?.[1];

const machinePage = await fetch(`${prod}/morse-code-machine/`, ua);
const machineHtml = await machinePage.text();
const machineSrc = machineHtml.match(/src="([^"]*MorseMachine\.astro_astro_type_script_index_0_lang\.[^"]+\.js)"/)?.[1];
const machineUrl = new URL(machineSrc, prod).href;
const machineRes = await fetch(machineUrl, ua);
const machineJs = await machineRes.text();

const hasNext = machineHtml.includes('data-next-letter') && machineHtml.includes('Next letter');
const hasItu = machineHtml.includes('data-itu-timing') && machineHtml.includes('Standard (ITU) timing');
const ituChecked = /data-itu-timing"[^>]*checked/.test(machineHtml) || /checked[^>]*data-itu-timing/.test(machineHtml);
const hasHint = machineHtml.includes(
  'Tap for a dot, hold for a dash. Press Next letter (or Enter) when a letter is done.',
);
const hasLearnerHint = machineHtml.includes(
  'Learner timing is on. Switch to Standard timing in Settings for full-speed keying.',
);
const timingAbsent = !machineHtml.includes('data-timing-readout') && !machineJs.includes('data-timing-readout');
const has400 = /\b400\b/.test(machineJs);
const has2500 = /\b2500\b/.test(machineJs);
const hasInfinity = machineJs.includes('Infinity') || machineJs.includes('1/0');

console.log(
  JSON.stringify(
    {
      homepage: {
        status: home.status,
        hash,
        raw: translatorBuf.length,
        gzip9: translatorGzip,
        scriptSrcHits: translatorHits.length,
        lock:
          hash === 'BFwF2DBv' &&
          translatorBuf.length === 19690 &&
          translatorGzip === 6083 &&
          translatorHits.length === 1,
      },
      machine: {
        status: machinePage.status,
        js: machineSrc,
        nextLetter: hasNext,
        ituCheckbox: hasItu,
        ituDefaultChecked: ituChecked,
        learnerHint: hasHint,
        settingsHint: hasLearnerHint,
        timingReadoutAbsent: timingAbsent,
        has400,
        has2500,
        hasInfinity,
      },
    },
    null,
    2,
  ),
);
if (hash !== 'BFwF2DBv' || translatorBuf.length !== 19690 || translatorGzip !== 6083 || translatorHits.length !== 1) {
  process.exitCode = 1;
}
if (!hasNext || !hasItu || ituChecked || !hasHint || !timingAbsent || !has400 || !has2500) {
  process.exitCode = 1;
}
