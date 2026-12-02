const needle = 'button:not(:disabled)';
const candidates = [
  'https://fix-button-pointer-cursor.translatorcodemorse.pages.dev',
  'https://fix.button-pointer-cursor.translatorcodemorse.pages.dev',
];
const deadline = Date.now() + 8 * 60 * 1000;

while (Date.now() < deadline) {
  for (const base of candidates) {
    try {
      const response = await fetch(`${base}/morse-code-machine/`, {
        headers: { 'user-agent': 'wait-preview-cursor/1.0', 'cache-control': 'no-cache' },
      });
      const html = await response.text();
      const has = html.includes(needle);
      console.log(`${new Date().toISOString()} ${base} ${response.status} rule=${has}`);
      if (response.status === 200 && has) {
        console.log(`PREVIEW READY ${base}`);
        process.exit(0);
      }
    } catch (error) {
      console.log(`${new Date().toISOString()} ${base} ${error.message}`);
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 15000));
}
console.error('PREVIEW TIMEOUT');
process.exit(1);
