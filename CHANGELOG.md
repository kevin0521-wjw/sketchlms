# Changelog

All notable changes to sketchLMS. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versioning is [SemVer](https://semver.org/).

## [0.6.0] — 2026-11-26

First public release. Everything below is in this version.

### Added

- **Home dashboard** — replaces Canvas's card grid with due items grouped by day, recent grades and
  announcements. Due items can be dismissed; each course card can be pointed at the tab it should open.
- **Quick jump** — `Ctrl K` / `⌘K` fuzzy search over courses, assignments, modules, pages and
  announcements plus 20+ built-in actions, with English and Chinese aliases. `Ctrl/⌘+Enter` opens in a
  new tab, `Shift+Enter` opens quick look. The index warms up during idle time.
- **Quick look** — side drawer for assignments, quizzes, announcements and discussions, with sanitised
  rich content (inline handlers and `javascript:` URLs removed).
- **Modules tools** — type-to-filter, module chips, jump to latest module, and completion-aware
  "hide done" / "next unfinished" for courses that track completion.
- **API read cache** — `GET /api/v1/*` served from `CacheStorage` with a configurable TTL
  (off / 2 min / 5 min / 10 min / 30 min / 1 h). Repeat requests to the same URL within a page view
  bypass the cache, so polling still hits the network.
- **Cache invalidation** — writes (non-GET, or GraphQL `mutation`) clear the cache before and after the
  request, both from the page and from the background worker; `page_views` and "mark as read" are
  ignored so reading never invalidates anything.
- **Instant Back** — `Cache-Control` rewritten to `private, no-cache` on `main_frame` to make Canvas
  pages bfcache-eligible, while quiz and login pages are left untouched; `BroadcastChannel` wrapped to
  suspend itself while in bfcache.
- **Hover prerendering** — speculation rules on hover/pointer-down, with a blocklist for quizzes, LTI
  launches, file previews, downloads and auth pages.
- **7 visual styles** — clean, glass, brutal, soft, paper, terminal, and untouched Canvas; switchable
  live from the popup, the palette, or the Home 🎨 button.
- **Bilingual UI** — English / 中文 / follow Canvas.
- **Popup diagnostics** — per-page log of how each page loaded (network / prerender / bfcache), why
  bfcache was blocked, share of API reads served from cache, and recent cache clears.

### Known issues

- Chrome 111+ required (`MAIN` world content script).
- Canvas hostnames are hard-coded in four places; no options UI for adding a school.
- UI depends on Canvas's current DOM and can break after a Canvas redesign.

[0.6.0]: https://github.com/kevin0521-wjw/sketchlms/releases/tag/v0.6.0
