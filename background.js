// sketchLMS background service worker.
//  - Rewrites page headers so Chrome's back/forward cache can keep Canvas pages.
//  - Clears the API cache (kept by page.js in CacheStorage) whenever something
//    changes that page.js can't see itself: form submissions, other tabs, etc.

// Canvas sites sketchLMS runs on. Keep in sync with manifest.json + popup.js.
const DOMAINS = ['ucsb.instructure.com', 'canvas.utscollege.edu.au'];
const ORIGINS = DOMAINS.map((d) => `https://${d}`);
const FLUSH_LOG_KEY = 'flushLog';

// ---------------------------------------------------------------------------
// Header rules (back/forward cache)
// ---------------------------------------------------------------------------
// Note: Chrome's HTTP cache stores the ORIGINAL headers, so rewriting
// Cache-Control can't make responses cacheable. It does make the page eligible
// for the back/forward cache, which only looks at the headers the page sees.
async function applyRules() {
  const rules = [
    {
      id: 1,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        responseHeaders: [
          { header: 'cache-control', operation: 'set', value: 'private, no-cache' },
          { header: 'pragma', operation: 'remove' },
          { header: 'permissions-policy', operation: 'set', value: 'unload=()' },
        ],
      },
      condition: { requestDomains: DOMAINS, resourceTypes: ['main_frame'] },
    },
    // Leave quiz and login pages exactly as Canvas sends them.
    {
      id: 10,
      priority: 5,
      action: { type: 'allow' },
      condition: { requestDomains: DOMAINS, urlFilter: 'quiz', resourceTypes: ['main_frame'] },
    },
    ...ORIGINS.map((origin, i) => ({
      id: 11 + i,
      priority: 5,
      action: { type: 'allow' },
      condition: { urlFilter: `|${origin}/login`, resourceTypes: ['main_frame'] },
    })),
  ];
  const old = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: old.map((r) => r.id),
    addRules: rules,
  });
}

chrome.runtime.onInstalled.addListener(applyRules);
chrome.runtime.onStartup.addListener(applyRules);

// ---------------------------------------------------------------------------
// Flush the API cache when you change something
// ---------------------------------------------------------------------------
const IGNORE_PATHS = [
  /^\/(api\/v1\/)?page_views/,
  /\/discussion_topics\/\d+\/(read|read_all)$/, // marking an announcement read (sketchLMS quick look)
];

function isRealChange(d) {
  if (d.method === 'GET' || d.method === 'HEAD' || d.method === 'OPTIONS') return false;
  if (d.type === 'ping' || d.type === 'csp_report') return false;
  const path = new URL(d.url).pathname;
  if (IGNORE_PATHS.some((re) => re.test(path))) return false;
  if (path === '/api/graphql') {
    // GraphQL is POST for reads too; only mutations change anything.
    const raw = d.requestBody && d.requestBody.raw;
    if (!raw) return true; // can't tell: be safe
    try {
      return /\bmutation\b/.test(raw.map((p) => (p.bytes ? new TextDecoder().decode(p.bytes) : '')).join(''));
    } catch (_) {
      return true;
    }
  }
  return true;
}

const flushTimers = new Map();
function flushCache(origin, reason) {
  clearTimeout(flushTimers.get(origin));
  // Small debounce: a single save often fires several requests at once.
  flushTimers.set(origin, setTimeout(async () => {
    flushTimers.delete(origin);
    await chrome.browsingData.remove({ origins: [origin] }, { cacheStorage: true });
    const { [FLUSH_LOG_KEY]: log = [] } = await chrome.storage.local.get(FLUSH_LOG_KEY);
    log.push({ t: Date.now(), reason: ORIGINS.length > 1 ? `${new URL(origin).host} ${reason}` : reason });
    await chrome.storage.local.set({ [FLUSH_LOG_KEY]: log.slice(-30) });
  }, 50));
}

const FILTER = { urls: ORIGINS.map((o) => `${o}/*`) };
const pendingChanges = new Set();

// Clear at the start (so a form POST's redirect target isn't served stale data)
// and again when it finishes (catches anything cached while it was in flight).
chrome.webRequest.onBeforeRequest.addListener(
  (d) => {
    if (!isRealChange(d)) return;
    pendingChanges.add(d.requestId);
    const u = new URL(d.url);
    flushCache(u.origin, `${d.method} ${u.pathname}`);
  },
  FILTER,
  ['requestBody']
);
chrome.webRequest.onCompleted.addListener((d) => {
  if (!pendingChanges.delete(d.requestId)) return;
  const u = new URL(d.url);
  flushCache(u.origin, `${d.method} ${u.pathname} (done)`);
}, FILTER);
chrome.webRequest.onErrorOccurred.addListener((d) => pendingChanges.delete(d.requestId), FILTER);
