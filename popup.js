const LOG_KEY = 'navLog';
const FLUSH_LOG_KEY = 'flushLog';
const ORIGINS = ['https://ucsb.instructure.com', 'https://canvas.utscollege.edu.au'];

const $ = (id) => document.getElementById(id);
const secs = (ms) => (ms / 1000).toFixed(1) + 's';
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

function renderNav(log) {
  const recent = log.filter((e) => e.t >= Date.now() - 24 * 3600 * 1000);
  const full = recent.filter((e) => e.mode === 'network');
  $('instant').textContent = recent.filter((e) => e.mode === 'prerender' || e.mode === 'bfcache').length;
  const apiTotal = recent.reduce((s, e) => s + (e.api || 0), 0);
  const apiHits = recent.reduce((s, e) => s + (e.apiCached || 0), 0);
  $('cached').textContent = apiTotal ? Math.round((100 * apiHits) / apiTotal) + '%' : '–';
  $('slow').textContent = full.length;
  $('avg').textContent = full.length ? secs(full.reduce((s, e) => s + e.ms, 0) / full.length) : '–';

  const ul = $('log');
  ul.replaceChildren();
  for (const e of recent.slice(-30).reverse()) {
    const li = document.createElement('li');
    const mode = document.createElement('span');
    mode.className = 'mode ' + e.mode;
    let label = e.mode;
    if (e.mode === 'network') label += ' ' + secs(e.ms);
    if (e.api) label += ` · api ${e.apiCached}/${e.api} cached`;
    mode.textContent = label;
    const path = document.createElement('div');
    path.className = 'path';
    path.textContent = (e.navType === 'back_forward' ? '← ' : '') + e.path;
    li.append(mode, path);
    if (e.bfcacheBlockedBy && e.bfcacheBlockedBy.length) {
      const why = document.createElement('div');
      why.className = 'why';
      why.textContent = 'back-cache blocked by: ' + e.bfcacheBlockedBy.join(', ');
      li.append(why);
    }
    ul.append(li);
  }
}

function renderFlushes(log) {
  const ul = $('flushes');
  ul.replaceChildren();
  for (const f of log.slice(-8).reverse()) {
    const li = document.createElement('li');
    li.className = 'why';
    li.textContent = `${ago(f.t)} — ${f.reason}`;
    ul.append(li);
  }
  if (!log.length) {
    const li = document.createElement('li');
    li.className = 'why';
    li.textContent = 'none yet';
    ul.append(li);
  }
}

chrome.storage.local.get({ [LOG_KEY]: [], [FLUSH_LOG_KEY]: [], ttlMin: 10 }, (r) => {
  renderNav(r[LOG_KEY]);
  renderFlushes(r[FLUSH_LOG_KEY]);
  $('ttl').value = String(r.ttlMin);
});

$('ttl').addEventListener('change', (e) => {
  chrome.storage.local.set({ ttlMin: Number(e.target.value) }); // background re-applies rules
});

$('flush').addEventListener('click', async () => {
  await chrome.browsingData.remove({ origins: ORIGINS }, { cacheStorage: true });
  $('flushed').textContent = 'cleared ✓';
});

$('clear').addEventListener('click', () => {
  chrome.storage.local.set({ [LOG_KEY]: [], [FLUSH_LOG_KEY]: [] }, () => {
    renderNav([]);
    renderFlushes([]);
  });
});

// ---------------------------------------------------------------------------
// Features / style / language (shared with ui/core.js via chrome.storage "ui")
// ---------------------------------------------------------------------------
const UI_DEFAULT_FEATURES = { home: true, palette: true, peek: true, modules: true };
chrome.storage.local.get({ ui: {} }, ({ ui }) => {
  const features = { ...UI_DEFAULT_FEATURES, ...(ui.features || {}) };
  for (const box of document.querySelectorAll('[data-feature]')) box.checked = features[box.dataset.feature] !== false;
  $('style').value = ui.style || 'clean';
  $('lang').value = ui.lang || 'auto';
});
function saveUi(patch) {
  chrome.storage.local.get({ ui: {} }, ({ ui }) => {
    const next = { ...ui, ...patch };
    if (patch.features) next.features = { ...UI_DEFAULT_FEATURES, ...(ui.features || {}), ...patch.features };
    chrome.storage.local.set({ ui: next });
  });
}
for (const box of document.querySelectorAll('[data-feature]')) {
  box.addEventListener('change', () => saveUi({ features: { [box.dataset.feature]: box.checked } }));
}
$('style').addEventListener('change', (e) => saveUi({ style: e.target.value }));
$('lang').addEventListener('change', (e) => saveUi({ lang: e.target.value }));
