// sketchLMS Home: replaces Canvas's card dashboard with one screen that answers
// "what's due, how am I doing, what's new" without clicking into each course.
(() => {
  'use strict';
  const { h, t } = SK;

  const isDashboard = () => location.pathname === '/' && document.getElementById('dashboard');
  const DAY = 864e5;

  const state = { courses: null, colors: null, planner: null, me: null, subs: {}, showCanvas: false };
  let root = null;
  let scheduled = false;
  const render = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; draw(); });
  };

  // ---------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------
  function ymd(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function load() {
    const today = new Date();
    const start = ymd(new Date(+today - 14 * DAY));
    const end = ymd(new Date(+today + 29 * DAY));
    SK.swr(SK.COURSES_PATH, (d) => { state.courses = d; render(); loadGrades(); });
    SK.swr(SK.COLORS_PATH, (d) => { state.colors = d; render(); });
    SK.swr('/api/v1/users/self', (d) => { state.me = d; render(); });
    SK.swr(`/api/v1/planner/items?start_date=${start}&end_date=${end}&per_page=100`, (d) => { state.planner = d; render(); });
  }
  const gradesRequested = new Set();
  function loadGrades() {
    for (const c of (state.courses || []).filter(SK.isAcademic)) {
      if (gradesRequested.has(c.id)) continue;
      gradesRequested.add(c.id);
      SK.swr(
        `/api/v1/courses/${c.id}/students/submissions?student_ids[]=self&include[]=assignment&order=graded_at&order_direction=descending&per_page=6`,
        (d) => { state.subs[c.id] = d; render(); },
        { maxPages: 1 }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Derived views
  // ---------------------------------------------------------------------------
  const courseById = (id) => (state.courses || []).find((c) => String(c.id) === String(id));
  const color = (id) => SK.courseColor(state.colors, id);
  const codeOf = (id, fallback) => { const c = courseById(id); return c ? SK.shortCode(c) : fallback || ''; };

  const NOT_DUE_TYPES = new Set(['announcement', 'calendar_event', 'assessment_request']);
  function dueItems() {
    const now = Date.now();
    const hidden = SK.settings.hiddenDue || {};
    return (state.planner || [])
      .filter((p) => !NOT_DUE_TYPES.has(p.plannable_type))
      .map((p) => {
        const pl = p.plannable || {};
        const due = new Date(pl.due_at || pl.todo_date || p.plannable_date);
        const s = p.submissions || {};
        const done = !!(s.submitted || s.graded || s.excused || (p.planner_override && p.planner_override.marked_complete));
        return {
          key: p.plannable_type + ':' + p.plannable_id,
          type: p.plannable_type, id: p.plannable_id, courseId: p.course_id,
          title: pl.title || pl.name || '', url: p.html_url, pts: pl.points_possible,
          due, s, done, overdue: !done && +due < now,
          courseName: p.context_name,
        };
      })
      .filter((x) => !hidden[x.key])
      .filter((x) => (x.overdue ? x.s.missing || now - x.due < 7 * DAY : +x.due >= now))
      .sort((a, b) => a.due - b.due);
  }

  function groupKey(x) {
    if (x.overdue) return 'overdue';
    const d = SK.dayDiff(x.due);
    return d >= 7 ? 'later' : 'd' + d;
  }
  function groupLabel(key, sample) {
    if (key === 'overdue') return t('overdue');
    if (key === 'later') return t('later');
    return SK.fmtDay(sample.due);
  }

  function status(x) {
    if (x.s.excused) return h('span', { class: 'pill' }, t('excused'));
    if (x.s.graded) return h('span', { class: 'pill ok' }, SK.icon('check'), t('graded'));
    if (x.s.submitted) return h('span', { class: 'pill ok' }, SK.icon('check'), x.s.late ? t('late') : t('submitted'));
    if (x.done) return h('span', { class: 'pill ok' }, SK.icon('check'));
    if (x.overdue) return h('span', { class: 'pill bad' }, t('missing'));
    const left = x.due - Date.now();
    if (left < DAY) return h('span', { class: 'pill warn' }, t('left', { n: SK.fmtLeft(left) }));
    if (left < 2 * DAY) return h('span', { class: 'pill accent' }, t('left', { n: SK.fmtLeft(left) }));
    return null;
  }

  const PEEKABLE = new Set(['assignment', 'quiz', 'discussion_topic', 'announcement']);
  function peekButton(spec) {
    if (!SK.on('peek') || !SK.peek || !PEEKABLE.has(spec.type)) return null;
    return h('button', {
      class: 'icon-btn', title: t('peek'), 'aria-label': t('peek'),
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); SK.peek(spec); },
    }, SK.icon('eye'));
  }
  // Plain click on announcements / grades opens the quick look; modified clicks keep normal link behaviour.
  function peekOnClick(spec) {
    return (e) => {
      if (!SK.on('peek') || !SK.peek || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      SK.peek(spec);
    };
  }

  // ---------------------------------------------------------------------------
  // Sections
  // ---------------------------------------------------------------------------
  function hello() {
    const hr = new Date().getHours();
    const greet = hr < 12 ? t('morning') : hr < 18 ? t('afternoon') : t('evening');
    const first = state.me ? (state.me.short_name || state.me.name || '').split(/\s+/)[0] : '';
    const items = state.planner ? dueItems() : [];
    const week = items.filter((x) => !x.done && !x.overdue && x.due - Date.now() < 7 * DAY).length;
    const overdue = items.filter((x) => x.overdue).length;
    const unread = (state.planner || []).filter((p) => p.plannable_type === 'announcement' && p.plannable.read_state === 'unread').length;
    return h('header', { class: 'hello' },
      h('div', null,
        h('h1', null, greet + (first ? (SK.lang() === 'zh' ? '，' : ', ') + first : '')),
        h('div', { class: 'date' }, new Date().toLocaleDateString(SK.locale(), { weekday: 'long', month: 'long', day: 'numeric' }))),
      h('div', { class: 'tools' },
        state.planner && h('div', { class: 'summary' },
          overdue ? h('span', { class: 'pill bad' }, t('missingSummary', { n: overdue })) : null,
          h('span', { class: 'pill ' + (week ? 'accent' : 'ok') }, t('dueSummary', { n: week })),
          unread ? h('span', { class: 'pill' }, t('annSummary', { n: unread })) : null),
        SK.styleMenu()));
  }

  function dueCard() {
    const card = h('section', { class: 'card', 'aria-label': t('comingUp') },
      h('div', { class: 'card-h' }, h('h2', null, t('comingUp'))));
    if (!state.planner) return card.append(...skeleton(5)), card;
    const items = dueItems();
    if (!items.length) return card.append(h('div', { class: 'empty' }, t('nothingDue'))), card;

    const groups = new Map();
    for (const x of items) {
      const k = groupKey(x);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(x);
    }
    // overdue first, then chronological (Map keeps insertion order of the sorted list)
    const keys = [...groups.keys()].sort((a, b) => (a === 'overdue' ? -1 : b === 'overdue' ? 1 : 0));
    for (const k of keys) {
      const list = groups.get(k);
      card.append(
        h('div', { class: 'group-h' + (k === 'overdue' ? ' bad' : '') }, groupLabel(k, list[0]), h('span', { class: 'count' }, list.length)),
        h('ul', { class: 'rows' }, list.map(dueRow))
      );
    }
    return card;
  }

  function dueRow(x) {
    const time = k => (k === 'later' || k === 'overdue' ? SK.fmtWhen(x.due) : SK.fmtTime(x.due));
    const code = codeOf(x.courseId, x.courseName);
    return h('li', { class: 'row' + (x.done ? ' done' : '') },
      h('span', { class: 'bar', style: { background: color(x.courseId) } }),
      h('div', { class: 'main' },
        h('a', { class: 'title', href: x.url, title: x.title }, x.title),
        h('div', { class: 'meta' },
          h('span', { class: 'code' }, code),
          h('span', { class: 'time' }, time(groupKey(x))),
          x.pts ? h('span', null, x.pts + ' ' + t('points')) : null)),
      h('div', { class: 'actions' },
        peekButton({ type: x.type, courseId: x.courseId, id: x.id, url: x.url, title: x.title }),
        x.overdue ? h('button', {
          class: 'icon-btn', title: t('dismiss'), 'aria-label': t('dismiss'),
          onclick: (e) => {
            e.preventDefault(); e.stopPropagation();
            SK.save({ hiddenDue: { ...SK.settings.hiddenDue, [x.key]: Date.now() } });
            render();
          },
        }, SK.icon('x')) : null),
      h('div', { class: 'right' }, status(x)));
  }

  function coursesCard() {
    const card = h('section', { class: 'card', 'aria-label': t('courses') },
      h('div', { class: 'card-h' }, h('h2', null, t('courses'))));
    if (!state.courses) return card.append(...skeleton(3)), card;
    const academic = state.courses.filter(SK.isAcademic).sort((a, b) => SK.shortCode(a).localeCompare(SK.shortCode(b)));
    const other = state.courses.filter((c) => !SK.isAcademic(c));
    card.append(h('div', { class: 'courses' }, academic.map((c) => courseRow(c, true))));
    if (other.length) {
      card.append(h('details', { class: 'other' },
        h('summary', null, `${t('other')} (${other.length})`),
        h('div', { class: 'courses' }, other.map((c) => courseRow(c, false)))));
    }
    return card;
  }

  function courseRow(c, full) {
    const score = SK.courseScore(c);
    const tabs = SK.shortcutTabs(c);
    const landingTabs = (c.tabs || []).filter((tb) => tb.type !== 'external' && tb.id !== 'people' && !/notebook/i.test(tb.id));
    const current = SK.settings.landing[c.id] || 'home';
    const landingMenu = SK.menuButton({
      label: t('opensTo'), title: t('opensTo'),
      items: landingTabs.map((tb) => ({
        label: SK.tabLabel(tb),
        checked: current === tb.id,
        onSelect: () => {
          const landing = { ...SK.settings.landing };
          if (tb.id === 'home') delete landing[c.id]; else landing[c.id] = tb.id;
          SK.save({ landing });
          render();
          SK.toast(t('landingSet', { course: SK.shortCode(c), tab: SK.tabLabel(tb) }));
        },
      })),
    });
    return h('div', { class: 'course' },
      h('div', { class: 'course-top' },
        h('span', { class: 'dot', style: { background: color(c.id) } }),
        h('div', { class: 'course-name' },
          h('a', { href: SK.landingUrl(c) }, full ? SK.shortCode(c) : c.name),
          full ? h('small', { title: c.name }, c.name) : null,
          full && current !== 'home' ? h('small', { class: 'lands' }, t('opensTo') + ' → ' + SK.tabLabel(landingTabs.find((tb) => tb.id === current) || { id: current })) : null),
        full && score != null ? h('div', { class: 'score' }, score.toFixed(1), h('small', null, '%')) : null,
        full ? landingMenu : null),
      full && tabs.length ? h('div', { class: 'chips' },
        tabs.map((tb) => h('a', { class: 'chip' + (tb.type === 'external' ? ' ext' : ''), href: tb.html_url }, SK.tabLabel(tb)))) : null);
  }

  function announcementsCard() {
    const card = h('section', { class: 'card', 'aria-label': t('announcements') },
      h('div', { class: 'card-h' }, h('h2', null, t('announcements'))));
    if (!state.planner) return card.append(...skeleton(3)), card;
    const anns = state.planner
      .filter((p) => p.plannable_type === 'announcement')
      .sort((a, b) => new Date(b.plannable_date) - new Date(a.plannable_date))
      .slice(0, 6);
    if (!anns.length) return card.append(h('div', { class: 'empty' }, t('noAnnouncements'))), card;
    card.append(h('ul', { class: 'list' }, anns.map((p) => {
      const unread = p.plannable.read_state === 'unread';
      const spec = { type: 'announcement', courseId: p.course_id, id: p.plannable_id, url: p.html_url, title: p.plannable.title,
                     onRead: () => { p.plannable.read_state = 'read'; render(); } };
      return h('li', { class: 'item' + (unread ? '' : ' read') },
        h('span', { class: 'unread' + (unread ? '' : ' no') }),
        h('div', { style: { minWidth: 0 } },
          h('a', { class: 'title', href: p.html_url, title: p.plannable.title, onclick: peekOnClick(spec) }, p.plannable.title),
          h('div', { class: 'meta' }, codeOf(p.course_id, p.context_name) + ' · ' + SK.ago(new Date(p.plannable_date)))),
        null);
    })));
    return card;
  }

  function gradesCard() {
    const card = h('section', { class: 'card', 'aria-label': t('recentGrades') },
      h('div', { class: 'card-h' }, h('h2', null, t('recentGrades'))));
    const lists = Object.entries(state.subs);
    if (!state.courses || !lists.length) return card.append(...skeleton(3)), card;
    const subs = lists
      .flatMap(([cid, arr]) => (arr || []).map((s) => ({ ...s, courseId: cid })))
      .filter((s) => s.graded_at && s.workflow_state === 'graded' && s.score != null && s.assignment)
      .sort((a, b) => new Date(b.graded_at) - new Date(a.graded_at))
      .slice(0, 6);
    if (!subs.length) return card.append(h('div', { class: 'empty' }, t('noGrades'))), card;
    card.append(h('ul', { class: 'list' }, subs.map((s) => {
      const a = s.assignment;
      const pct = a.points_possible ? Math.round((100 * s.score) / a.points_possible) : null;
      const spec = { type: 'assignment', courseId: s.courseId, id: a.id, url: a.html_url, title: a.name };
      return h('li', { class: 'item' },
        h('span', { class: 'dot', style: { background: color(s.courseId) } }),
        h('div', { style: { minWidth: 0 } },
          h('a', { class: 'title', href: a.html_url, title: a.name, onclick: peekOnClick(spec) }, a.name),
          h('div', { class: 'meta' }, codeOf(s.courseId) + ' · ' + SK.ago(new Date(s.graded_at)))),
        h('div', { class: 'grade-val' },
          a.points_possible ? `${+s.score.toFixed(2)}/${a.points_possible}` : s.grade,
          pct != null ? h('small', null, pct + '%') : null));
    })));
    return card;
  }

  const skeleton = (n) => Array.from({ length: n }, (_, i) => h('div', { class: 'skeleton', style: { width: 90 - i * 12 + '%' } }));

  // ---------------------------------------------------------------------------
  // Mount
  // ---------------------------------------------------------------------------
  function draw() {
    if (!root) return;
    const home = h('div', { class: 'home' },
      hello(),
      h('div', { class: 'grid' },
        h('div', { class: 'col' }, dueCard()),
        h('div', { class: 'col' }, coursesCard(), announcementsCard(), gradesCard())),
      h('div', { class: 'foot' },
        h('button', {
          class: 'link-btn',
          onclick: () => {
            state.showCanvas = !state.showCanvas;
            document.documentElement.classList.toggle('sk-home-on', !state.showCanvas);
            draw();
          },
        }, state.showCanvas ? t('hideCanvas') : t('showCanvas'))));
    const old = root.querySelector('.home');
    if (old) old.replaceWith(home); else root.append(home);
  }

  // Hide Canvas's dashboard before it paints (we're at document_start); undone below if the home is off.
  if (location.pathname === '/') document.documentElement.classList.add('sk-home-on');

  SK.start(async () => {
    if (!SK.on('home') || !isDashboard()) {
      document.documentElement.classList.remove('sk-home-on');
      return;
    }
    document.documentElement.classList.add('sk-home-on');
    root = await SK.mount('sk-home', (host) => document.getElementById('dashboard').prepend(host));
    draw();
    load();
  });
})();
