// sketchLMS Modules toolbar: filter items as you type, jump between modules,
// and (when the course tracks completion) hide finished items / go to the next unfinished one.
(() => {
  'use strict';
  const { h, t } = SK;

  const courseId = () => (/^\/courses\/(\d+)(\/modules)?\/?$/.exec(location.pathname) || [])[1];
  const moduleName = (m) => m.getAttribute('aria-label') || (m.querySelector('.ig-header .name') || {}).textContent || '';
  const itemText = (li) => ((li.querySelector('.item_name') || li).textContent || '').replace(/\s+/g, ' ');

  function applyFilter(q, countEl) {
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    const html = document.documentElement;
    html.classList.toggle('sk-filtering', tokens.length > 0);
    let shown = 0;
    for (const m of document.querySelectorAll('#context_modules .context_module')) {
      const modMatch = tokens.length && tokens.every((tok) => moduleName(m).toLowerCase().includes(tok));
      let any = false;
      for (const li of m.querySelectorAll('.context_module_item')) {
        const match = !tokens.length || modMatch || tokens.every((tok) => itemText(li).toLowerCase().includes(tok));
        li.classList.toggle('sk-hide', !match);
        if (match) { any = true; if (tokens.length) shown++; }
      }
      m.classList.toggle('sk-hide', tokens.length > 0 && !any && !modMatch);
    }
    countEl.textContent = tokens.length ? t('matches', { n: shown }) : '';
  }

  function latestModule(mods) {
    // The newest module students can see is usually "this week".
    for (let i = mods.length - 1; i >= 0; i--) {
      const m = mods[i];
      if (!m.classList.contains('locked') && m.querySelector('.context_module_item')) return m;
    }
    return null;
  }

  async function completion(cid) {
    try {
      const mods = await SK.get(`/api/v1/courses/${cid}/modules?include[]=items&per_page=50`);
      const req = [];
      for (const m of mods || []) for (const it of m.items || []) if (it.completion_requirement) req.push(it);
      return req;
    } catch (_) { return []; }
  }

  SK.start(async () => {
    if (!SK.on('modules')) return;
    const cid = courseId();
    const container = document.getElementById('context_modules');
    if (!cid || !container) return;
    const mods = [...container.querySelectorAll('.context_module')].filter((m) => m.id !== 'context_module_blank');
    if (!mods.length) return;

    const root = await SK.mount('sk-modbar', (host) => container.parentElement.insertBefore(host, container));
    const count = h('span', { class: 'count' });
    let timer = null;
    const input = h('input', {
      type: 'search', placeholder: t('filterItems'), 'aria-label': t('filterItems'),
      oninput: () => { clearTimeout(timer); timer = setTimeout(() => applyFilter(input.value, count), 60); },
      onkeydown: (e) => { if (e.key === 'Escape') { input.value = ''; applyFilter('', count); } },
    });

    const latest = latestModule(mods);
    const jump = (m) => {
      m.classList.remove('collapsed_module');
      const content = m.querySelector('.content');
      if (content && getComputedStyle(content).display === 'none') {
        const toggle = m.querySelector('.expand_module_link');
        if (toggle) toggle.click();
      }
      m.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const chips = h('div', { class: 'mod-jump', role: 'navigation', 'aria-label': t('modulesJump') },
      latest ? h('button', { class: 'chip latest', onclick: () => jump(latest) }, '⤓ ' + t('jumpLatest') + ': ' + moduleName(latest)) : null,
      mods.map((m) => h('button', { class: 'chip', onclick: () => jump(m) }, moduleName(m))));

    // Light-DOM input slotted into the shadow UI, so keyboard shortcuts know you're typing.
    input.slot = 'q';
    input.className = 'sk-slotted-input';
    root.host.append(input);
    const tools = h('div', { class: 'mod-bar' }, h('slot', { name: 'q' }), count, chips);
    root.append(tools);

    // Completion tools only make sense when the course tracks completion.
    const req = await completion(cid);
    if (req.length) {
      const doneIds = new Set(req.filter((it) => it.completion_requirement.completed).map((it) => String(it.id)));
      for (const it of req) {
        const li = document.getElementById('context_module_item_' + it.id);
        if (li) li.classList.toggle('sk-done', doneIds.has(String(it.id)));
      }
      const hideBtn = h('button', {
        class: 'chip', 'aria-pressed': 'false',
        onclick: () => {
          const on = document.documentElement.classList.toggle('sk-hide-done');
          hideBtn.setAttribute('aria-pressed', String(on));
          hideBtn.textContent = (on ? '✓ ' : '') + t('hideDone');
        },
      }, t('hideDone'));
      const nextBtn = h('button', {
        class: 'chip latest',
        onclick: () => {
          const next = req.find((it) => !doneIds.has(String(it.id)));
          const li = next && document.getElementById('context_module_item_' + next.id);
          if (!li) return;
          const m = li.closest('.context_module');
          if (m) jump(m);
          setTimeout(() => {
            li.scrollIntoView({ behavior: 'smooth', block: 'center' });
            li.classList.add('sk-flash');
            setTimeout(() => li.classList.remove('sk-flash'), 1600);
          }, 300);
        },
      }, t('nextUndone') + ' →');
      tools.insertBefore(h('span', { style: { display: 'contents' } }, nextBtn, hideBtn), chips);
    }
  });
})();
