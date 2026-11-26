// sketchLMS quick jump (Ctrl+K / ⌘K): type a few letters, press Enter, you're there.
(() => {
  'use strict';
  const { h, t } = SK;

  const INDEX_FRESH_MS = 10 * 60 * 1000; // background warm-up refreshes at most every 10 min
  const ALIASES = {
    grades: 'grade grades score scores 成绩 分数 评分',
    modules: 'module modules week weeks 单元 模块',
    assignments: 'assignment assignments hw homework 作业',
    syllabus: 'syllabus 大纲',
    announcements: 'announcement announcements news 公告',
    discussions: 'discussion discussions forum 讨论',
    quizzes: 'quiz quizzes exam 测验 考试',
    files: 'file files 文件',
    pages: 'page pages wiki 页面',
    people: 'people classmates 人员',
    home: 'home 主页',
  };

  const data = { courses: null, colors: null, assignments: {} };
  let root = null;
  let open = false;
  let sel = 0;
  let results = [];
  let input = null;
  let lastFocus = null;

  // ---------------------------------------------------------------------------
  // Index
  // ---------------------------------------------------------------------------
  function warm(force) {
    const opt = force ? {} : { skipIfNewerThan: INDEX_FRESH_MS };
    SK.swr(SK.COURSES_PATH, (d) => { data.courses = d; loadAssignments(opt); refresh(); }, opt);
    SK.swr(SK.COLORS_PATH, (d) => { data.colors = d; refresh(); }, opt);
  }
  const asgRequested = new Set();
  function loadAssignments(opt) {
    for (const c of (data.courses || []).filter(SK.isAcademic)) {
      if (asgRequested.has(c.id)) continue;
      asgRequested.add(c.id);
      SK.swr(`/api/v1/courses/${c.id}/assignments?per_page=100&order_by=due_at`, (d) => { data.assignments[c.id] = d; refresh(); }, opt);
    }
  }

  function entries() {
    const out = [
      { kind: 'nav', label: t('dashboard'), url: '/', kw: 'dashboard home 控制面板' },
      { kind: 'nav', label: t('calendar'), url: '/calendar', kw: 'calendar 日历' },
      { kind: 'nav', label: t('inbox'), url: '/conversations', kw: 'inbox messages 收件箱 消息' },
      { kind: 'nav', label: t('allGrades'), url: '/grades', kw: 'grades 成绩' },
      { kind: 'nav', label: t('allCourses'), url: '/courses', kw: 'courses 课程' },
      ...SK.STYLES.map((st) => ({
        kind: 'style', style: st, label: t('styleLabel') + ': ' + SK.styleName(st.id), url: '',
        kw: `style theme look 风格 外观 主题 ${st.id} ${st.en} ${st.zh}`, weight: -1,
        action: () => { SK.setStyle(st.id); SK.toast(t('styleSet', { name: SK.styleName(st.id) })); },
      })),
    ];
    for (const c of data.courses || []) {
      const academic = SK.isAcademic(c);
      const code = academic ? SK.shortCode(c) : c.name;
      out.push({ kind: 'course', courseId: c.id, label: code, sub: academic ? c.name : '', url: SK.landingUrl(c), kw: c.name + ' ' + c.course_code, weight: academic ? 3 : 0 });
      for (const tab of c.tabs || []) {
        if (tab.id === 'home') continue;
        out.push({
          kind: 'page', courseId: c.id, label: code + ' › ' + SK.tabLabel(tab), url: tab.html_url,
          kw: `${c.course_code} ${tab.label} ${tab.id} ${ALIASES[tab.id] || ''}`, weight: academic ? 2 : 0,
        });
      }
    }
    for (const [cid, list] of Object.entries(data.assignments)) {
      const c = (data.courses || []).find((x) => String(x.id) === cid);
      const code = c ? SK.shortCode(c) : '';
      for (const a of list || []) {
        const due = a.due_at ? new Date(a.due_at) : null;
        const soon = due && due > new Date() && due - Date.now() < 14 * 864e5;
        out.push({
          kind: 'assignment', courseId: cid, label: a.name, sub: code + (due ? ' · ' + SK.fmtWhen(due) : ''), url: a.html_url,
          kw: code + ' ' + (c ? c.course_code : ''), weight: soon ? 2 : 1, due,
          peek: { type: a.is_quiz_assignment && a.quiz_id ? 'quiz' : 'assignment', courseId: cid, id: a.is_quiz_assignment && a.quiz_id ? a.quiz_id : a.id, url: a.html_url, title: a.name },
        });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Matching: every typed word must appear; word-start and label matches rank higher.
  // "4a hw6" → "MATH 4A › … HW6"; spaces inside codes are optional ("math4a").
  // ---------------------------------------------------------------------------
  const norm = (s) => (s || '').toLowerCase();
  function search(q) {
    const all = entries();
    const here = /^\/courses\/(\d+)/.exec(location.pathname);
    const hereId = here ? here[1] : null;
    const tokens = norm(q).split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      // Empty query: courses, then upcoming work.
      const upcoming = all.filter((e) => e.kind === 'assignment' && e.due && e.due > new Date()).sort((a, b) => a.due - b.due).slice(0, 6);
      return [...all.filter((e) => e.kind === 'course' && e.weight), ...upcoming, ...all.filter((e) => e.kind === 'nav')];
    }
    const scored = [];
    for (const e of all) {
      const label = norm(e.label);
      const hay = label + ' ' + norm(e.sub) + ' ' + norm(e.kw);
      const squashed = hay.replace(/\s+/g, '');
      let score = 0;
      let ok = true;
      for (const tok of tokens) {
        const i = hay.indexOf(tok);
        if (i === -1) {
          if (squashed.includes(tok)) { score += 1; continue; }
          ok = false;
          break;
        }
        const wordStart = i === 0 || /[\s›·\-_/(]/.test(hay[i - 1]);
        score += (wordStart ? 3 : 1) + (label.includes(tok) ? 2 : 0);
      }
      if (!ok) continue;
      if (label === norm(q)) score += 6;
      score += e.weight || 0;
      if (hereId && String(e.courseId) === hereId) score += 2;
      scored.push({ e, score });
    }
    scored.sort((a, b) => b.score - a.score || a.e.label.length - b.e.label.length);
    return scored.slice(0, 40).map((x) => x.e);
  }

  // ---------------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------------
  const KIND = {
    en: { nav: 'Go', course: 'Course', page: 'Page', assignment: 'Task', style: 'Style' },
    zh: { nav: '前往', course: '课程', page: '页面', assignment: '作业', style: '风格' },
  };

  function refresh() {
    if (!open) return;
    results = search(input.value);
    sel = Math.min(sel, Math.max(0, results.length - 1));
    const list = root.querySelector('.results');
    const kindNames = KIND[SK.lang()] || KIND.en;
    list.replaceChildren(
      ...(results.length
        ? results.map((e, i) =>
            h('li', {
              class: 'result' + (i === sel ? ' sel' : ''), role: 'option', 'aria-selected': i === sel ? 'true' : 'false', id: 'sk-r' + i,
              onmousemove: () => { if (sel !== i) { sel = i; paintSel(); } },
              onclick: (ev) => go(e, ev.ctrlKey || ev.metaKey ? 'tab' : ev.shiftKey ? 'peek' : 'open'),
            },
            e.style ? SK.swatch(e.style)
              : e.courseId ? h('span', { class: 'dot', style: { background: SK.courseColor(data.colors, e.courseId) } }) : h('span', { class: 'dot' }),
            h('div', { class: 'label' }, h('b', null, e.label), e.sub ? h('small', null, e.sub) : null),
            h('span', { class: 'kind' }, kindNames[e.kind])))
        : [h('li', { class: 'none' }, data.courses ? t('noResults') : t('loading'))])
    );
  }
  function paintSel() {
    root.querySelectorAll('.result').forEach((el, i) => {
      el.classList.toggle('sel', i === sel);
      el.setAttribute('aria-selected', i === sel ? 'true' : 'false');
      if (i === sel) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function go(e, how) {
    if (!e) return;
    if (e.action) { hide(); e.action(); return; }
    if (how === 'peek' && e.peek && SK.peek && SK.on('peek')) { hide(); SK.peek(e.peek); return; }
    if (how === 'tab') { window.open(e.url, '_blank'); return; }
    hide();
    location.href = e.url;
  }

  function onKey(ev) {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); sel = Math.min(results.length - 1, sel + 1); paintSel(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); sel = Math.max(0, sel - 1); paintSel(); }
    else if (ev.key === 'Enter') { ev.preventDefault(); go(results[sel], ev.ctrlKey || ev.metaKey ? 'tab' : ev.shiftKey ? 'peek' : 'open'); }
    else if (ev.key === 'Escape') { ev.preventDefault(); hide(); }
  }

  async function show() {
    if (open) { input.select(); return; }
    if (SK.closePeek) SK.closePeek();
    root = await SK.mount('sk-palette', (host) => document.body.append(host));
    open = true;
    lastFocus = document.activeElement;
    sel = 0;
    input = h('input', {
      type: 'text', placeholder: t('searchPlaceholder'), 'aria-label': t('search'), role: 'combobox',
      'aria-expanded': 'true', autocomplete: 'off', spellcheck: 'false',
      oninput: () => { sel = 0; refresh(); }, onkeydown: onKey,
    });
    const keep = [...root.querySelectorAll('style')];
    root.replaceChildren(...keep,
      h('div', { class: 'scrim', onclick: hide }),
      h('div', { class: 'palette-wrap', onclick: (e) => { if (e.target === e.currentTarget) hide(); } },
        h('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('search') },
          h('div', { class: 'q' }, SK.icon('search'), h('slot', { name: 'q' })),
          h('ul', { class: 'results', id: 'sk-results', role: 'listbox' }),
          h('div', { class: 'hint' },
            h('span', null, t('hintNav')), h('span', null, t('hintOpen')), h('span', null, t('hintPeek')), h('span', null, t('hintNewTab'))))));
    // The input lives in the light DOM (slotted into our shadow UI) so Canvas and other extensions
    // see a real text field as document.activeElement and don't treat keystrokes as shortcuts.
    input.slot = 'q';
    input.className = 'sk-slotted-input';
    root.host.append(input);
    input.focus();
    warm(false);
    refresh();
  }
  function hide() {
    if (!open) return;
    open = false;
    input.remove();
    root.replaceChildren(...root.querySelectorAll('style'));
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  SK.openPalette = show;

  function editable(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'IFRAME';
  }

  // Add a "Search" entry to Canvas's left navigation, cloned from an existing item so it matches.
  function addNavButton() {
    const menu = document.getElementById('menu');
    if (!menu || document.getElementById('sk-nav-search')) return;
    const model = menu.querySelector('li.ic-app-header__menu-list-item');
    if (!model) return;
    const li = model.cloneNode(true);
    li.id = 'sk-nav-search';
    li.classList.remove('ic-app-header__menu-list-item--active');
    const a = li.querySelector('a');
    a.removeAttribute('id');
    a.setAttribute('href', '#');
    a.removeAttribute('aria-current');
    a.setAttribute('role', 'button');
    a.addEventListener('click', (e) => { e.preventDefault(); show(); });
    const iconBox = a.querySelector('.menu-item-icon-container');
    if (iconBox) {
      const svg = SK.icon('search');
      svg.setAttribute('class', 'ic-icon-svg menu-item__icon');
      svg.style.width = '26px';
      svg.style.height = '26px';
      iconBox.replaceChildren(svg);
    }
    const text = a.querySelector('.menu-item__text');
    if (text) text.replaceChildren(document.createTextNode(t('search')), h('kbd', null, /Mac/.test(navigator.platform) ? '⌘K' : 'Ctrl K'));
    menu.prepend(li);
  }

  SK.start(() => {
    if (!SK.on('palette')) return;
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
        if (editable(document.activeElement) && !open) return; // leave Ctrl+K alone in editors (insert link)
        e.preventDefault();
        e.stopPropagation();
        show();
      }
    }, true);
    addNavButton();
    // Warm the index when the browser is idle so the first Ctrl+K is instant.
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
    idle(() => warm(false), { timeout: 5000 });
  });
})();
