// Installs the service worker (the app opens without internet) and offers a new version as soon as one is ready.
import { $ } from './util.js';

export function initPwa() {
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  const sw = navigator.serviceWorker, hadController = !!sw.controller;
  let reloading = false;
  // The first install takes control without reloading; an update the user accepted reloads once.
  sw.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  sw.register('sw.js').then((reg) => {
    const offer = (w) => { if (w && sw.controller) showUpdate(() => w.postMessage({ type: 'skip-waiting' })); };
    if (reg.waiting) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
    });
    // A home-screen app can stay open for days: look for a new version whenever it comes back to the front.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}

function showUpdate(apply) {
  const el = $('#update');
  el.hidden = false;
  el.innerHTML = '<div class="banner sample"><span><b>تحديث جديد متاح.</b> بياناتك تبقى كما هي.</span><button class="btn" id="apply-update" style="padding:8px 14px">تحديث الآن</button></div>';
  $('#apply-update').addEventListener('click', () => { el.innerHTML = '<div class="banner sample"><span>جارِ التحديث…</span></div>'; apply(); });
}
