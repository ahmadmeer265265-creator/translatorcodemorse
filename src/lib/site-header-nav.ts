/** The native disclosure handles pointer, touch, Enter and Space. */
export function initSiteHeaderNav() {
  const more = document.querySelector<HTMLDetailsElement>('[data-site-header] [data-nav-tools]');
  if (!more) return;
  const summary = more.querySelector('summary');

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !more.open) return;
    more.open = false;
    summary?.focus();
  });
  document.addEventListener('click', (event) => {
    if (event.target instanceof Node && !more.contains(event.target)) more.open = false;
  });
  more.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && !more.contains(event.relatedTarget)) more.open = false;
  });
}
