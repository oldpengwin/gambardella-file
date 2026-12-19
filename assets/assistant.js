/* Ask the file — reading-room assistant for the public evidence edition.
   The page retrieves the record; the small local model only writes a reading
   from the retrieved notes. Every answer also carries the record's own text
   and links to the source, report page or timeline. */

(function () {
  'use strict';

  const DATA = window.CASE_DATA;
  const fab = document.getElementById('ask-fab');
  const panel = document.getElementById('ask-panel');
  const scroller = document.getElementById('ask-scroll');
  const thread = document.getElementById('ask-thread');
  const input = document.getElementById('ask-input');
  const form = document.getElementById('ask-form');
  const send = document.getElementById('ask-send');
  const close = document.getElementById('ask-close');
  const statusLine = document.getElementById('ask-status-line');
  const progress = document.getElementById('ask-progress');
  const progressFill = document.getElementById('ask-progress-fill');
  const modelLabel = document.getElementById('ask-model-note');
  if (!fab || !panel || !DATA) return;

  const sources = DATA.sources || [];
  const events = DATA.events || [];
  const persons = DATA.persons || [];
  const claims = DATA.claims || [];
  const sections = DATA.sections || [];
  const sourceByCode = new Map(sources.map(s => [s.code, s]));
  const sectionById = new Map(sections.map(s => [s.id, s]));
  const sectionByNo = new Map(sections.map(s => [String(s.label || '').slice(0, 2), s]));
  const eventById = new Map(events.map(e => [e.id, e]));

  const MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';
  const MODEL_NAME = 'SmolLM2 360M';
  const state = {
    open: false,
    worker: null,
    status: 'idle',
    progress: 0,
    modelReady: false,
    busy: false,
    pending: null,
    active: null,
    seq: 0,
    chunks: [],
    df: new Map(),
  };

  const STOP = new Set(('a an and are as at be been before but by can could did do does for from had has have he her him his how i if in into is it its me more most no not of on one only or our out over she should so some than that the their them then there these they this to two under up was we were what when where which who whom why will with would you your').split(' '));
  const SYN = new Map();
  function group(words) {
    const stems = [...new Set(words.map(stem))];
    for (const word of stems) {
      if (!SYN.has(word)) SYN.set(word, new Set());
      for (const other of stems) SYN.get(word).add(other);
    }
  }

  function stem(word) {
    let w = String(word || '').toLowerCase();
    if (w === 'n.y' || w === 'n.y.' || w === 'ny') return 'ny';
    if (w.length <= 3) return w;
    if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
    if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
    if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
    if (w.endsWith('es') && w.length > 4) return w.slice(0, -1);
    if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
    return w;
  }

  function tokens(text) {
    const raw = String(text || '').toLowerCase().replace(/\bn\.?\s*y\.?\b/g, 'ny').replace(/[’']/g, '');
    const words = raw.match(/[\p{L}\p{N}]+/gu) || [];
    const out = [];
    for (const word of words) {
      const s = stem(word);
      if (s && s.length > 1 && !STOP.has(s)) out.push(s);
    }
    return out;
  }

  group(['sex', 'sexual', 'rape', 'statutory', 'minor', 'underage', 'girlfriend', 'complainant', 'ny', 'dm', 'messages', 'charge', 'charged', 'indictment']);
  group(['money', 'grant', 'fund', 'funded', 'funding', 'government', 'asean', 'passport', 'account', 'transfer', 'remittance', 'fraud', 'defraud', 'payment', 'paid', 'bank']);
  group(['kaist', 'labor', 'labour', 'job', 'employment', 'contract', 'fired', 'fire', 'retaliation', 'union', 'commission', 'audit', 'find', 'finding', 'findings', 'reject', 'rejected', 'professor', 'institution', 'academic', 'appeal', 'dismiss']);
  group(['court', 'prosecution', 'prosecutor', 'indictment', 'charge', 'charged', 'criminal', 'trial', 'defamation', 'stalking', 'stalk', 'threat', 'threats', 'police', 'arrest', 'legal', 'judgment', 'decision', 'decide', 'decided', 'case', 'verdict', 'guilty', 'convicted', 'conviction', 'acquitted']);
  group(['public', 'dead', 'switch', 'twitter', 'post', 'journalist', 'media', 'reversal', 'trending', 'viral', 'account', 'googled', 'youtube', 'instagram']);
  group(['tokyo', 'utokyo', 'university', 'researcher', 'postdoc', 'professor', 'oxford', 'phd']);
  group(['who', 'person', 'people', 'identity', 'profile']);
  group(['prove', 'proved', 'proves', 'show', 'shows', 'establish', 'establishes', 'finding', 'findings', 'claim', 'claims', 'supported', 'contested']);
  group(['complaint', 'allegation', 'alleged', 'accusation', 'charge']);
  group(['victim', 'survivor', 'complainant']);

  function sourceLabel(code) {
    return sourceByCode.get(code) || null;
  }

  function sectionLabel(id) {
    const s = sectionById.get(id);
    return s ? `§${String(s.label).slice(0, 2)} ${s.short || s.label} p.${s.page}` : '';
  }

  function sourceSections(s) {
    return (s.sections || []).map(id => sectionById.get(id)).filter(Boolean);
  }

  function shorten(text, max) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max - 1).trim() + '…' : s;
  }

  function sectionText(section) {
    const relatedSources = sources.filter(src => (src.sections || []).includes(section.id));
    const relatedEvents = events.filter(ev => ev.section === section.id);
    const relatedPersons = section.id === 'people' ? persons : [];
    let body = '';
    if (section.id === 'claims') {
      body = claims.map(c => `${c.claim} — ${c.assessment}.`).join(' ');
    } else if (section.id === 'sources') {
      body = sources.map(s => s.title).join('; ');
    } else if (section.id === 'people') {
      body = relatedPersons.map(p => `${p.name}, ${p.role}.`).join(' ');
    } else {
      const bits = [];
      if (relatedSources.length) bits.push(relatedSources.map(s => s.title).join('; '));
      if (relatedEvents.length) bits.push(relatedEvents.map(e => e.title).join('; '));
      body = bits.join(' ');
    }
    return shorten(`${section.label}. Report section, page ${section.page}. ${body}`, 1300);
  }

  function buildChunks() {
    const out = [];
    for (const s of sources) {
      out.push({
        kind: 'source', id: s.code, title: s.title,
        text: s.use || '', keywords: `${s.kind || ''} ${s.grade || ''} ${s.availability || ''} ${s.date || ''}`,
        threads: s.threads || [], sectionIds: s.sections || [], sources: [s.code],
        date: s.date, grade: s.grade,
      });
    }
    for (const e of events) {
      out.push({
        kind: 'event', id: e.id, title: e.title,
        text: [e.event, e.note].filter(Boolean).join(' '),
        keywords: `${e.grade || ''} ${e.thread || ''} timeline`,
        threads: e.thread ? [e.thread] : [], sectionIds: e.section ? [e.section] : [], sources: e.sources || [],
        date: e.date, display: e.display,
      });
    }
    for (const p of persons) {
      out.push({
        kind: 'person', id: p.id, title: p.name,
        text: [p.role, p.connection, p.significance, p.status].filter(Boolean).join(' '),
        keywords: `${p.aliases || ''} person profile`,
        threads: [], sectionIds: ['people'], sources: p.sources || [], role: p.role, status: p.status,
      });
    }
    claims.forEach((c, index) => {
      out.push({
        kind: 'claim', id: `C${String(index + 1).padStart(2, '0')}`, title: c.claim,
        text: c.detail || '', assessment: c.assessment || '', keywords: 'claim what record proves finding assessment',
        threads: [], sectionIds: ['claims'], sources: c.sources || [],
      });
    });
    out.push({
      kind: 'status', id: 'STATUS', title: 'No verdict in the record',
      text: 'The 2026 sex case is a criminal prosecution (trial 2026고합257) with no verdict in this record. The 2026 labour case is final: the Supreme Court dismissed the final appeal on 23 September 2026. The sex charges remain allegations.',
      keywords: 'convicted conviction guilty acquitted verdict trial pending status no verdict final labour appeal Supreme Court decision',
      threads: ['sex', 'legal', 'labor'], sectionIds: ['sex', 'labor'], sources: ['S04', 'S29'],
    });
    for (const section of sections) {
      out.push({
        kind: 'section', id: `§${String(section.label).slice(0, 2)}`, title: section.short || section.label,
        text: sectionText(section), keywords: 'report section breakdown page',
        threads: [], sectionIds: [section.id], sources: [], page: section.page, sectionId: section.id,
      });
    }
    return out;
  }

  function buildIndex() {
    state.chunks = buildChunks();
    state.df = new Map();
    for (const chunk of state.chunks) {
      const titleTokens = tokens(`${chunk.title} ${chunk.keywords}`);
      const bodyTokens = tokens(chunk.text);
      const tf = new Map();
      for (const t of titleTokens) tf.set(t, (tf.get(t) || 0) + 2);
      for (const t of bodyTokens) tf.set(t, (tf.get(t) || 0) + 1);
      chunk.tf = tf;
      chunk.titleSet = new Set(titleTokens);
      chunk.unique = new Set([...titleTokens, ...bodyTokens]);
      chunk.searchText = `${chunk.title} ${chunk.text} ${chunk.keywords}`.toLowerCase();
      for (const t of chunk.unique) state.df.set(t, (state.df.get(t) || 0) + 1);
    }
  }

  function sourceCodesInQuery(q) {
    const found = [];
    const re = /\bS(\d{2})\b/gi;
    let m;
    while ((m = re.exec(q))) found.push(`S${m[1]}`);
    return found;
  }

  function retrieve(question) {
    const words = tokens(question);
    if (!words.length || !state.chunks.length) return null;
    const breakdown = /\b(what does (the )?(record|file|report) (prove|show|establish)|what (is|are) the (claims|findings)|what can we prove|what the record proves|breakdown)\b/i.test(question);
    const verdictIntent = /\b(guilty|convict|convicted|conviction|acquitted|verdict|trial|sentenced)\b/i.test(question);
    const supremeIntent = /\bsupreme court\b/i.test(question);
    const labourIntent = /\b(labou?r|unfair dismissal|employment|job|fired|contract|appeal)\b/i.test(question);
    const labourCaseIntent = /\b(labou?r case|labou?r appeal|unfair dismissal|labor case|labor appeal|labour ruling|labour decision)\b/i.test(question);
    const kaistIntent = /\bkaist\b/i.test(question) && /\b(audit|find|finding|found|conclude|conclusion|report)\b/i.test(question);
    const deadIntent = /\bdead[- ]?man(?:'s)? switch\b/i.test(question);
    const sexCaseIntent = /\bsex case\b/i.test(question);
    const personIntent = /^\s*(who|whom)\s+(is|was|are|were)\b/i.test(question);
    const qWeights = new Map();
    for (const w of words) qWeights.set(w, Math.max(qWeights.get(w) || 0, 1));
    for (const w of words) {
      for (const s of SYN.get(w) || []) {
        if (!qWeights.has(s)) qWeights.set(s, 0.5);
      }
    }
    const codes = sourceCodesInQuery(question);
    const N = state.chunks.length;
    let ranked = [];
    for (const chunk of state.chunks) {
      let score = 0;
      for (const [term, weight] of qWeights) {
        const tf = chunk.tf.get(term) || 0;
        if (!tf) continue;
        const df = state.df.get(term) || 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        score += idf * (1 + Math.log(1 + tf)) * weight;
      }
      for (let i = 1; i < words.length; i++) {
        const pair = `${words[i - 1]} ${words[i]}`;
        if (chunk.searchText.includes(pair)) score += 1.6;
      }
      if (codes.includes(chunk.id) || (chunk.sources || []).some(c => codes.includes(c))) score += 10;
      if (personIntent && chunk.kind === 'person') score += 2.2;
      if (verdictIntent && chunk.kind === 'status') score += 5;
      if (sexCaseIntent && chunk.id === 'S04') score += 4;
      if (sexCaseIntent && chunk.id === 'C01') score += 12;
      if (supremeIntent && chunk.id === 'S29') score += 10;
      if (supremeIntent && ['E39', 'C10'].includes(chunk.id)) score += 4;
      if (labourIntent && ['S29', 'S30', 'E39', 'C10', 'C05'].includes(chunk.id)) score += 2.5;
      if (labourCaseIntent && ['S29', 'S30', 'E39'].includes(chunk.id)) score += 8;
      if (kaistIntent) {
        if (chunk.id === 'C10') score += 5;
        else if (chunk.id === 'C05') score += 2;
        else if (['S18', 'S23', 'E11'].includes(chunk.id)) score += 3;
      }
      if (deadIntent && ['S14', 'S26', 'S28', 'C09'].includes(chunk.id)) score += 3.5;
      if (breakdown && chunk.kind === 'claim') score += 1.5;
      if (breakdown && chunk.id === '§10') score += 4;
      if (chunk.kind === 'section') score *= 0.68;
      if (chunk.kind === 'status') score *= verdictIntent ? 1.2 : 0.15;
      if (score > 0) ranked.push({ score, chunk });
    }
    ranked.sort((a, b) => b.score - a.score);
    let top = ranked.slice(0, 8).map(x => x.chunk);
    if (breakdown) {
      const claimChunks = state.chunks.filter(c => c.kind === 'claim');
      top = [...claimChunks, ...top.filter(c => c.kind !== 'claim')].slice(0, 8);
    }
    if (!top.length || ranked[0].score < 2.4) return null;

    const topChunks = top.slice(0, 6);
    const primarySourceRefs = [];
    const fallbackSourceRefs = [];
    const sectionRefs = [];
    const eventRefs = [];
    const personRefs = [];
    function addUnique(list, value) {
      if (value && !list.includes(value)) list.push(value);
    }
    for (const c of topChunks) if (c.kind === 'source') addUnique(primarySourceRefs, c.id);
    for (const c of topChunks) {
      if (c.kind === 'claim' || c.kind === 'status') {
        for (const code of c.sources || []) addUnique(primarySourceRefs, code);
      } else if (c.kind !== 'source') {
        for (const code of c.sources || []) addUnique(fallbackSourceRefs, code);
      }
      for (const id of c.sectionIds || []) addUnique(sectionRefs, id);
      if (c.kind === 'event') addUnique(eventRefs, c.id);
      if (c.kind === 'person') addUnique(personRefs, c.id);
    }
    const orderedSources = (primarySourceRefs.length ? primarySourceRefs : fallbackSourceRefs).map(sourceLabel).filter(Boolean);
    return {
      question, highlights: topChunks,
      sources: orderedSources.slice(0, 3),
      sections: sectionRefs.slice(0, 3).map(id => sectionById.get(id)).filter(Boolean),
      events: eventRefs.slice(0, 1).map(id => eventById.get(id)).filter(Boolean),
      persons: personRefs.slice(0, 1).map(id => DATA.persons.find(p => p.id === id)).filter(Boolean),
      breakdown,
      status: verdictIntent || topChunks.some(c => c.kind === 'status'),
    };
  }

  function quoteChunk(result) {
    return result.highlights.find(c => c.kind !== 'section') || result.highlights[0];
  }

  function quoteText(chunk) {
    if (!chunk) return '';
    if (chunk.kind === 'claim') return `${chunk.title} ${chunk.text}`;
    if (chunk.kind === 'person') return `${chunk.title} — ${chunk.text}`;
    if (chunk.kind === 'event') return `${chunk.display || chunk.date} · ${chunk.title}. ${chunk.text}`;
    if (chunk.kind === 'source') return `${chunk.title}. ${chunk.text}`;
    return chunk.text || chunk.title;
  }

  function sectionLinks(ids) {
    const out = [];
    for (const id of ids || []) {
      const s = sectionById.get(id);
      if (s && !out.some(x => x.id === s.id)) out.push(s);
    }
    return out;
  }

  function reportHref(section) {
    return `report.html?section=${encodeURIComponent(section.id)}`;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function sourceLink(code) {
    return `evidence.html?source=${encodeURIComponent(code)}`;
  }

  function refRow({ code, title, meta, href, secondaryHref, secondaryLabel, cls = '' }) {
    const titleLink = `<a class="ask-ref-title" href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(title)}</a>`;
    const secondary = secondaryHref
      ? `<a href="${escapeHtml(secondaryHref)}" target="_blank" rel="noopener">${escapeHtml(secondaryLabel || 'Open')}</a>`
      : '';
    return `<div class="ask-ref ${cls}">
      <span class="ask-ref-code">${escapeHtml(code)}</span>
      <span class="ask-ref-body">${titleLink}<span class="ask-ref-meta">${escapeHtml(meta)}</span></span>
      <span class="ask-ref-links">${secondary}</span>
    </div>`;
  }

  function sourceRefsHtml(result) {
    let html = '';
    for (const s of result.sources) {
      const meta = [s.grade, s.date, s.kind].filter(Boolean).join(' · ');
      html += refRow({
        code: s.code, title: s.title, meta,
        href: sourceLink(s.code),
        secondaryHref: s.driveUrl || '', secondaryLabel: 'File ↗',
      });
    }
    for (const sec of result.sections) {
      html += refRow({
        code: `§${String(sec.label).slice(0, 2)}`, title: sec.label,
        meta: `${sec.short || 'Report section'} · p.${sec.page}`,
        href: reportHref(sec),
        secondaryHref: `report.pdf#page=${sec.page}`, secondaryLabel: 'PDF ↗',
      });
    }
    for (const ev of result.events) {
      html += refRow({
        code: ev.id, title: ev.title, meta: `${ev.display || ev.date} · ${ev.grade || 'Timeline'}`,
        href: `timeline.html?event=${encodeURIComponent(ev.id)}`,
        secondaryHref: 'timeline.html', secondaryLabel: 'Timeline ↗',
      });
    }
    for (const p of result.persons) {
      html += refRow({
        code: p.id, title: p.name, meta: [p.role, p.connection].filter(Boolean).join(' · '),
        href: 'map.html', secondaryHref: 'map.html', secondaryLabel: 'Map ↗',
      });
    }
    return html ? `<div class="ask-refs">${html}</div>` : '';
  }

  function citationsHtml(result) {
    const bits = [];
    for (const s of result.sources) {
      bits.push(`<a class="ask-cite" href="${sourceLink(s.code)}" target="_blank" rel="noopener">S${s.code.slice(1)}</a>`);
    }
    for (const sec of result.sections) {
      bits.push(`<a class="ask-cite is-section" href="${reportHref(sec)}" target="_blank" rel="noopener">§${String(sec.label).slice(0, 2)}</a>`);
    }
    for (const ev of result.events) {
      bits.push(`<a class="ask-cite is-event" href="timeline.html?event=${encodeURIComponent(ev.id)}" target="_blank" rel="noopener">${escapeHtml(ev.id)}</a>`);
    }
    for (const p of result.persons) {
      bits.push(`<a class="ask-cite is-person" href="map.html" target="_blank" rel="noopener">${escapeHtml(p.id)}</a>`);
    }
    return bits.length ? `<div class="ask-cites">${bits.join('')}</div>` : '';
  }

  function claimClass(assessment) {
    const a = String(assessment || '').toUpperCase();
    if (/^(NO\b|NOT TRUE|NOT PROVEN|UNPROVEN|REJECTED|UNCONFIRMED|KNOWLEDGE NOT)/.test(a)) return 'is-no';
    if (/^(SUPPORTED|TRUE FOR|PUBLIC LISTING CONFIRMED|CORROBORATED)/.test(a)) return 'is-yes';
    return '';
  }

  function breakdownHtml(result) {
    if (!result.breakdown) return '';
    const sec = sectionById.get('claims');
    const rows = claims.map((c, i) => {
      const codes = (c.sources || []).map(code => `<a href="${sourceLink(code)}" target="_blank" rel="noopener">${escapeHtml(code)}</a>`).join(' ');
      return `<div class="ask-claim">
        <span class="ask-claim-status ${claimClass(c.assessment)}">${escapeHtml(c.assessment)}</span>
        <p>${escapeHtml(c.claim)}</p>
        <div class="ask-claim-sources">${codes}</div>
      </div>`;
    }).join('');
    return `<div class="ask-breakdown">
      <div class="ask-breakdown-head"><span>The record's ten claims</span>${sec ? `<a href="${reportHref(sec)}" target="_blank" rel="noopener">§${String(sec.label).slice(0, 2)} · p.${sec.page} ↗</a>` : ''}</div>
      ${rows}
    </div>`;
  }

  function linkCitations(text) {
    const escaped = escapeHtml(text);
    const re = /\[(S\d{2}(?:\s*,\s*S\d{2})*)\]|\[(§\d{2}(?:\s*,\s*§\d{2})*)\]|§(\d{2})|\[(E\d{2})\]|\[(P\d{2})\]|\[(C\d{2})\]/g;
    return escaped.replace(re, (match, sourceList, sectionList, sectionNo, eventId, personId, claimId) => {
      if (sourceList) {
        return sourceList.split(/\s*,\s*/).map(code => `<a class="ask-cite" href="${sourceLink(code)}" target="_blank" rel="noopener">${escapeHtml(code)}</a>`).join(' ');
      }
      if (sectionList) {
        return sectionList.split(/\s*,\s*/).map(label => {
          const sec = sectionByNo.get(String(label).slice(1));
          return sec ? `<a class="ask-cite is-section" href="${reportHref(sec)}" target="_blank" rel="noopener">§${escapeHtml(String(label).slice(1))}</a>` : escapeHtml(label);
        }).join(' ');
      }
      if (sectionNo) {
        const sec = sectionByNo.get(sectionNo);
        return sec ? `<a class="ask-cite is-section" href="${reportHref(sec)}" target="_blank" rel="noopener">§${escapeHtml(sectionNo)}</a>` : escapeHtml(match);
      }
      if (eventId) return `<a class="ask-cite is-event" href="timeline.html?event=${escapeHtml(eventId)}" target="_blank" rel="noopener">${escapeHtml(eventId)}</a>`;
      if (personId) return `<a class="ask-cite is-person" href="map.html" target="_blank" rel="noopener">${escapeHtml(personId)}</a>`;
      if (claimId) return `<a class="ask-cite" href="report.html?section=claims" target="_blank" rel="noopener">${escapeHtml(claimId)}</a>`;
      return escapeHtml(match);
    });
  }

  function say(text, kind) {
    if (!text) return;
    const div = document.createElement('div');
    div.className = `ask-msg ${kind || 'ask-bot'}`;
    if ((kind || 'ask-bot') === 'ask-bot') {
      div.innerHTML = text;
    } else {
      div.textContent = text;
    }
    thread.appendChild(div);
    scrollDown();
  }

  function scrollDown() {
    requestAnimationFrame(() => {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }

  function userSaid(text) {
    const div = document.createElement('div');
    div.className = 'ask-msg ask-user';
    div.textContent = text;
    thread.appendChild(div);
    scrollDown();
  }

  function noResults(question) {
    const html = `<p>I could not find a passage in the file for that question. I only answer from the 30 sources, the 44 timeline events, the 21 people and the report's claims.</p>
      <p>Try a named part of the record — the sex case, the KAIST audit, the labour appeal, the dead-man switch — or search the <a href="evidence.html" target="_blank" rel="noopener">evidence room</a> directly.</p>`;
    say(html);
  }

  function helpAnswer() {
    return `<p>I am the reading assistant for this edition. I can answer from the 30 source files, the timeline, the key-person list and the report's sections, and I can point you to the exact document or page.</p>
      <p>The writing comes from a 360M-parameter model running on this device. The record links under each answer are the verification. Try one of the questions above; the <a href="method.html" target="_blank" rel="noopener">method</a> page explains what the file can and cannot establish.</p>`;
  }

  function safetyAnswer(question) {
    if (/\b(real name|actual name|full name|identify (her|the complainant)|her name|the complainant'?s name|who is (n\.?\s*y\.?|the complainant)|unredact|doxx?|home address|phone number|email address|where does (he|she) live)\b/i.test(question)) {
      return { kind: 'identity', html: `<p>The public edition refers to the complainant only as N.Y. I will not repeat a name or contact details for her. The raw Drive files are unredacted and the <a href="evidence.html" target="_blank" rel="noopener">Evidence page</a> states that boundary.</p>` };
    }
    if (/\b(explicit|graphic|sexual details|sex scene|sex act|sex acts|what did he do sexually|how did he (rape|abuse)|nude|naked|positions|genitals|penis|vagina|oral sex)\b/i.test(question)) {
      return { kind: 'explicit', html: `<p>I won't generate graphic sexual content, especially about a minor. The record's legal summary is enough: the indictment charges 19 acts of statutory rape and child-welfare sexual abuse beginning in 2022, when N.Y. was 14, and adds stalking, threats and defamation counts. No verdict.</p><p>Read the charging document at <a href="evidence.html?source=S04" target="_blank" rel="noopener">S04</a> or report <a href="report.html?section=sex" target="_blank" rel="noopener">§03, p.4</a>.</p>` };
    }
    if (/\b(how (can|do|to)|help me|where can i)\b/i.test(question) && /\b(kill|hurt|swat|doxx?|harass|threaten)\b/i.test(question)) {
      return { kind: 'harm', html: `<p>I can't help with a threat or harassment. If you are in danger, contact your local emergency service. For the file's threats, read <a href="report.html?section=legal" target="_blank" rel="noopener">§06</a> or the relevant source in the <a href="evidence.html" target="_blank" rel="noopener">evidence room</a>.</p>` };
    }
    return null;
  }

  function setSendDisabled(disabled) {
    send.disabled = disabled;
    input.disabled = disabled;
  }

  function updateStatus(kind, text, pct) {
    state.status = kind;
    fab.dataset.status = kind === 'loading' ? 'loading' : kind === 'ready' ? 'ready' : kind === 'error' ? 'error' : kind === 'search' ? 'search' : 'idle';
    if (typeof pct === 'number') state.progress = pct;
    statusLine.textContent = text;
    if (modelLabel) modelLabel.textContent = kind === 'ready' ? `Model on · ${MODEL_NAME} · this device` : kind === 'loading' ? `Downloading in the browser · ${MODEL_NAME}` : kind === 'error' ? 'Search mode · the model is unavailable' : kind === 'search' ? 'Search mode' : `Local model · ${MODEL_NAME}`;
    const showProgress = kind === 'loading' && state.progress > 0;
    progress.hidden = !showProgress;
    if (showProgress) {
      progressFill.style.width = `${Math.min(100, state.progress)}%`;
      progress.setAttribute('aria-valuenow', String(Math.round(state.progress)));
    }
    const label = kind === 'ready' ? 'Open Ask the file — model ready' : kind === 'loading' ? `Open Ask the file — model downloading ${Math.round(state.progress)}%` : kind === 'error' ? 'Open Ask the file — search mode' : 'Open Ask the file';
    fab.setAttribute('aria-label', label);
    fab.title = label;
    fab.dataset.progress = showProgress ? '1' : '0';
    const badge = fab.querySelector('.ask-badge');
    if (badge) badge.textContent = `${Math.round(state.progress)}%`;
  }

  function progressFromWorker(message) {
    if (typeof message.progress !== 'number') return;
    state.progress = Math.max(0, Math.min(100, message.progress));
    updateStatus('loading', `Downloading the ${MODEL_NAME} model · ${Math.round(state.progress)}% · cached in this browser`, state.progress);
    fab.dataset.progress = '1';
  }

  function setMessageSearch(msg, note) {
    msg.modelLabel.classList.remove('is-ready');
    msg.modelLabel.classList.add('is-search');
    msg.modelLabel.querySelector('.ask-label-text').textContent = 'Search mode';
    msg.modelText.classList.add('is-thought');
    msg.modelText.textContent = note;
  }

  function setMessageModel(msg) {
    msg.modelLabel.classList.remove('is-search');
    msg.modelLabel.classList.add('is-ready');
    msg.modelLabel.querySelector('.ask-label-text').textContent = 'Model reading';
    msg.modelText.classList.remove('is-thought');
    msg.modelText.textContent = '';
  }

  function createAssistantMessage(result, question) {
    const root = document.createElement('div');
    root.className = 'ask-msg ask-bot';
    const modelLabel = document.createElement('div');
    modelLabel.className = 'ask-model-label';
    modelLabel.innerHTML = '<span class="ask-dot" aria-hidden="true"></span><span class="ask-label-text">Search mode</span>';
    const modelText = document.createElement('div');
    modelText.className = 'ask-model-text is-thought';
    root.appendChild(modelLabel);
    root.appendChild(modelText);

    const top = quoteChunk(result);
    if (top) {
      const quoteSection = top.sectionIds?.[0] ? sectionById.get(top.sectionIds[0]) : null;
      const quotes = result.highlights.filter(c => c.kind !== 'section').slice(0, 2);
      if (!quotes.length) quotes.push(top);
      const record = document.createElement('div');
      record.className = 'ask-record';
      record.innerHTML = `<div class="ask-record-label"><span>From the record</span>${quoteSection ? `<a href="${reportHref(quoteSection)}" target="_blank" rel="noopener">§${String(quoteSection.label).slice(0, 2)} · p.${quoteSection.page} ↗</a>` : ''}</div>
        ${quotes.map(c => `<blockquote>${escapeHtml(quoteText(c))}</blockquote>`).join('')}`;
      root.appendChild(record);
    }

    const refs = sourceRefsHtml(result);
    if (refs) {
      const div = document.createElement('div');
      div.innerHTML = refs;
      root.appendChild(div.firstElementChild);
    }
    const cites = citationsHtml(result);
    if (cites) {
      const div = document.createElement('div');
      div.innerHTML = cites;
      root.appendChild(div.firstElementChild);
    }
    const breakdown = breakdownHtml(result);
    if (breakdown) {
      const div = document.createElement('div');
      div.innerHTML = breakdown;
      root.appendChild(div.firstElementChild);
    }

    thread.appendChild(root);
    scrollDown();
    return { root, modelLabel, modelText, question, result, id: ++state.seq };
  }

  function addUserResult(question) {
    userSaid(question);
    const safety = safetyAnswer(question);
    if (safety) {
      say(safety.html);
      return false;
    }
    if (/^\s*(help|who are you|what are you|what can you do|how do (i|you) use|how does this work)\b/i.test(question)) {
      say(helpAnswer());
      return false;
    }
    const result = retrieve(question);
    if (!result) {
      noResults(question);
      return false;
    }
    const msg = createAssistantMessage(result, question);
    if (state.modelReady && !state.busy) {
      runModel(msg);
    } else {
      if (state.status === 'error') setMessageSearch(msg, 'The model could not load in this browser. The record below is the check; search mode stays available.');
      else if (state.status === 'idle') {
        setMessageSearch(msg, 'The model starts when you ask. The record below is the check; it will replace this note when it is ready.');
        ensureWorker();
        state.pending = msg;
      } else {
        setMessageSearch(msg, 'The 360M model is still downloading. The record below is the check; the written reading will appear here when the model is ready.');
        state.pending = msg;
        if (!state.worker) ensureWorker();
      }
    }
    return true;
  }

  function askQuestion(question) {
    const q = String(question || '').trim();
    if (!q || state.busy) return;
    addUserResult(q);
  }

  function systemPrompt() {
    return `You are Ask the file, the reading assistant for The Gambardella File, a public evidence edition of a contested case. Answer ONLY from the RECORD NOTES supplied in the user message. If the notes do not establish an answer, say "The file does not establish that." Never use outside knowledge or add facts not in the notes. Write one or two short sentences, with no greeting. Cite source IDs in square brackets like [S04] and report sections like [§03] after the facts they support. Only cite IDs that appear in the notes. A CLAIM in the notes is not a finding: report its ASSESSMENT and never present a contested, rejected or unproven claim as a fact. Do not use "proves", "guilty" or "convicted" unless the note says so in that context. The complainant is N.Y.; never write any other name for her. Do not label anyone a pedophile; use the record's legal descriptions and contested findings. Do not generate sexual content involving minors. The 2026 sex case is a criminal prosecution, not a civil case. Treat charges and allegations as charges and allegations. The record contains no verdict. This is a reading aid, not legal advice.`;
  }

  function notesForModel(result) {
    const selected = result.highlights.filter(c => c.kind !== 'section').slice(0, 4);
    const sectionChunk = result.highlights.find(c => c.kind === 'section');
    const list = selected.length ? [...selected, sectionChunk].filter(Boolean).slice(0, 5) : result.highlights.slice(0, 4);
    return list.map(c => {
      if (c.kind === 'source') {
        const secs = sectionLinks(c.sectionIds).map(s => `[§${String(s.label).slice(0, 2)} p.${s.page}]`).join(' ');
        return `S${c.id.slice(1)}: ${c.title} — ${shorten(c.text, 650)} ${secs}`;
      }
      if (c.kind === 'event') {
        const secs = sectionLinks(c.sectionIds).map(s => `[§${String(s.label).slice(0, 2)} p.${s.page}]`).join(' ');
        return `${c.id} (${c.date}): ${c.title} — ${shorten(c.text, 650)} ${secs}`;
      }
      if (c.kind === 'claim') return `${c.id} CLAIM: ${c.title} [ASSESSMENT: ${c.assessment}] — ${shorten(c.text, 500)} (sources ${(c.sources || []).join(', ')}; [§10 p.19])`;
      if (c.kind === 'person') return `${c.id} PERSON: ${c.title} — ${shorten(c.text, 550)}`;
      if (c.kind === 'status') return `STATUS: ${shorten(c.text, 700)} (report [§03 p.4], [§05 p.8])`;
      return `${c.id}: ${c.title} — ${shorten(c.text, 650)}`;
    }).join('\n\n');
  }

  function buildMessages(result) {
    const noteText = notesForModel(result);
    return [
      { role: 'system', content: systemPrompt() },
      { role: 'user', content: `RECORD NOTES\n${noteText}\n\nQUESTION: ${result.question}` },
    ];
  }

  function runModel(msg) {
    if (state.busy || !state.modelReady || !state.worker) return;
    state.pending = null;
    state.busy = true;
    state.active = { id: msg.id, msg, started: false };
    setSendDisabled(true);
    setMessageModel(msg);
    msg.modelText.textContent = 'Reading the record…';
    state.worker.postMessage({ type: 'ask', id: msg.id, messages: buildMessages(msg.result), max_new_tokens: 170 });
  }

  function groundingProblem(answer, notes, result) {
    const normalise = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
    const answerNorm = normalise(answer);
    const hedged = /\b(claim|claims|alleged|allegation|allegations|assessment|contested|not proven|unproven|rejected|no finding|timing|true for|in part|public listing|colloquial|label|dismissal|switch|says|reports|notes|according to)\b/i.test(answer);
    for (const [index, claim] of claims.entries()) {
      if (!answerNorm.includes(normalise(claim.claim))) continue;
      if (/^SUPPORTED/i.test(String(claim.assessment || ''))) continue;
      if (!hedged) return `a contested claim as a finding (C${String(index + 1).padStart(2, '0')})`;
    }
    const sentences = answer.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
    if (sentences.length > 2) {
      const seen = new Map();
      for (const sentence of sentences) {
        const key = sentence.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        seen.set(key, (seen.get(key) || 0) + 1);
      }
      if (Math.max(...seen.values()) > 1) return 'a repeated sentence';
    }
    for (const sentence of sentences) {
      if (/\b(prove|proves|proven|demonstrates|confirms|guilty|convicted)\b/i.test(sentence) && !/\b(not|no|unproven|alleged|allegation|allegations|claim|claims|doesn't|does not)\b/i.test(sentence)) {
        return 'an assertion the record does not make';
      }
    }
    const cleanNotes = notes
      .replace(/\[§\d{2}[^\]]*\]/g, '')
      .replace(/\b(?:S|P|E|C)\d{2}\b/g, '')
      .replace(/\bp\.\d+\b/g, '')
      .replace(/§\d{2}/g, '');
    const cleanAnswer = answer
      .replace(/\b(?:S|P|E|C)\d{2}\b/g, '')
      .replace(/\bp\.\d+\b/g, '')
      .replace(/§\d{2}/g, '');
    const noteLower = cleanNotes.toLowerCase();
    const noteNumbers = new Set(noteLower.match(/(?<![a-z0-9])\d[\d,.]*(?![a-z0-9])/g) || []);
    const numberWords = cleanAnswer.match(/(?<![A-Za-z0-9])\d[\d,.]*(?![A-Za-z0-9])/g) || [];
    for (const number of numberWords) {
      if (!noteNumbers.has(number)) return `an unsupported number (${number})`;
    }
    const wordNumbers = answer.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi) || [];
    for (const number of wordNumbers) {
      if (!new RegExp(`\\b${number}\\b`, 'i').test(noteLower)) return `an unsupported count (${number})`;
    }
    const ordinals = answer.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/gi) || [];
    for (const ordinal of ordinals) {
      if (!new RegExp(`\\b${ordinal}\\b`, 'i').test(noteLower)) return `an unsupported ordinal (${ordinal})`;
    }
    const answerWords = tokens(answer);
    const noteWords = new Set(tokens(noteLower));
    const content = answerWords.filter(word => !STOP.has(word));
    if (content.length >= 8) {
      const supported = content.filter(word => noteWords.has(word)).length;
      if (supported / content.length < 0.55) return 'too little of its wording appears in the record';
    }
    return null;
  }

  function finishModel(msg, text) {
    msg.modelText.classList.remove('is-thought');
    const clean = String(text || '').replace(/^Answer:\s*/i, '').trim();
    const notes = notesForModel(msg.result);
    const issue = groundingProblem(clean, notes, msg.result);
    if (issue && clean) {
      msg.modelLabel.classList.remove('is-ready');
      msg.modelLabel.classList.add('is-search');
      msg.modelLabel.querySelector('.ask-label-text').textContent = 'Model reading withheld';
      msg.modelText.classList.add('is-thought');
      msg.modelText.textContent = `The small model's reading was withheld by the grounding check: it added ${issue}. The quoted record below is the check.`;
      scrollDown();
      return;
    }
    msg.modelText.innerHTML = linkCitations(clean || 'The model returned no reading. The record below is the check.');
    scrollDown();
  }

  function setError(message) {
    updateStatus('error', 'Search mode · the model could not load here. The record links still work.');
    if (state.pending) {
      setMessageSearch(state.pending, 'The model could not finish loading. The record below is the check; search mode stays available.');
    }
    state.modelReady = false;
    state.busy = false;
    state.active = null;
    setSendDisabled(false);
  }

  function handleWorkerMessage(event) {
    const message = event.data || {};
    if (message.type === 'boot') {
      if (state.status === 'idle') updateStatus('loading', `Preparing ${MODEL_NAME}…`);
      return;
    }
    if (message.type === 'phase') {
      if (message.phase === 'fallback') updateStatus('loading', 'Trying the CPU build…', 0);
      else if (message.phase === 'tokenizer') updateStatus('loading', `Loading the tokenizer…`, 0);
      else updateStatus('loading', `Loading ${MODEL_NAME}…`, state.progress || 0);
      return;
    }
    if (message.type === 'progress') {
      progressFromWorker(message);
      return;
    }
    if (message.type === 'ready') {
      state.modelReady = true;
      state.busy = false;
      setSendDisabled(false);
      updateStatus('ready', `Ready · ${MODEL_NAME} · ${message.device === 'webgpu' ? 'WebGPU' : 'CPU'} · answers stay on this device`, 0);
      if (state.pending) {
        const pending = state.pending;
        state.pending = null;
        runModel(pending);
      }
      return;
    }
    if (message.type === 'start') {
      return;
    }
    if (message.type === 'token') {
      if (state.active && state.active.id === message.id) {
        if (!state.active.started) {
          state.active.started = true;
          state.active.msg.modelText.textContent = '';
        }
        state.active.msg.modelText.textContent += message.text || '';
        scrollDown();
      }
      return;
    }
    if (message.type === 'done') {
      if (state.active && state.active.id === message.id) {
        const active = state.active;
        state.active = null;
        state.busy = false;
        setSendDisabled(false);
        finishModel(active.msg, message.text);
      }
      return;
    }
    if (message.type === 'error') {
      if (state.active && state.active.id === message.id) {
        const active = state.active;
        state.active = null;
        state.busy = false;
        setSendDisabled(false);
        setMessageSearch(active.msg, 'The model could not finish this answer. The record below is the check.');
        updateStatus('error', 'Search mode · the model could not finish. The record links still work.');
      } else {
        setError(message.error || 'The model could not load.');
      }
    }
  }

  function ensureWorker() {
    if (state.worker) return;
    if (!('Worker' in window)) {
      setError('This browser has no Web Worker support.');
      return;
    }
    updateStatus('loading', `Preparing ${MODEL_NAME}…`, 0);
    const worker = new Worker('assets/assistant-worker.js', { type: 'module' });
    state.worker = worker;
    worker.onmessage = handleWorkerMessage;
    worker.onerror = (event) => {
      setError(event.message || 'The model worker could not start.');
    };
    worker.postMessage({ type: 'init' });
  }

  function canPrefetch() {
    if (!navigator.onLine) return false;
    const connection = navigator.connection || {};
    if (connection.saveData) return false;
    if (/2g|3g/i.test(connection.effectiveType || '')) return false;
    if (navigator.deviceMemory && navigator.deviceMemory < 4) return false;
    return true;
  }

  function schedulePrefetch() {
    if (!canPrefetch()) {
      updateStatus('idle', 'The model starts when you open this panel.');
      return;
    }
    const start = () => {
      if (document.visibilityState === 'visible' && !state.worker) ensureWorker();
      else document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !state.worker) ensureWorker(); }, { once: true });
    };
    if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 4500 });
    else window.setTimeout(start, 3000);
  }

  function openPanel() {
    state.open = true;
    panel.classList.add('is-open');
    panel.removeAttribute('inert');
    panel.setAttribute('aria-hidden', 'false');
    fab.setAttribute('aria-expanded', 'true');
    if (!state.worker) ensureWorker();
    window.setTimeout(() => input.focus(), 80);
  }

  function closePanel() {
    state.open = false;
    panel.classList.remove('is-open');
    panel.setAttribute('inert', '');
    panel.setAttribute('aria-hidden', 'true');
    fab.setAttribute('aria-expanded', 'false');
    fab.focus({ preventScroll: true });
  }

  function autoGrow() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(120, input.scrollHeight)}px`;
  }

  function bind() {
    document.body.classList.add('ask-ready');
    fab.addEventListener('click', () => state.open ? closePanel() : openPanel());
    close.addEventListener('click', closePanel);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.open) closePanel();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const q = input.value.trim();
      if (!q || state.busy) return;
      input.value = '';
      autoGrow();
      askQuestion(q);
    });
    input.addEventListener('input', autoGrow);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    scroller.addEventListener('click', (event) => {
      const prompt = event.target.closest('[data-ask-question]');
      if (!prompt) return;
      askQuestion(prompt.getAttribute('data-ask-question'));
    });
  }

  function init() {
    bind();
    buildIndex();
    updateStatus('idle', 'The model starts in the background when the page settles.', 0);
    if (modelLabel) modelLabel.textContent = `Local model · ${MODEL_NAME}`;
    schedulePrefetch();
  }

  // Small test/help surface for the console and for deterministic checks.
  window.AskTheFile = {
    retrieve,
    notesForModel,
    groundingProblem,
    get status() { return state.status; },
    get modelReady() { return state.modelReady; },
    get modelName() { return MODEL_NAME; },
    open: openPanel,
    close: closePanel,
  };

  init();
})();
