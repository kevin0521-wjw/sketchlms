// sketchLMS Quick look: a side drawer showing an assignment / quiz / announcement / discussion
// (description, due date, score, comments) without leaving the current page.
(() => {
  'use strict';
  const { h, t } = SK;

  let root = null;
  let current = null; // { spec, data, lastFocus }

  // Canvas already sanitises rich content; we additionally drop inline handlers and javascript: URLs.
  function richContent(html) {
    if (!html || !String(html).replace(/<[^>]*>/g, '').trim() && !/<(img|iframe|video|a)/i.test(html)) {
      return h('div', { class: 'empty', style: { padding: 0 } }, t('noDescription'));
    }
    const tpl = document.createElement('template');
    tpl.innerHTML = html || '';
    tpl.content.querySelectorAll('script, style, link, meta, base').forEach((n) => n.remove());
    tpl.content.querySelectorAll('*').forEach((el) => {
      for (const a of [...el.attributes]) {
        if (/^on/i.test(a.name) || (/^(href|src|action|formaction)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) {
          el.removeAttribute(a.name);
        }
      }
    });
    tpl.content.querySelectorAll('img').forEach((img) => img.setAttribute('loading', 'lazy'));
    return h('div', { class: 'rich' }, tpl.content);
  }

  const fact = (label, value) => (value == null || value === '' ? null : h('div', { class: 'fact' }, h('b', null, label), h('span', null, value)));

  function close() {
    if (!current) return;
    const focus = current.lastFocus;
    current = null;
    root && root.replaceChildren(...root.querySelectorAll('style'));
    document.removeEventListener('keydown', onKey, true);
    if (focus && focus.focus) focus.focus();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  }

  function statusPill(sub, assignment) {
    if (!sub) return null;
    if (sub.excused) return h('span', { class: 'pill' }, t('excused'));
    if (sub.missing) return h('span', { class: 'pill bad' }, t('missing'));
    if (sub.workflow_state === 'graded' && sub.score != null) return h('span', { class: 'pill ok' }, SK.icon('check'), t('graded'));
    if (sub.submitted_at) return h('span', { class: 'pill ok' }, SK.icon('check'), sub.late ? t('late') : t('submitted'));
    if (assignment && assignment.due_at && new Date(assignment.due_at) < new Date()) return h('span', { class: 'pill warn' }, t('overdue'));
    return null;
  }

  function view() {
    if (!current) return;
    const { spec, data } = current;
    const course = (data.courses || []).find((c) => String(c.id) === String(spec.courseId));
    const crumb = h('div', { class: 'crumb' },
      h('span', { class: 'dot', style: { background: SK.courseColor(data.colors, spec.courseId) } }),
      course ? SK.shortCode(course) : '');

    let title = spec.title || '';
    let facts = [];
    let body = [h('div', { class: 'skeleton' }), h('div', { class: 'skeleton', style: { width: '70%' } }), h('div', { class: 'skeleton', style: { width: '80%' } })];
    let pill = null;

    if (data.error) body = [h('div', { class: 'empty' }, t('loadError'))];

    if (spec.type === 'assignment' && data.item) {
      const a = data.item;
      const s = data.sub;
      title = a.name;
      pill = statusPill(s, a);
      const scoreText = s && s.score != null && s.workflow_state === 'graded'
        ? `${+s.score.toFixed(2)} / ${a.points_possible}` + (a.points_possible ? ` (${Math.round((100 * s.score) / a.points_possible)}%)` : '')
        : null;
      facts = [
        fact(t('due'), a.due_at ? SK.fmtWhen(new Date(a.due_at)) : t('noDue')),
        fact(t('pointsLabel'), a.points_possible),
        fact(t('score'), scoreText),
        a.allowed_attempts > 0 ? fact(t('attempts'), `${(s && s.attempt) || 0} / ${a.allowed_attempts}`) : null,
      ];
      body = [richContent(a.description)];
      const comments = (s && s.submission_comments) || [];
      if (comments.length) {
        body.push(h('div', { class: 'comments' }, h('h3', null, t('comments')),
          comments.map((c) => h('div', { class: 'comment' },
            h('div', { class: 'who' }, `${c.author_name} · ${SK.ago(new Date(c.created_at))}`),
            h('div', null, c.comment)))));
      }
    } else if (spec.type === 'quiz' && data.item) {
      const q = data.item;
      title = q.title;
      facts = [
        fact(t('due'), q.due_at ? SK.fmtWhen(new Date(q.due_at)) : t('noDue')),
        fact(t('pointsLabel'), q.points_possible),
        q.time_limit ? fact(t('timeLimit'), t('minutes', { n: q.time_limit })) : null,
        q.allowed_attempts ? fact(t('attempts'), q.allowed_attempts < 0 ? '∞' : q.allowed_attempts) : null,
      ];
      body = [richContent(q.description)];
    } else if ((spec.type === 'announcement' || spec.type === 'discussion_topic') && data.item) {
      const d = data.item;
      title = d.title;
      const author = (d.author && d.author.display_name) || d.user_name;
      facts = [
        author ? fact(SK.lang() === 'zh' ? '发布者' : 'Author', author) : null,
        d.posted_at ? fact(SK.lang() === 'zh' ? '时间' : 'Posted', SK.fmtWhen(new Date(d.posted_at))) : null,
        d.assignment && d.assignment.due_at ? fact(t('due'), SK.fmtWhen(new Date(d.assignment.due_at))) : null,
      ];
      body = [richContent(d.message)];
    }

    const closeBtn = h('button', { class: 'icon-btn', title: t('close'), 'aria-label': t('close'), onclick: close }, SK.icon('x'));
    const drawer = h('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'drawer-h' },
        h('div', { class: 'titles' }, crumb, h('h2', null, title)),
        pill, closeBtn),
      facts.filter(Boolean).length ? h('div', { class: 'facts' }, facts) : null,
      h('div', { class: 'drawer-body' }, body),
      h('div', { class: 'drawer-f' },
        h('a', { class: 'btn primary', href: spec.url }, t('openFull'), SK.icon('chevron')),
        h('button', { class: 'btn', onclick: close }, t('close'))));

    const scrim = h('div', { class: 'scrim', onclick: close });
    const keep = [...root.querySelectorAll('style')];
    const hadDrawer = !!root.querySelector('.drawer');
    if (hadDrawer) drawer.style.animation = 'none';
    if (hadDrawer) scrim.style.animation = 'none';
    root.replaceChildren(...keep, scrim, drawer);
    if (!hadDrawer) closeBtn.focus();
  }

  function markRead(spec, topic) {
    if (spec.type !== 'announcement' && spec.type !== 'discussion_topic') return;
    if (!topic || topic.read_state !== 'unread') return;
    fetch(`/api/v1/courses/${spec.courseId}/discussion_topics/${spec.id}/read`, {
      method: 'PUT', credentials: 'same-origin', headers: { 'X-CSRF-Token': SK.csrf(), Accept: 'application/json' },
    }).then((r) => { if (r.ok && spec.onRead) spec.onRead(); }).catch(() => {});
  }

  SK.peek = async (spec) => {
    root = await SK.mount('sk-peek', (host) => document.body.append(host));
    if (!current) document.addEventListener('keydown', onKey, true);
    const token = {};
    current = { spec, data: {}, lastFocus: document.activeElement, token };
    const set = (patch) => {
      if (!current || current.token !== token) return;
      Object.assign(current.data, patch);
      view();
    };
    view();

    SK.swr(SK.COURSES_PATH, (d) => set({ courses: d }));
    SK.swr(SK.COLORS_PATH, (d) => set({ colors: d }));
    const c = spec.courseId;
    const fail = () => set({ error: true });
    if (spec.type === 'assignment') {
      SK.swr(`/api/v1/courses/${c}/assignments/${spec.id}`, (d) => set({ item: d })).catch(fail);
      SK.swr(`/api/v1/courses/${c}/assignments/${spec.id}/submissions/self?include[]=submission_comments`, (d) => set({ sub: d })).catch(() => {});
    } else if (spec.type === 'quiz') {
      SK.swr(`/api/v1/courses/${c}/quizzes/${spec.id}`, (d) => set({ item: d })).catch(fail);
    } else {
      SK.swr(`/api/v1/courses/${c}/discussion_topics/${spec.id}`, (d, info) => {
        set({ item: d });
        if (info.fresh) markRead(spec, d);
      }).catch(fail);
    }
  };
  SK.closePeek = close;
})();
