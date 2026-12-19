/* The Gambardella File — public edition interactions. */
(() => {
  'use strict';

  const DATA = window.CASE_DATA || {};
  const sources = new Map((DATA.sources || []).map(s => [s.code, s]));
  const sections = new Map((DATA.sections || []).map(s => [s.id, s]));
  const nodes = new Map((DATA.nodes || []).map(n => [n.id, n]));
  const eventIndex = new Map((DATA.events || []).map(e => [e.id, e]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

  function gradeClass(grade) {
    const g = String(grade || '').toLowerCase();
    if (g.includes('defence')) return 'g-defence';
    if (g.includes('unverified')) return 'g-unverified';
    if (g.includes('official') || g.includes('charge')) return 'g-official';
    if (g.includes('party') || g.includes('self-authored')) return 'g-party';
    if (g.includes('media') || g.includes('public') || g.includes('platform')) return 'g-media';
    if (g.includes('documented') || g.includes('finding')) return 'g-documented';
    return '';
  }

  // ── Drawer ─────────────────────────────────────────────────────────────
  const drawer = $('#evidence-drawer');
  const scrim = $('#drawer-scrim');
  if (drawer && scrim) {
    const drawerBody = $('.drawer-body', drawer);
    const drawerKicker = $('.drawer-kicker', drawer);
    const drawerTitle = $('#drawer-title', drawer);
    const closeBtn = $('.drawer-close', drawer);
    let lastFocus = null;

    const background = () => $$('header.site-header, main, footer.site-footer');

    function setBackgroundInert(on) {
      background().forEach(el => { el.inert = on; });
    }

    function showDrawer(kicker, title, html) {
      if (!lastFocus || !drawer.classList.contains('open')) lastFocus = document.activeElement;
      drawerKicker.textContent = kicker;
      drawerTitle.innerHTML = title;
      drawerBody.innerHTML = html;
      drawerBody.scrollTop = 0;
      drawer.classList.add('open');
      drawer.inert = false;
      drawer.setAttribute('aria-hidden', 'false');
      scrim.classList.add('open');
      scrim.setAttribute('aria-hidden', 'false');
      document.body.classList.add('body-lock');
      setBackgroundInert(true);
      closeBtn.focus();
    }

    function closeDrawer() {
      if (!drawer.classList.contains('open')) return;
      drawer.classList.remove('open');
      drawer.inert = true;
      drawer.setAttribute('aria-hidden', 'true');
      scrim.classList.remove('open');
      scrim.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('body-lock');
      setBackgroundInert(false);
      if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus({ preventScroll: true });
      lastFocus = null;
    }

    function focusables() {
      return $$('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', drawer)
        .filter(el => el.offsetParent !== null);
    }

    closeBtn.addEventListener('click', closeDrawer);
    scrim.addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (event) => {
      if (!drawer.classList.contains('open')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDrawer();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    function sectionLinks(sectionIds) {
      const list = (sectionIds || []).map(id => sections.get(id)).filter(Boolean);
      if (!list.length) {
        return '<p class="section-note">This source is not cited in a numbered narrative section. It appears in the source register and supports the broader record.</p>';
      }
      return '<div class="section-links">' + list.map(s =>
        `<a class="section-link" target="_blank" rel="noopener" href="report.pdf#page=${s.page}">${esc(s.short || s.label)}<span class="pg">p. ${s.page}</span></a>`
      ).join('') + '</div>';
    }

    window.openSource = function openSource(code) {
      const s = sources.get(code);
      if (!s) return;
      const driveLink = s.driveUrl
        ? `<a class="drawer-link" target="_blank" rel="noopener" href="${esc(s.driveUrl)}">Open ${esc(s.driveLabel || 'Google Drive')} file ↗</a>`
        : `<p class="section-note">No Drive file is linked for this source.</p>`;
      const html = `
        <div class="drawer-section">
          <span class="drawer-label">${esc(s.grade)} · ${esc(s.availability || 'Source')}</span>
          <div class="drawer-title">${esc(s.title)}</div>
          <div class="drawer-sub">${esc(s.date || '')}${s.kind ? ' · ' + esc(s.kind) : ''}</div>
          <div class="drawer-tags"><span class="tag ${gradeClass(s.grade)}">${esc(s.grade)}</span></div>
        </div>
        <div class="drawer-section">
          <span class="drawer-label">What it establishes</span>
          <p>${esc(s.use)}</p>
        </div>
        <div class="drawer-section">
          <span class="drawer-label">Corroborates these report sections</span>
          ${sectionLinks(s.sections)}
        </div>
        <div class="drawer-section">
          <span class="drawer-label">Availability</span>
          <p class="section-note">${esc(s.availability || 'Source')}.</p>
          ${driveLink}
        </div>`;
      showDrawer(`Evidence · ${s.code}`, esc(`Source ${s.code}`), html);
    };

    window.openNode = function openNode(id) {
      const n = nodes.get(id);
      if (!n) return;
      const chips = (n.sources || []).map(code => `<button class="chip" type="button" data-source="${esc(code)}">${esc(code)}</button>`).join('');
      const sec = sections.get(n.section);
      const report = sec ? `<a class="drawer-link" target="_blank" rel="noopener" href="report.pdf#page=${sec.page}">Read the section in the report ↗</a>` : '';
      const html = `
        <div class="drawer-section">
          <span class="drawer-label">${esc(n.role || 'Case board')}</span>
          <div class="drawer-title">${esc(n.label)}</div>
        </div>
        <div class="drawer-section">
          <span class="drawer-label">What the record says</span>
          <p>${esc(n.desc)}</p>
          ${report}
        </div>
        <div class="drawer-section">
          <span class="drawer-label">Linked evidence</span>
          <div class="chips">${chips}</div>
          <p class="section-note" style="margin-top:12px">Open any source for its grade, date, what it establishes and the report sections it corroborates.</p>
        </div>`;
      showDrawer('Case board node', esc(n.label), html);
    };

    window.openEvent = function openEvent(id) {
      const e = eventIndex.get(id);
      if (!e) return;
      const chips = (e.sources || []).map(code => `<button class="chip" type="button" data-source="${esc(code)}">${esc(code)}</button>`).join('');
      const sec = sections.get(e.section);
      const thread = (DATA.threads || []).find(t => t.id === e.thread);
      const report = sec ? `<a class="drawer-link" target="_blank" rel="noopener" href="report.pdf#page=${sec.page}">Read report section ${esc(sec.label.split(' ')[0])} ↗</a>` : '';
      const html = `
        <div class="drawer-section">
          <span class="drawer-label">${esc(thread ? thread.label : e.thread)} · ${esc(e.grade)}</span>
          <div class="drawer-title">${esc(e.title)}</div>
          <div class="drawer-sub">${esc(e.display)}</div>
        </div>
        <div class="drawer-section">
          <span class="drawer-label">What happened</span>
          <p>${esc(e.event)}</p>
          ${e.note ? `<p class="section-note">${esc(e.note)}</p>` : ''}
        </div>
        <div class="drawer-section">
          <span class="drawer-label">Evidence</span>
          <div class="chips">${chips}</div>
          <p class="section-note" style="margin-top:12px">Open a source for its grade, what it establishes, the report sections it corroborates and its Google Drive file.</p>
          ${report}
        </div>`;
      showDrawer('Timeline event', esc(`Event ${e.id}`), html);
    };

    // Delegate every source chip/row, including chips inside the drawer.
    document.addEventListener('click', (event) => {
      const sourceTrigger = event.target.closest('[data-source]');
      if (sourceTrigger) {
        event.preventDefault();
        window.openSource(sourceTrigger.getAttribute('data-source'));
      }
      const nodeTrigger = event.target.closest('[data-node]');
      if (nodeTrigger) {
        event.preventDefault();
        window.openNode(nodeTrigger.getAttribute('data-node'));
      }
      const eventTrigger = event.target.closest('[data-event]');
      if (eventTrigger) {
        event.preventDefault();
        window.openEvent(eventTrigger.getAttribute('data-event'));
      }
    });
  }

  // ── Timeline ───────────────────────────────────────────────────────────
  const timeline = $('#timeline');
  if (timeline) {
    const tabs = $$('.thread-tab', timeline);
    const events = $$('.event', timeline);
    const groups = $$('.year-group', timeline);
    const search = $('#timeline-search', timeline);
    const count = $('#timeline-count', timeline);
    const empty = $('#timeline-empty', timeline);
    const threadNote = $('#thread-note', timeline);
    const threadMeta = new Map((DATA.threads || []).map(t => [t.id, t]));
    let currentThread = 'all';
    let currentQuery = '';

    function apply() {
      let visible = 0;
      events.forEach(event => {
        const threadMatch = currentThread === 'all' || event.dataset.thread === currentThread;
        const searchMatch = !currentQuery || (event.dataset.search || '').includes(currentQuery);
        const show = threadMatch && searchMatch;
        event.hidden = !show;
        if (show) visible++;
      });
      groups.forEach(group => {
        group.hidden = !$$('.event', group).some(e => !e.hidden);
      });
      if (count) count.textContent = `${visible} of ${events.length} events`;
      if (empty) empty.hidden = visible > 0;
      tabs.forEach(tab => tab.setAttribute('aria-pressed', tab.dataset.thread === currentThread ? 'true' : 'false'));
    }

    function setThread(thread, updateURL = true) {
      currentThread = thread;
      apply();
      const meta = threadMeta.get(thread);
      if (threadNote && meta) threadNote.textContent = meta.description;
      if (updateURL) {
        const url = new URL(window.location.href);
        if (thread === 'all') url.searchParams.delete('thread'); else url.searchParams.set('thread', thread);
        history.replaceState(null, '', url);
      }
    }

    tabs.forEach(tab => tab.addEventListener('click', () => setThread(tab.dataset.thread)));
    if (search) {
      search.addEventListener('input', () => {
        currentQuery = search.value.trim().toLowerCase();
        apply();
      });
    }
    const initial = new URL(window.location.href).searchParams.get('thread');
    setThread(initial && tabs.some(t => t.dataset.thread === initial) ? initial : 'all', false);
  }

  // ── Evidence library ───────────────────────────────────────────────────
  const evidence = $('#evidence');
  if (evidence) {
    const filters = $$('.filter-chip', evidence);
    const rows = $$('.source-row', evidence);
    const search = $('#evidence-search', evidence);
    const count = $('#evidence-count', evidence);
    const empty = $('#evidence-empty', evidence);
    let currentFilter = 'all';
    let currentQuery = '';

    function applyEvidence() {
      let visible = 0;
      rows.forEach(row => {
        const threads = (row.dataset.threads || '').split(/\s+/).filter(Boolean);
        const filterMatch = currentFilter === 'all' || threads.includes(currentFilter);
        const searchMatch = !currentQuery || (row.dataset.search || '').includes(currentQuery);
        const show = filterMatch && searchMatch;
        row.hidden = !show;
        if (show) visible++;
      });
      if (count) count.textContent = `${visible} of ${rows.length} sources`;
      if (empty) empty.hidden = visible > 0;
      filters.forEach(f => f.setAttribute('aria-pressed', f.dataset.filter === currentFilter ? 'true' : 'false'));
    }

    function setFilter(filter, updateURL = true) {
      currentFilter = filter;
      applyEvidence();
      if (updateURL) {
        const url = new URL(window.location.href);
        if (filter === 'all') url.searchParams.delete('thread'); else url.searchParams.set('thread', filter);
        history.replaceState(null, '', url);
      }
    }

    filters.forEach(f => f.addEventListener('click', () => setFilter(f.dataset.filter)));
    if (search) {
      search.addEventListener('input', () => {
        currentQuery = search.value.trim().toLowerCase();
        applyEvidence();
      });
    }
    const initial = new URL(window.location.href).searchParams.get('thread');
    setFilter(initial && filters.some(f => f.dataset.filter === initial) ? initial : 'all', false);
  }

  // ── Report viewer ──────────────────────────────────────────────────────
  const reportFrame = $('#report-frame');
  if (reportFrame) {
    const buttons = $$('.section-button');
    const reportSections = new Map((DATA.sections || []).map(s => [s.id, s]));
    function openPage(page, sectionId, updateURL = true, scroll = true) {
      reportFrame.src = `report.pdf#page=${page}`;
      buttons.forEach(btn => btn.setAttribute('aria-current', btn.dataset.section === sectionId ? 'true' : 'false'));
      if (updateURL) {
        const url = new URL(window.location.href);
        url.searchParams.delete('page');
        url.searchParams.set('section', sectionId);
        history.replaceState(null, '', url);
      }
      const wrap = reportFrame.closest('.report-frame-wrap');
      if (wrap && scroll) wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    buttons.forEach(btn => btn.addEventListener('click', () => openPage(btn.dataset.page, btn.dataset.section)));
    const params = new URL(window.location.href).searchParams;
    const sectionId = params.get('section');
    const pageParam = params.get('page');
    if (sectionId && reportSections.has(sectionId)) {
      const s = reportSections.get(sectionId);
      openPage(s.page, s.id, false, false);
    } else if (pageParam) {
      const s = buttons.find(b => b.dataset.page === pageParam);
      if (s) openPage(s.dataset.page, s.dataset.section, false, false);
      else openPage(2, 'bottom-line', false, false);
    } else {
      openPage(2, 'bottom-line', false, false);
    }
  }

  // Table captions for screen readers.
  $$('table').forEach(table => {
    if (!table.caption) {
      const caption = document.createElement('caption');
      caption.className = 'sr-only';
      caption.textContent = table.getAttribute('aria-label') || 'Evidence table';
      table.prepend(caption);
    }
  });

  // Deep links used by Ask the file: /evidence.html?source=S04 and
  // /timeline.html?event=E14. A page without the relevant drawer simply ignores them.
  const deepParams = new URLSearchParams(window.location.search);
  const deepSource = deepParams.get('source');
  const deepEvent = deepParams.get('event');
  if (deepSource && typeof window.openSource === 'function') {
    window.setTimeout(() => window.openSource(deepSource), 40);
  }
  if (deepEvent && typeof window.openEvent === 'function') {
    window.setTimeout(() => window.openEvent(deepEvent), 40);
  }
})();
