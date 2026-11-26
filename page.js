// sketchLMS page-world script (runs in Canvas's own JS world at document_start).
//  1. API read cache: GET /api/v1/* via fetch or XHR is answered from a local
//     CacheStorage copy if younger than the configured TTL.
//  2. Cache is flushed whenever the page changes something (POST/PUT/DELETE…).
//  3. BroadcastChannel wrapper so cross-tab messages don't evict pages from
//     the back/forward cache.
(() => {
  'use strict';
  if (window.__sketchlms) return;
  window.__sketchlms = true;

  const CACHE_NAME = 'sketchlms-api';
  const KEY_PREFIX = `${location.origin}/__sketchlms__/`;
  const MAX_AGE_KEEP_MS = 60 * 60 * 1000; // prune anything older than 1h

  // ---------------------------------------------------------------------------
  // Config + stats (shared with the isolated content script via data-* attrs)
  // ---------------------------------------------------------------------------
  function ttlMs() {
    const v = Number(document.documentElement && document.documentElement.dataset.sketchlmsTtl);
    return (Number.isFinite(v) ? v : 10) * 60 * 1000;
  }
  const stats = { hits: 0, total: 0 };
  function bump(hit) {
    stats.total++;
    if (hit) stats.hits++;
    if (document.documentElement) document.documentElement.dataset.sketchlmsApi = `${stats.hits}/${stats.total}`;
  }

  // ---------------------------------------------------------------------------
  // What may be cached, what counts as a change
  // ---------------------------------------------------------------------------
  const NEVER_CACHE = /quiz|\/login|\/logout|\/progress\b|\/jobs\b|download/i;

  function cacheable(url) {
    return url.origin === location.origin && url.pathname.startsWith('/api/v1/') && !NEVER_CACHE.test(url.pathname + url.search);
  }

  function isChange(method, url, body) {
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
    if (url.origin !== location.origin) return false;
    if (/^\/(api\/v1\/)?page_views/.test(url.pathname)) return false;
    if (url.pathname === '/api/graphql') {
      // GraphQL uses POST for reads too; only mutations change data.
      return typeof body === 'string' ? /\bmutation\b/.test(body) : true;
    }
    return true;
  }

  const keyFor = (url, accept) =>
    `${KEY_PREFIX}${encodeURIComponent(accept || '-')}${url.pathname}${url.search}`;

  // Repeat requests for the same URL within one page view are usually polling
  // or "refresh" — always send those to the network.
  const seenThisPage = new Set();

  // ---------------------------------------------------------------------------
  // CacheStorage helpers (all failures fall back to the network)
  // ---------------------------------------------------------------------------
  let cachePromise = null;
  const openCache = () => (cachePromise ||= caches.open(CACHE_NAME));

  async function cacheGet(key) {
    const ttl = ttlMs();
    if (ttl <= 0) return null;
    const resp = await (await openCache()).match(key);
    if (!resp) return null;
    const at = Number(resp.headers.get('x-sketchlms-at'));
    return Date.now() - at < ttl ? resp : null;
  }

  async function cachePut(key, status, statusText, headers, text) {
    if (ttlMs() <= 0) return;
    const h = new Headers(headers);
    h.set('x-sketchlms-at', String(Date.now()));
    await (await openCache()).put(key, new Response(text, { status, statusText, headers: h }));
  }

  function flush(reason) {
    cachePromise = null;
    caches.delete(CACHE_NAME).catch(() => {});
    if (document.documentElement) document.documentElement.dataset.sketchlmsFlush = reason;
  }

  // ---------------------------------------------------------------------------
  // fetch()
  // ---------------------------------------------------------------------------
  const nativeFetch = window.fetch;
  window.fetch = function (input, init) {
    let method, url, accept, cacheMode;
    try {
      const isReq = input instanceof Request;
      method = String((init && init.method) || (isReq ? input.method : 'GET')).toUpperCase();
      url = new URL(isReq ? input.url : String(input), location.href);
      accept = new Headers((init && init.headers) || (isReq ? input.headers : undefined)).get('accept');
      cacheMode = (init && init.cache) || (isReq ? input.cache : 'default');
    } catch (_) {
      return nativeFetch.apply(this, arguments);
    }

    if (method !== 'GET') {
      const body = init && init.body;
      if (!isChange(method, url, body)) return nativeFetch.apply(this, arguments);
      flush(`${method} ${url.pathname}`);
      const p = nativeFetch.apply(this, arguments);
      p.finally(() => flush(`${method} ${url.pathname} (done)`)).catch(() => {});
      return p;
    }

    if (!cacheable(url) || (cacheMode !== 'default' && cacheMode !== 'force-cache')) {
      return nativeFetch.apply(this, arguments);
    }

    const key = keyFor(url, accept);
    const args = arguments;
    const self = this;
    return (async () => {
      if (!seenThisPage.has(key)) {
        seenThisPage.add(key);
        try {
          const hit = await cacheGet(key);
          if (hit) {
            bump(true);
            const h = new Headers(hit.headers);
            h.delete('x-sketchlms-at');
            const resp = new Response(await hit.text(), { status: hit.status, statusText: hit.statusText, headers: h });
            Object.defineProperty(resp, 'url', { value: url.href });
            return resp;
          }
        } catch (_) { /* fall through to network */ }
      }
      bump(false);
      const resp = await nativeFetch.apply(self, args);
      if (resp.status === 200 && resp.type === 'basic') {
        resp.clone().text()
          .then((text) => cachePut(key, resp.status, resp.statusText, resp.headers, text))
          .catch(() => {});
      }
      return resp;
    })();
  };

  // ---------------------------------------------------------------------------
  // XMLHttpRequest (jQuery / axios)
  // ---------------------------------------------------------------------------
  const XP = XMLHttpRequest.prototype;
  const nOpen = XP.open;
  const nSend = XP.send;
  const nSetHeader = XP.setRequestHeader;
  const nAbort = XP.abort;
  const S = Symbol('sketchlms');

  XP.open = function (method, url, async) {
    try {
      this[S] = { method: String(method).toUpperCase(), url: new URL(String(url), location.href), async: async !== false, headers: {} };
    } catch (_) {
      this[S] = null;
    }
    return nOpen.apply(this, arguments);
  };

  XP.setRequestHeader = function (name, value) {
    if (this[S]) this[S].headers[String(name).toLowerCase()] = String(value);
    return nSetHeader.apply(this, arguments);
  };

  XP.abort = function () {
    if (this[S]) this[S].aborted = true;
    return nAbort.apply(this, arguments);
  };

  function parseHeaders(raw) {
    const h = new Headers();
    for (const line of raw.trim().split(/[\r\n]+/)) {
      const i = line.indexOf(':');
      if (i > 0) {
        try { h.append(line.slice(0, i).trim(), line.slice(i + 1).trim()); } catch (_) {}
      }
    }
    return h;
  }

  function fakeLoad(xhr, s, resp, text) {
    const headerLines = [];
    resp.headers.forEach((v, k) => { if (k !== 'x-sketchlms-at') headerLines.push(`${k}: ${v}`); });
    const props = {
      readyState: 4,
      status: resp.status,
      statusText: resp.statusText || 'OK',
      responseText: text,
      response: text,
      responseURL: s.url.href,
    };
    for (const [k, v] of Object.entries(props)) Object.defineProperty(xhr, k, { value: v, configurable: true });
    xhr.getResponseHeader = (name) => (String(name).toLowerCase() === 'x-sketchlms-at' ? null : resp.headers.get(name));
    xhr.getAllResponseHeaders = () => headerLines.join('\r\n') + '\r\n';
    const n = text.length;
    xhr.dispatchEvent(new Event('readystatechange'));
    xhr.dispatchEvent(new ProgressEvent('load', { lengthComputable: true, loaded: n, total: n }));
    xhr.dispatchEvent(new ProgressEvent('loadend', { lengthComputable: true, loaded: n, total: n }));
  }

  XP.send = function (body) {
    const s = this[S];
    if (!s) return nSend.apply(this, arguments);

    if (s.method !== 'GET') {
      if (isChange(s.method, s.url, body)) {
        const reason = `${s.method} ${s.url.pathname}`;
        flush(reason);
        this.addEventListener('loadend', () => flush(`${reason} (done)`));
      }
      return nSend.apply(this, arguments);
    }

    const rt = this.responseType;
    if (!s.async || !cacheable(s.url) || (rt !== '' && rt !== 'text')) return nSend.apply(this, arguments);

    const xhr = this;
    const args = arguments;
    const key = keyFor(s.url, s.headers.accept);
    const goNetwork = () => {
      if (s.aborted) return;
      bump(false);
      xhr.addEventListener('load', () => {
        if (xhr.status === 200) {
          cachePut(key, 200, xhr.statusText, parseHeaders(xhr.getAllResponseHeaders()), xhr.responseText).catch(() => {});
        }
      });
      nSend.apply(xhr, args);
    };

    if (seenThisPage.has(key)) return goNetwork();
    seenThisPage.add(key);
    cacheGet(key)
      .then((hit) => {
        if (s.aborted) return;
        if (!hit) return goNetwork();
        return hit.text().then((text) => {
          if (s.aborted) return;
          bump(true);
          fakeLoad(xhr, s, hit, text);
        });
      })
      .catch(goNetwork);
  };

  // Prune expired entries once the page is idle.
  addEventListener('load', () => {
    const prune = async () => {
      try {
        const c = await openCache();
        for (const req of await c.keys()) {
          const r = await c.match(req);
          if (!r || Date.now() - Number(r.headers.get('x-sketchlms-at')) > MAX_AGE_KEEP_MS) await c.delete(req);
        }
      } catch (_) {}
    };
    (window.requestIdleCallback || setTimeout)(prune, { timeout: 5000 });
  }, { once: true });

  // ---------------------------------------------------------------------------
  // BroadcastChannel: suspend while in the back/forward cache
  // ---------------------------------------------------------------------------
  const NativeBC = window.BroadcastChannel;
  if (NativeBC) {
    const live = new Set();
    class SketchBroadcastChannel extends EventTarget {
      #name;
      #native = null;
      #closed = false;
      #handlers = { message: null, messageerror: null };

      constructor(name) {
        super();
        this.#name = String(name);
        this.#open();
        live.add(this);
      }
      get name() { return this.#name; }

      #open() {
        const n = new NativeBC(this.#name);
        n.onmessage = (e) => this.dispatchEvent(new MessageEvent('message', { data: e.data, origin: e.origin }));
        n.onmessageerror = (e) => this.dispatchEvent(new MessageEvent('messageerror', { data: e.data, origin: e.origin }));
        this.#native = n;
      }
      _suspend() {
        if (this.#native) { this.#native.close(); this.#native = null; }
      }
      _resume() {
        if (!this.#closed && !this.#native) this.#open();
      }
      postMessage(data) {
        if (this.#closed) throw new DOMException('BroadcastChannel is closed', 'InvalidStateError');
        if (!this.#native) this.#open();
        this.#native.postMessage(data);
      }
      close() {
        this.#closed = true;
        this._suspend();
        live.delete(this);
      }
      #setHandler(type, fn) {
        if (this.#handlers[type]) this.removeEventListener(type, this.#handlers[type]);
        this.#handlers[type] = typeof fn === 'function' ? fn : null;
        if (this.#handlers[type]) this.addEventListener(type, this.#handlers[type]);
      }
      get onmessage() { return this.#handlers.message; }
      set onmessage(fn) { this.#setHandler('message', fn); }
      get onmessageerror() { return this.#handlers.messageerror; }
      set onmessageerror(fn) { this.#setHandler('messageerror', fn); }
    }
    addEventListener('pagehide', (e) => { if (e.persisted) live.forEach((c) => c._suspend()); }, true);
    addEventListener('pageshow', (e) => { if (e.persisted) live.forEach((c) => c._resume()); }, true);
    window.BroadcastChannel = SketchBroadcastChannel;
  }
})();
