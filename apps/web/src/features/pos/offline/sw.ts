'use client';

/**
 * Register the /pos service worker (ADR-028 §6) and hand it the files this page loaded, so a single
 * online visit is enough for the register to open again offline. Production builds only — in
 * development it is opt-in (`localStorage['vantor.pos.sw'] = '1'`, used by the offline E2E) so a
 * cached chunk never hides a code change.
 */
export function registerPosWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  let optIn = false;
  try {
    optIn = localStorage.getItem('vantor.pos.sw') === '1';
  } catch {
    /* storage blocked */
  }
  if (process.env.NODE_ENV !== 'production' && !optIn) return;
  // Not `serviceWorker.ready`: it matches the page's first URL, and a cashier usually reaches /pos by
  // a client-side navigation from /login (outside the worker's scope), so it would never resolve.
  navigator.serviceWorker
    .register('/pos-sw.js', { scope: '/pos' })
    .then(
      (reg) =>
        new Promise<ServiceWorker | null>((resolve) => {
          const w = reg.active ?? reg.waiting ?? reg.installing;
          if (!w || w.state === 'activated') return resolve(w);
          w.addEventListener('statechange', () => w.state === 'activated' && resolve(w));
        }),
    )
    .then((w) => {
      const urls = [location.pathname, ...performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/_next/static/'))];
      w?.postMessage({ type: 'warm', urls });
    })
    .catch(() => undefined);
}
