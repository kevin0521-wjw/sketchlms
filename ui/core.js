// sketchLMS UI core: settings, i18n, cached API (stale-while-revalidate), DOM helpers.
// Runs in the content-script (isolated) world; every ui/*.js file shares this world, so they share `SK`.
(() => {
  'use strict';
  if (globalThis.SK) return;
  const SK = (globalThis.SK = {});

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  SK.DEFAULTS = {
    features: { home: true, palette: true, peek: true, modules: true },
    style: 'clean', // visual style; 'canvas' = untouched original look
    lang: 'auto', // 'auto' follows Canvas's language
    landing: {}, // courseId -> tab id the course should open to (e.g. 'modules')
    hiddenDue: {}, // planner item key -> time dismissed
  };
  SK.settings = structuredClone(SK.DEFAULTS);
  SK.ready = new Promise((resolve) => {
    try {
      chrome.storage.local.get({ ui: {} }, (r) => {
        const ui = r.ui || {};
        SK.settings = { ...SK.DEFAULTS, ...ui, features: { ...SK.DEFAULTS.features, ...(ui.features || {}) } };
        resolve(SK.settings);
      });
    } catch (_) {
      resolve(SK.settings);
    }
  });
  SK.save = (patch) => {
    Object.assign(SK.settings, patch);
    try { chrome.storage.local.set({ ui: SK.settings }); } catch (_) {}
  };
  SK.on = (feature) => SK.settings.features[feature] !== false;

  // ---------------------------------------------------------------------------
  // Visual styles. Adding one = a themes/<id>.css file + an entry here + manifest css/web_accessible lists.
  // `sw` = two swatch colours for pickers.
  // ---------------------------------------------------------------------------
  SK.STYLES = [
    { id: 'clean', en: 'Clean', zh: '简洁', file: 'themes/clean.css', sw: ['#f4f5f7', '#2563d9'] },
    { id: 'glass', en: 'Glassmorphism', zh: '毛玻璃', file: 'themes/glass.css', sw: ['#c7b8ff', '#7ad7f0'] },
    { id: 'brutal', en: 'Neo-brutalism', zh: '新粗野主义', file: 'themes/brutal.css', sw: ['#ffde59', '#111111'] },
    { id: 'soft', en: 'Neumorphism', zh: '新拟态', file: 'themes/soft.css', sw: ['#e6eaf0', '#5b6cff'] },
    { id: 'paper', en: 'Paper (minimal)', zh: '纸张（极简）', file: 'themes/paper.css', sw: ['#f7f3ea', '#9c3d2e'] },
    { id: 'terminal', en: 'Terminal', zh: '终端', file: 'themes/terminal.css', sw: ['#0a0f0a', '#39ff7a'] },
    { id: 'canvas', en: 'Canvas original', zh: 'Canvas 原样', file: null, sw: ['#ffffff', '#0374b5'] },
  ];
  SK.styleName = (id) => {
    const s = SK.STYLES.find((x) => x.id === id) || SK.STYLES[0];
    return SK.lang() === 'zh' ? s.zh : s.en;
  };
  SK.setStyle = (id) => {
    document.documentElement.dataset.skStyle = id;
    SK.save({ style: id });
  };

  // ---------------------------------------------------------------------------
  // i18n
  // ---------------------------------------------------------------------------
  const STR = {
    en: {
      morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening',
      comingUp: 'Coming up', overdue: 'Overdue', today: 'Today', tomorrow: 'Tomorrow', later: 'Later',
      submitted: 'Submitted', graded: 'Graded', missing: 'Missing', late: 'Late', excused: 'Excused',
      left: '{n} left', nothingDue: 'Nothing due in the next 4 weeks.',
      dueSummary: '{n} due this week', missingSummary: '{n} overdue', annSummary: '{n} unread',
      courses: 'Courses', other: 'Other', announcements: 'Announcements', recentGrades: 'Recent grades',
      noAnnouncements: 'No announcements in the last 2 weeks.', noGrades: 'No grades yet.',
      showCanvas: 'Show original Canvas dashboard', hideCanvas: 'Hide original Canvas dashboard',
      dismiss: 'Hide', peek: 'Quick look', open: 'Open', openFull: 'Open full page', close: 'Close',
      styleLabel: 'Style', styleSet: 'Style: {name}', opensTo: 'Opens to', landingSet: 'Clicking {course} now opens {tab}', loading: 'Loading…', loadError: 'Could not load. Try again later.',
      due: 'Due', points: 'pts', pointsLabel: 'Points', noDescription: 'No description.', noDue: 'No due date', score: 'Score', comments: 'Comments',
      searchPlaceholder: 'Jump to a course, page or assignment…', search: 'Search',
      noResults: 'No matches', hintNav: '↑↓ move', hintOpen: 'Enter open', hintPeek: 'Shift+Enter quick look', hintNewTab: 'Ctrl+Enter new tab',
      dashboard: 'Dashboard', calendar: 'Calendar', inbox: 'Inbox', allGrades: 'All grades', allCourses: 'All courses',
      filterItems: 'Filter this page…', jumpLatest: 'Latest', expandAll: 'Expand all', modulesJump: 'Jump to',
      hideDone: 'Hide completed', nextUndone: 'Next unfinished', matches: '{n} matches',
      by: 'by {name}', posted: 'Posted {when}', attempts: 'Attempts', timeLimit: 'Time limit', minutes: '{n} min',
      grade: 'Grade',
      tab: { home: 'Home', modules: 'Modules', assignments: 'Assignments', grades: 'Grades', syllabus: 'Syllabus',
             announcements: 'Announcements', discussions: 'Discussions', files: 'Files', quizzes: 'Quizzes',
             pages: 'Pages', people: 'People', outcomes: 'Outcomes', collaborations: 'Collaborations' },
    },
    zh: {
      morning: '早上好', afternoon: '下午好', evening: '晚上好',
      comingUp: '即将截止', overdue: '已逾期', today: '今天', tomorrow: '明天', later: '更晚',
      submitted: '已提交', graded: '已评分', missing: '缺交', late: '迟交', excused: '已免除',
      left: '剩 {n}', nothingDue: '接下来四周没有要交的作业。',
      dueSummary: '本周 {n} 项截止', missingSummary: '{n} 项逾期', annSummary: '{n} 条未读',
      courses: '课程', other: '其他', announcements: '公告', recentGrades: '最近成绩',
      noAnnouncements: '最近两周没有公告。', noGrades: '还没有成绩。',
      showCanvas: '显示原版控制面板', hideCanvas: '隐藏原版控制面板',
      dismiss: '隐藏', peek: '快速查看', open: '打开', openFull: '打开完整页面', close: '关闭',
      styleLabel: '外观风格', styleSet: '已切换为「{name}」', opensTo: '点开进入', landingSet: '点击 {course} 现在会直接进入「{tab}」', loading: '加载中…', loadError: '加载失败，请稍后再试。',
      due: '截止', points: '分', pointsLabel: '满分', noDescription: '没有说明。', noDue: '无截止日期', score: '得分', comments: '评语',
      searchPlaceholder: '跳转到课程、页面或作业…', search: '搜索',
      noResults: '没有匹配结果', hintNav: '↑↓ 选择', hintOpen: 'Enter 打开', hintPeek: 'Shift+Enter 快速查看', hintNewTab: 'Ctrl+Enter 新标签页',
      dashboard: '控制面板', calendar: '日历', inbox: '收件箱', allGrades: '全部成绩', allCourses: '全部课程',
      filterItems: '筛选本页条目…', jumpLatest: '最新', expandAll: '全部展开', modulesJump: '跳到',
      hideDone: '隐藏已完成', nextUndone: '下一个未完成', matches: '{n} 个匹配',
      by: '{name} 发布', posted: '发布于 {when}', attempts: '尝试次数', timeLimit: '时间限制', minutes: '{n} 分钟',
      grade: '成绩',
      tab: { home: '主页', modules: '单元', assignments: '作业', grades: '评分', syllabus: '大纲',
             announcements: '公告', discussions: '讨论', files: '文件', quizzes: '测验',
             pages: '页面', people: '人员', outcomes: '成果', collaborations: '协作' },
    },
  };
  const canvasLang = () => ((document.documentElement.lang || 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en');
  SK.lang = () => (SK.settings.lang === 'auto' ? canvasLang() : SK.settings.lang);
  SK.locale = () => (SK.lang() === 'zh' ? 'zh-CN' : 'en-US');
  SK.t = (key, vars) => {
    const table = STR[SK.lang()] || STR.en;
    let s = key.split('.').reduce((o, k) => (o ? o[k] : undefined), table);
    if (s === undefined) s = key.split('.').reduce((o, k) => (o ? o[k] : undefined), STR.en) ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace('{' + k + '}', v);
    return s;
  };
  // Canvas already labels tabs in its own language; only translate when we display a different one.
  SK.tabLabel = (tab) => {
    if (SK.lang() === canvasLang() && tab.label) return tab.label;
    return (STR[SK.lang()].tab || {})[tab.id] || tab.label;
  };

  // ---------------------------------------------------------------------------
  // DOM helpers
  // ---------------------------------------------------------------------------
  SK.h = (tag, props, ...children) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  };

  let cssText = null;
  // Component CSS + every style's file. Style files hold both page-level rules (also injected by the
  // manifest) and :host-context(...) rules that only match inside our shadow roots.
  SK.css = () =>
    (cssText ||= Promise.all(['ui/ui.css', ...SK.STYLES.filter((s) => s.file).map((s) => s.file)]
      .map((f) => fetch(chrome.runtime.getURL(f)).then((r) => r.text()).catch(() => ''))).then((parts) => parts.join(' ')));

  // Create (or reuse) a shadow-DOM host so Canvas's CSS can't touch our UI and ours can't touch Canvas.
  SK.mount = async (id, place) => {
    let host = document.getElementById(id);
    if (!host) {
      host = document.createElement('div');
      host.id = id;
      host.className = 'sk-host';
      host.attachShadow({ mode: 'open' });
      place(host);
    }
    const root = host.shadowRoot;
    if (!root.querySelector('style')) {
      const style = document.createElement('style');
      style.textContent = await SK.css();
      root.prepend(style);
    }
    return root;
  };

  SK.icon = (name) => {
    const P = {
      search: 'M10.5 3a7.5 7.5 0 0 1 5.92 12.1l4.24 4.24-1.42 1.42-4.24-4.24A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z',
      eye: 'M12 5c5 0 9 4.5 10 7-1 2.5-5 7-10 7S3 14.5 2 12c1-2.5 5-7 10-7Zm0 2c-3.6 0-6.6 3-7.8 5 1.2 2 4.2 5 7.8 5s6.6-3 7.8-5c-1.2-2-4.2-5-7.8-5Zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z',
      x: 'M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4Z',
      check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4Z',
      ext: 'M14 3h7v7h-2V6.4l-9.3 9.3-1.4-1.4L17.6 5H14V3ZM5 5h6v2H5v12h12v-6h2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
      chevron: 'M8.6 5.4 10 4l8 8-8 8-1.4-1.4L15.2 12Z',
      palette: 'M12 3a9 9 0 0 0 0 18c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16c2.76 0 5-2.24 5-5 0-4.42-4.03-8-9-8Zm-5.5 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z',
      more: 'M12 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4Zm0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4Zm0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4Z',
    };
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('sk-icon');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', P[name] || '');
    svg.append(path);
    return svg;
  };

  // ---------------------------------------------------------------------------
  // Themed popup menu (native <select> lists are drawn by the OS and can't be styled).
  // SK.menuButton({ icon, label, title, items: [{ label, checked, onSelect }] }) -> element
  // ---------------------------------------------------------------------------
  SK.menuButton = ({ icon = 'more', label = '', title = '', items }) => {
    const wrap = SK.h('span', { class: 'menu-wrap' });
    const btn = SK.h('button', {
      class: 'icon-btn', title: label, 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
    }, SK.icon(icon));
    let menu = null;
    const close = (refocus) => {
      if (!menu) return;
      menu.remove();
      menu = null;
      btn.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', outside, true);
      if (refocus) btn.focus();
    };
    const outside = (e) => { if (!e.composedPath().includes(wrap)) close(false); };
    const open = () => {
      const opts = (typeof items === 'function' ? items() : items).map((it) =>
        SK.h('button', {
          class: 'menu-item', role: 'menuitemradio', 'aria-checked': it.checked ? 'true' : 'false',
          onclick: (e) => { e.preventDefault(); close(true); it.onSelect(); },
        }, SK.h('span', { class: 'menu-check' }, it.checked ? SK.icon('check') : null), it.label));
      menu = SK.h('div', {
        class: 'menu', role: 'menu', 'aria-label': title || label,
        onkeydown: (e) => {
          const i = opts.indexOf(e.target.closest('.menu-item'));
          if (e.key === 'ArrowDown') { e.preventDefault(); opts[(i + 1) % opts.length].focus(); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); opts[(i - 1 + opts.length) % opts.length].focus(); }
          else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(true); }
        },
      }, title ? SK.h('div', { class: 'menu-title' }, title) : null, opts);
      wrap.append(menu);
      btn.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', outside, true);
      (opts.find((o) => o.getAttribute('aria-checked') === 'true') || opts[0]).focus();
    };
    btn.addEventListener('click', (e) => { e.preventDefault(); menu ? close(true) : open(); });
    wrap.append(btn);
    return wrap;
  };

  // Style picker: a menu button listing every visual style with a two-colour swatch. Switches live.
  SK.swatch = (st) => SK.h('span', { class: 'swatch', style: { background: `linear-gradient(135deg, ${st.sw[0]} 50%, ${st.sw[1]} 50%)` } });
  SK.styleMenu = () => SK.menuButton({
    icon: 'palette', label: SK.t('styleLabel'), title: SK.t('styleLabel'),
    items: () => SK.STYLES.map((st) => ({
      label: [SK.swatch(st), SK.styleName(st.id)],
      checked: SK.settings.style === st.id,
      onSelect: () => { SK.setStyle(st.id); SK.toast(SK.t('styleSet', { name: SK.styleName(st.id) })); },
    })),
  });

  // Small confirmation message at the bottom of the screen.
  let toastTimer = null;
  SK.toast = async (msg) => {
    const root = await SK.mount('sk-toast', (host) => document.body.append(host));
    const keep = [...root.querySelectorAll('style')];
    root.replaceChildren(...keep, SK.h('div', { class: 'toast', role: 'status' }, SK.icon('check'), msg));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => root.replaceChildren(...keep), 2600);
  };

  // ---------------------------------------------------------------------------
  // Canvas API with stale-while-revalidate.
  // onData is called with cached data immediately (if any), then again with fresh data if it changed.
  // ---------------------------------------------------------------------------
  const SWR_PREFIX = 'swr:';
  const SWR_MAX_AGE = 7 * 24 * 3600 * 1000;

  async function fetchAll(path, maxPages = 5) {
    let url = path;
    let out = null;
    for (let i = 0; i < maxPages && url; i++) {
      const r = await fetch(url, { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
      if (!r.ok) throw new Error(r.status + ' ' + path);
      const body = await r.json();
      if (!Array.isArray(body)) return body;
      out = (out || []).concat(body);
      const next = /<([^>]+)>;\s*rel="next"/.exec(r.headers.get('link') || '');
      url = next ? next[1] : null;
    }
    return out;
  }
  SK.fetchJSON = fetchAll;

  const inflight = new Map();
  // skipIfNewerThan: don't hit the network at all if the cached copy is younger than this (ms).
  SK.swr = (path, onData, { maxPages = 5, skipIfNewerThan = 0 } = {}) => {
    const key = SWR_PREFIX + path;
    let lastJson = null;
    const deliver = (data, fresh) => {
      const json = JSON.stringify(data);
      if (json === lastJson) return;
      lastJson = json;
      try { onData(data, { fresh }); } catch (e) { console.error('[sketchLMS]', e); }
    };
    let cachedAge = Infinity;
    let cachedData;
    const cached = new Promise((resolve) => {
      try {
        chrome.storage.local.get(key, (r) => {
          const hit = r && r[key];
          if (hit && Date.now() - hit.t < SWR_MAX_AGE) {
            cachedAge = Date.now() - hit.t;
            cachedData = hit.data;
            deliver(hit.data, false);
          }
          resolve();
        });
      } catch (_) { resolve(); }
    });
    if (skipIfNewerThan) {
      return cached.then(() => (cachedAge < skipIfNewerThan ? cachedData : SK.swr(path, onData, { maxPages })));
    }
    if (!inflight.has(path)) {
      inflight.set(path, fetchAll(path, maxPages).finally(() => setTimeout(() => inflight.delete(path), 2000)));
    }
    const fresh = inflight.get(path).then(async (data) => {
      await cached; // never let stale data overwrite fresh data
      deliver(data, true);
      try { chrome.storage.local.set({ [key]: { t: Date.now(), data } }); } catch (_) {}
      return data;
    });
    fresh.catch((e) => console.warn('[sketchLMS] fetch failed', path, e));
    return fresh;
  };

  // Promise for "fresh-ish" data: resolves with cache if present, else the network result.
  SK.get = (path, opts) =>
    new Promise((resolve, reject) => {
      let done = false;
      SK.swr(path, (data) => { if (!done) { done = true; resolve(data); } }, opts).catch((e) => { if (!done) reject(e); });
    });

  SK.csrf = () => {
    const m = /(?:^|;\s*)_csrf_token=([^;]+)/.exec(document.cookie);
    return m ? decodeURIComponent(m[1]) : '';
  };

  // ---------------------------------------------------------------------------
  // Canvas domain helpers
  // ---------------------------------------------------------------------------
  SK.COURSES_PATH = '/api/v1/courses?enrollment_state=active&include[]=total_scores&include[]=term&include[]=tabs&per_page=50';
  SK.COLORS_PATH = '/api/v1/users/self/colors';

  // Real classes have codes like "MATH 4A F26"; trainings and orientations don't.
  SK.isAcademic = (c) => /^[A-Z][A-Z&]{1,7}\s?\d/.test((c.course_code || '').trim());
  SK.shortCode = (c) =>
    (c.course_code || c.name || '').replace(/\s+[FWSM]\d{2}$/, '').replace(/\s+-\s+(Fall|Winter|Spring|Summer).*$/i, '').trim();
  SK.courseColor = (colors, id) => (colors && colors.custom_colors && colors.custom_colors['course_' + id]) || '#6b7785';
  SK.courseScore = (c) => {
    const e = (c.enrollments || []).find((x) => x.type === 'student');
    return e && typeof e.computed_current_score === 'number' ? e.computed_current_score : null;
  };
  SK.landingUrl = (c) => {
    const tabId = SK.settings.landing[c.id];
    const tab = tabId && (c.tabs || []).find((t) => t.id === tabId);
    return tab ? tab.html_url : '/courses/' + c.id;
  };
  // Tabs worth a one-click shortcut (skip Home/People/Notebook etc.).
  const USEFUL_TABS = ['modules', 'assignments', 'grades', 'syllabus', 'announcements', 'discussions', 'quizzes', 'files', 'pages'];
  SK.shortcutTabs = (c) =>
    (c.tabs || []).filter((t) => (t.type === 'external' && !/panorama|notebook/i.test(t.label)) || USEFUL_TABS.includes(t.id));

  // ---------------------------------------------------------------------------
  // Dates
  // ---------------------------------------------------------------------------
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  SK.dayDiff = (d) => Math.round((startOfDay(d) - startOfDay(new Date())) / 864e5);
  SK.fmtTime = (d) => d.toLocaleTimeString(SK.locale(), { hour: 'numeric', minute: '2-digit' });
  SK.fmtDay = (d) => {
    const diff = SK.dayDiff(d);
    if (diff === 0) return SK.t('today');
    if (diff === 1) return SK.t('tomorrow');
    if (diff > 1 && diff < 7) return d.toLocaleDateString(SK.locale(), { weekday: 'long' });
    return d.toLocaleDateString(SK.locale(), { weekday: 'short', month: 'short', day: 'numeric' });
  };
  SK.fmtWhen = (d) => SK.fmtDay(d) + ' ' + SK.fmtTime(d);
  SK.fmtLeft = (ms) => {
    const h = ms / 36e5;
    if (h < 1) return SK.lang() === 'zh' ? Math.max(1, Math.round(ms / 6e4)) + ' 分钟' : Math.max(1, Math.round(ms / 6e4)) + 'm';
    if (h < 48) return SK.lang() === 'zh' ? Math.round(h) + ' 小时' : Math.round(h) + 'h';
    return SK.lang() === 'zh' ? Math.round(h / 24) + ' 天' : Math.round(h / 24) + 'd';
  };
  SK.ago = (d) => {
    const rtf = new Intl.RelativeTimeFormat(SK.locale(), { numeric: 'auto' });
    const s = (d - Date.now()) / 1000;
    const abs = Math.abs(s);
    if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
    return rtf.format(Math.round(s / 86400), 'day');
  };

  // Run a callback once our settings are loaded and the DOM is ready.
  SK.start = (fn) =>
    SK.ready.then(() => {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
      else fn();
    });

  // Apply the visual style attribute (themes/*.css key off it).
  SK.ready.then(() => { document.documentElement.dataset.skStyle = SK.settings.style; });
  try {
    chrome.storage.onChanged.addListener((c, area) => {
      if (area !== 'local' || !c.ui) return;
      const ui = c.ui.newValue || {};
      SK.settings = { ...SK.DEFAULTS, ...ui, features: { ...SK.DEFAULTS.features, ...(ui.features || {}) } };
      document.documentElement.dataset.skStyle = SK.settings.style;
    });
  } catch (_) {}
})();
