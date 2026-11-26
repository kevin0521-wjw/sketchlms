# sketchLMS

A Chrome extension that makes Canvas LMS faster and calmer: one-screen home, `Ctrl K` quick jump,
quick-look drawer, cached API reads, instant Back, and switchable visual styles.

Built for real Canvas instances (`ucsb.instructure.com`, `canvas.utscollege.edu.au`) and used daily
as a student — not a demo. No build step, no dependencies, no telemetry.

> **Status:** `0.6.0`, Manifest V3, Chrome / Edge 111+.
> It is a personal tool, shared as-is. See [Known limitations](#known-limitations) before installing.

---

## Features

| Feature | What it does |
|---|---|
| **Home dashboard** | Replaces Canvas's card grid with one screen answering *what's due, how am I doing, what's new*: upcoming assignments grouped by day, recent grades, announcements — without clicking into a course. Due items can be dismissed; each course card can be set to open straight to a tab you pick (Modules, Assignments…). |
| **Quick jump** | `Ctrl K` / `⌘K` everywhere. Fuzzy search over courses, assignments, modules, pages, announcements, and 20+ built-in actions (`grades`, `modules`, `syllabus`…, aliases in English and Chinese). `Enter` opens, `Ctrl/Cmd+Enter` opens in a new tab, `Shift+Enter` opens the quick-look drawer. The index warms up while the browser is idle, so the first search is instant. |
| **Quick look** | A side drawer showing an assignment / quiz / announcement / discussion — description, due date, score, comments — without leaving the page. Rich content is sanitised: inline handlers and `javascript:` URLs are stripped. |
| **Modules tools** | On the Modules page: live filter as you type, chips to jump between modules, "jump to latest module", and — when the course tracks completion — mark finished items, hide them, or jump straight to the next unfinished one. |
| **Speed: cached API reads** | `GET /api/v1/*` calls are served from a local `CacheStorage` copy (stale-while-revalidate) for a configurable TTL (2 min – 1 h, or off). Revisiting a page is near-instant. |
| **Speed: instant Back** | Response headers are rewritten so Canvas pages stay eligible for Chrome's back/forward cache, and `BroadcastChannel` is wrapped to stop it evicting pages. Back is instant instead of a 2-second reload. |
| **Speed: prerender on hover** | Hovering a link for 80 ms asks Chrome to prerender it (Speculation Rules). Pages with side effects — quizzes, LTI launches, downloads, login/logout — are never prerendered. |
| **7 visual styles** | Clean, Glassmorphism, Neo-brutalism, Neumorphism, Paper, Terminal, or Canvas untouched. Switches live, no reload. |
| **Bilingual UI** | English / 中文, or "same as Canvas". |

## Install

1. Download or clone this repo.
2. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the repo root (the folder containing `manifest.json`).
4. Open Canvas. A sketchLMS mark appears in the left sidebar; `Ctrl K` works anywhere.

Updates: `git pull`, then hit **Reload** on the extensions page.

## Keyboard

| Keys | Action |
|---|---|
| `Ctrl K` / `⌘K` | Open quick jump (left alone inside editors, so it still inserts a link) |
| `↑` `↓` | Move selection |
| `Enter` | Open |
| `Ctrl/⌘ + Enter` | Open in a new tab |
| `Shift + Enter` | Open in the quick-look drawer |
| `Esc` | Close palette / drawer |

## Settings

Click the toolbar icon:

- **Features** — toggle Home / Quick jump / Quick look / Modules individually.
- **Style** — 7 themes; also switchable from the palette (`Ctrl K` → "style") or the 🎨 button on Home.
- **Language** — follow Canvas / English / 中文.
- **Caching** — how long API responses are kept, plus **Clear cache now**.
- **Last 24 hours** — instant navigations, share of API reads served from cache, full-load count and
  average load time; a per-page log (with *why* bfcache was blocked, when Chrome tells us) and a
  recent-cache-clears log. Useful for checking whether the speed features actually fire.

Everything is stored in `chrome.storage.local`; nothing leaves the browser.

## How it works

```
manifest.json
├─ background.js   service worker: header rules (bfcache) + cache flushing on writes
├─ content.js      isolated world: nav log, hover prerender, TTL bridge
├─ page.js         MAIN world: fetch/XHR API cache, BroadcastChannel wrapper
├─ ui/core.js      SK framework: settings, i18n, shadow-DOM mounting, menus
├─ ui/dashboard.js ├─ ui/palette.js ├─ ui/peek.js ├─ ui/modules.js
├─ popup.html/js   settings + statistics
└─ themes/*.css    7 styles, keyed off <html data-sk-style="…">
```

1. **Caching.** `page.js` wraps `window.fetch` and `XMLHttpRequest` before Canvas's own scripts run
   (`document_start`, MAIN world). Cacheable `GET`s are stored in `CacheStorage` under a key built from
   the URL, path and `Accept` header; repeat requests for the same URL in one page view always go to
   the network (that pattern is polling, not reuse).
2. **Invalidation.** Anything that writes — `POST`/`PUT`/`DELETE`, or a GraphQL `mutation` — clears the
   whole cache, before the request (so a form POST's redirect target isn't stale) and again when it
   finishes. `background.js` does the same from the outside for writes the page can't see (other tabs,
   non-XHR submissions), and `page_views` / "mark as read" pings are ignored so merely viewing a page
   never nukes the cache.
