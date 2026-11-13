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
  navigator.serviceWorker
    .register('/pos-sw.js', { scope: '/pos' })
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      const urls = [location.pathname, ...performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/_next/static/'))];
      reg.active?.postMessage({ type: 'warm', urls });
    })
    .catch(() => undefined);
}
