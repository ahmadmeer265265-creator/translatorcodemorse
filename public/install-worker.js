// No page or tool data is stored. Online requests keep their normal browser path.
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (self.navigator.onLine || request.mode !== 'navigate' || request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname !== '/') return;

  event.respondWith(new Response(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Morse Code Translator</title>
<style>body{background:#faf7f0;color:#31251d;margin:12vh auto;padding:1.5rem;max-width:28rem;font:1rem/1.5 system-ui}h1{font: bold 2rem Georgia}a{color:#a6370d;display:inline-block;padding:.75rem 0}</style>
<main><strong>Morse Code Translator</strong><h1>You're offline</h1>
<p>Reconnect to the internet to open the translator.</p><a href="/">Try again</a></main></html>`, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex'
    }
  }));
});
