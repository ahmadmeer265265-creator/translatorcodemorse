// Requested diagnostic on preview links only. Everything stays on this page.
(() => {
  const panel = document.createElement('aside');
  panel.id = 'install-status';
  panel.style.cssText = 'position:fixed;inset:8px 8px auto;z-index:1000;max-width:390px;margin:auto;padding:14px 16px;background:#fffaf1;color:#31251d;border:1px solid #d6b89e;border-radius:14px;box-shadow:0 5px 25px #3d271629;font:14px/1.55 system-ui';
  panel.innerHTML = '<button type="button" style="float:right;color:#a4370a;padding:8px">Close</button><strong>Install check</strong><div role="status" style="white-space:pre-line"></div>';
  const status = panel.querySelector('div');
  const worker = navigator.serviceWorker;
  const version = navigator.userAgent.match(/Chrome\/(\d+)/)?.[1];
  const browser = navigator.userAgent.includes('; wv') ? 'WebView' : version ? 'Chromium ' + version : 'Other browser';
  let result = 'No signal yet';
  const render = () => {
    const mobile = matchMedia('(max-width: 767px) and (pointer: coarse)').matches;
    const mode = matchMedia('(display-mode: browser)').matches ? 'browser' : 'app / fullscreen';
    const active = !worker ? 'unsupported' : worker.controller ? 'active' : 'not controlling';
    let snoozed = false;
    try { snoozed = Number(localStorage.getItem('morse.nativeInstallLater')) > Date.now(); } catch {}
    status.textContent = [
      browser + ' · ' + mode + ' · ' + (mobile ? 'mobile' : 'wide / mouse'),
      'Service worker · ' + active,
      'Install API · ' + ('onbeforeinstallprompt' in window ? 'supported' : 'unavailable'),
      'Chrome offer · ' + result,
      'Site banner · ' + (snoozed ? 'dismissed' : document.querySelector('#app-install')?.offsetWidth ? 'visible' : 'hidden')
    ].join('\n');
  };
  const listeners = new AbortController();
  const options = {signal: listeners.signal};
  panel.querySelector('button').onclick = () => { listeners.abort(); panel.remove(); };
  window.addEventListener('beforeinstallprompt', event => {
    if (!event.isTrusted) return;
    result = 'Received';
    requestAnimationFrame(render);
    event.userChoice?.then(choice => { result = choice.outcome; requestAnimationFrame(render); }).catch(() => {});
  }, options);
  window.addEventListener('appinstalled', () => { result = 'Installed'; requestAnimationFrame(render); }, options);
  worker?.addEventListener('controllerchange', render, options);
  window.addEventListener('resize', render, options);
  window.addEventListener('load', () => { document.body.append(panel); render(); }, options);
})();