3. **bfcache.** Canvas sends `Cache-Control: no-store`, which disqualifies pages from the back/forward
   cache. `declarativeNetRequest` rewrites it to `private, no-cache` on `main_frame` only, leaving quiz
   and login pages exactly as Canvas sends them. Note this changes what the *page* sees, not Chrome's
   HTTP cache — the goal is eligibility for bfcache, not disk caching.
4. **UI.** All chrome is injected into shadow roots from content scripts, so Canvas's CSS can't leak in
   and ours can't leak out. Themes are also injected as plain CSS files so page-level rules (fonts,
   background) still apply.

## Permissions

| Permission | Why |
|---|---|
| `host_permissions` (2 Canvas origins) | The extension does nothing anywhere else. |
| `declarativeNetRequest` | Rewrite `Cache-Control` on Canvas pages so Back is instant. |
| `storage` | Settings and the local nav/flush logs. |
| `webRequest` | *Read-only* — see which requests mutate data, to flush the cache. |
| `browsingData` | Clear its own `CacheStorage` entries (`cacheStorage` only, this origin only). |

No remote code, no analytics, no network requests of its own. The UI reads Canvas through the session
you already have.

## Using it on another Canvas school

The Canvas hostnames are declared in four places — add yours to all of them:

1. `manifest.json` → `host_permissions`
2. `manifest.json` → the three `content_scripts[].matches` arrays
3. `manifest.json` → `web_accessible_resources[].matches`
4. `background.js` → `DOMAINS` (and `popup.js` → `ORIGINS`, used for "Clear cache now")

A `manifest.json` rewrite plus a reload is enough; nothing else is host-specific.

## Adding a visual style

1. Add `themes/<id>.css` (read an existing one — they only key off `html[data-sk-style="<id>"]`).
2. Add an entry to `SK.STYLES` in `ui/core.js` (`id`, `en`, `zh`, `file`, `sw` swatch colours).
3. Add the file to `manifest.json` → `content_scripts[].css` and `web_accessible_resources`.

## Known limitations

- **Chrome 111+** is required: `page.js` runs in the `MAIN` world, which older versions ignore — the
  extension then silently does nothing rather than breaking the page.
- **Hard-coded hostnames.** Four places to edit for a new school (see above). No options UI for it.
- **Prerendering marks things read.** Canvas counts a page view when the page loads, so hovering a
  discussion can mark it read. Deliberate trade-off; quizzes, files, etc. are excluded.
- **Not on the Chrome Web Store.** Load-unpacked only; the extension reloads with Chrome.
- **Fragile against Canvas redesigns.** The UI is built on Canvas's current DOM (class names, tab ids);
  a Canvas theme change can break individual features. The speed features are the stable part.
- **The cache is coarse.** One write clears everything, on purpose — simpler and safer than per-key
  invalidation, at the cost of re-fetching after every save.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## 中文说明

**sketchLMS** 是一个让 Canvas（学校课程平台）变快、变清爽的 Chrome 扩展。

- **安装**：`chrome://extensions` → 打开「开发者模式」→「加载已解压的扩展程序」→ 选本仓库根目录。
- **功能**：单页首页（待办 / 成绩 / 公告）、`Ctrl K` 全局跳转、侧边预览抽屉、Modules 页过滤与"跳到下一个未完成"、
  API 缓存 + 瞬间返回、悬停预渲染、7 套视觉主题、中英双语。
- **支持站点**：`ucsb.instructure.com`、`canvas.utscollege.edu.au`。换学校需要在 `manifest.json` 与
  `background.js` 里改域名（见上方 *Using it on another Canvas school*）。
- **隐私**：所有数据只存在浏览器本地（`chrome.storage.local` / `CacheStorage`），不联网、不埋点。
- **需要 Chrome 111 及以上**，无构建步骤，无依赖。

## License

[MIT](LICENSE)
