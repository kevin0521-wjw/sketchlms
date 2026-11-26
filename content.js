// sketchLMS content script: hover-preloading + recording how each page loaded.
// Runs at document_start on the Canvas sites listed in manifest.json.
(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // 1. Record how this page arrived: prerender / bfcache / network
  // ---------------------------------------------------------------------------
  const LOG_KEY = 'navLog';
  const MAX_LOG = 300;

  // Hand the cache lifetime to page.js (Canvas's JS world can't read chrome.storage).
  function shareTtl(ttlMin) {
    if (document.documentElement) document.documentElement.dataset.sketchlmsTtl = String(ttlMin);
  }
  try {
    chrome.storage.local.get({ ttlMin: 10 }, (r) => shareTtl(r.ttlMin));
    chrome.storage.onChanged.addListener((c, area) => {
      if (area === 'local' && c.ttlMin) shareTtl(c.ttlMin.newValue);
    });
  } catch (_) {}

  function apiStats() {
    const [hits, total] = (document.documentElement.dataset.sketchlmsApi || '0/0').split('/').map(Number);
    return { api: total, apiCached: hits };
  }

  function record(entry) {
    // Expose to the page DOM too, so it can be checked from DevTools / test tools.
    document.documentElement.dataset.sketchlmsNav = entry.mode;
    try {
      chrome.storage.local.get(LOG_KEY, (r) => {
        const log = (r && r[LOG_KEY]) || [];
        log.push(entry);
        if (log.length > MAX_LOG) log.splice(0, log.length - MAX_LOG);
        chrome.storage.local.set({ [LOG_KEY]: log });
      });
    } catch (_) {
      // Extension was reloaded while this page stayed open; nothing to do.
    }
  }

  function collectReasons(nrr, out = new Set()) {
    if (!nrr) return out;
    for (const r of nrr.reasons || []) out.add(r.reason);
    for (const c of nrr.children || []) collectReasons(c, out);
    return out;
  }

  function recordInitialLoad() {
    const nav = performance.getEntriesByType('navigation')[0];
    if (!nav) return;
    const entry = { t: Date.now(), path: location.pathname, navType: nav.type, ...apiStats() };
    if ((nav.activationStart || 0) > 0) {
      entry.mode = 'prerender';
      entry.ms = 0;
    } else {
      entry.mode = 'network';
      entry.ms = Math.round(nav.loadEventEnd || performance.now());
      if (nav.type === 'back_forward' && nav.notRestoredReasons) {
        entry.bfcacheBlockedBy = [...collectReasons(nav.notRestoredReasons)];
      }
    }
    record(entry);
  }

  if (document.prerendering) {
    document.addEventListener('prerenderingchange', recordInitialLoad, { once: true });
  } else {
    // Wait a moment after load so the page's API calls are counted too.
    addEventListener('load', () => setTimeout(recordInitialLoad, 1500), { once: true });
  }

  addEventListener('pageshow', (e) => {
    if (e.persisted) record({ t: Date.now(), path: location.pathname, mode: 'bfcache', ms: 0 });
  });

  // ---------------------------------------------------------------------------
  // 2. Prerender a link when you hover it (or press on it)
  // ---------------------------------------------------------------------------
  const HOVER_DELAY_MS = 80;
  const MAX_ACTIVE = 2; // prerenders kept alive at once

  // Pages whose mere loading has real side effects in Canvas. Never preload these.
  // (Marking things viewed/read is fine per user preference, so modules,
  //  discussions and the inbox ARE preloaded.)
  const BLOCKED_PATHS = [
    /^\/(login|logout)\b/,
    /\/quizzes\/\d+/,            // quiz pages can start/resume attempts
    /\/external_tools\//,        // LTI launches
    /\/lti\//i,
    /\/files\/\d+/,              // file previews / downloads
    /\/download\b/,
    /\/(enroll|register|masquerade|confirm|self_unenrollment)\b/,
    /^\/api\//,
    /\.(pdf|zip|docx?|pptx?|xlsx?|csv|mp4|mov)$/i,
  ];

  function preloadableUrl(a) {
    if (!a || a.hasAttribute('download') || a.dataset.method) return null;
    if (a.target && a.target !== '_self') return null;
    if (a.closest('[data-no-preload]')) return null;
    const raw = a.getAttribute('href') || '';
    if (!raw || raw.startsWith('#') || raw.startsWith('javascript:')) return null;

    let url;
    try { url = new URL(a.href, location.href); } catch (_) { return null; }
    if (url.origin !== location.origin) return null;
    url.hash = '';
    if (url.pathname === location.pathname && url.search === location.search) return null;
    if (/download|verifier=/i.test(url.search)) return null;
    if (BLOCKED_PATHS.some((re) => re.test(url.pathname))) return null;
    return url.href;
  }

  const active = []; // [{ url, el }]

  function speculate(url) {
    if (!url || active.some((x) => x.url === url)) return;
    if (navigator.connection && navigator.connection.saveData) return;
    const s = document.createElement('script');
    s.type = 'speculationrules';
    s.textContent = JSON.stringify({
      prerender: [{ source: 'list', urls: [url] }],
      prefetch: [{ source: 'list', urls: [url] }],
    });
    (document.head || document.documentElement).append(s);
    active.push({ url, el: s });
    while (active.length > MAX_ACTIVE) active.shift().el.remove(); // cancels old prerenders
  }

  const linkFrom = (t) => (t && t.closest ? t.closest('a[href]') : null);
  let timer = null;
  let hovered = null;

  document.addEventListener('pointerover', (e) => {
    const a = linkFrom(e.target);
    if (!a || a === hovered) return;
    clearTimeout(timer);
    hovered = a;
    const url = preloadableUrl(a);
    if (url) timer = setTimeout(() => speculate(url), HOVER_DELAY_MS);
  }, { capture: true, passive: true });

  document.addEventListener('pointerout', (e) => {
    const a = linkFrom(e.target);
    if (a && a === hovered && !a.contains(e.relatedTarget)) {
      clearTimeout(timer);
      hovered = null;
    }
  }, { capture: true, passive: true });

  document.addEventListener('pointerdown', (e) => {
    speculate(preloadableUrl(linkFrom(e.target)));
  }, { capture: true, passive: true });
})();
