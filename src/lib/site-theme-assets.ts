/**
 * One watcher for site theme (documentElement data-theme), not OS preference.
 * Drives favicon hrefs, the header logo slot, and every [data-article-feature]
 * slot (homepage hero plus any content-page illustrations).
 */
export type SiteTheme = 'light' | 'dark';

export function siteTheme(): SiteTheme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function syncFavicons(theme: SiteTheme) {
  const suffix = theme === 'dark' ? '-dark' : '';
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"][data-theme-icon]')) {
    const size = link.getAttribute('data-theme-icon');
    if (size !== '16' && size !== '32') continue;
    const href = `/favicon-${size}x${size}${suffix}.png`;
    if (link.getAttribute('href') === href) continue;
    // Replace the node so browsers that cache rel=icon pick up the swap.
    const next = link.cloneNode(true) as HTMLLinkElement;
    next.setAttribute('href', href);
    link.replaceWith(next);
  }
}

function fillThemeSlot(root: Element | null, theme: SiteTheme) {
  if (!root) return;
  const slot = root.querySelector('[data-theme-slot]');
  if (!slot) return;
  const live = slot.querySelector('[data-theme-src]');
  if (live?.getAttribute('data-theme-src') === theme) return;
  const tpl = root.querySelector(`template[data-theme-src="${theme}"]`);
  if (!(tpl instanceof HTMLTemplateElement)) return;
  slot.replaceChildren(tpl.content.cloneNode(true));
}

export function initSiteThemeAssets() {
  const logo = document.querySelector('[data-theme-logo]');
  const features = [...document.querySelectorAll('[data-article-feature]')];
  const ready = new Set<Element>();

  const apply = () => {
    const theme = siteTheme();
    syncFavicons(theme);
    fillThemeSlot(logo, theme);
    for (const feature of features) {
      if (ready.has(feature)) fillThemeSlot(feature, theme);
    }
  };

  // IntersectionObserver supplies the near-viewport check after layout. Avoid
  // measuring every article when the header initializes or the page scrolls.
  if (features.length) {
    const io = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        ready.add(target);
        io.unobserve(target);
        fillThemeSlot(target, siteTheme());
      }
    }, { rootMargin: '80px' });
    for (const feature of features) io.observe(feature);
  }

  apply();
  new MutationObserver(apply).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
}
