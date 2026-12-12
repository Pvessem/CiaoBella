(function () {
  'use strict';
  const KEY = 'ciaobella.v1';
  const CONTENT_URL = './content.json'; // may point to an external URL later
  const CONTENT_KEY = 'ciaobella.content.v1';
  const BACKUP_KEY = 'ciaobella.backups.v1';
  const BACKUP_MAX = 5;
  const app = document.getElementById('app');
  const $ = (s, r) => (r || document).querySelector(s);

  // ---------- state ----------
  let S = load();
  let sess = null;          // active session
  let ob = { level: null, focus: null };
  let editing = false, view = null;

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && typeof s === 'object') return Object.assign({ profile: null, queue: [], streak: 0, last: null }, s);
    } catch (e) {}
    return { profile: null, queue: [], streak: 0, last: null };
  }
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
    if (online) api('/api/state', 'PUT', S);
  };

  // ---------- server (SQLite) with offline fallback ----------
  const SHOWN_KEY = 'ciaobella.shown.v1';
  let online = false, phrases = SEED_PHRASES.slice(), verbs = SEED_VERBS.slice(), shown = {};

  async function api(path, method, body) {
    try {
      const r = await fetch(path, {
        method: method || 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined
      });
      if (!r.ok) return undefined;
      return r.status === 204 ? null : await r.json();
    } catch (e) { return undefined; }
  }

  function markShown(key, kind, ok) {
    const e = shown[key] || (shown[key] = { times: 0, wrong: 0 });
    e.times++; if (!ok) e.wrong++;
    e.last = new Date().toISOString();
    if (online) api('/api/shown', 'POST', { key, kind, ok });
    else { try { localStorage.setItem(SHOWN_KEY, JSON.stringify(shown)); } catch (x) {} }
  }

  async function loadContent() {
    let v = await api('/api/verbs'), p = await api('/api/phrases');
    if (!v || !v.length || !p || !p.length) {
      await api('/api/seed', 'POST', { verbs: SEED_VERBS, phrases: SEED_PHRASES });
      v = await api('/api/verbs'); p = await api('/api/phrases');
    }
    if (v && v.length) verbs = v;
    if (p && p.length) phrases = p;
  }

  async function boot() {
    app.innerHTML = '<p class="muted">Laden…</p>';
    const st = await api('/api/state');
    if (st !== undefined) {
      online = true;
      if (st && st.profile !== undefined) S = Object.assign({ profile: null, queue: [], streak: 0, last: null }, st);
      else if (S.profile) save(); // migrate progress saved before the server existed
      await loadContent();
      (await api('/api/shown') || []).forEach(x => { shown[x.key] = { times: x.times, wrong: x.wrong, last: x.last }; });
    } else {
      try { shown = JSON.parse(localStorage.getItem(SHOWN_KEY)) || {}; } catch (e) {}
    }
    const cached = readCachedContent();
    if (cached) postNew(mergeContent(cached));
    render();
    fetchRemoteContent(cached);
  }

  // ---------- remote content (untrusted: validated, whitelisted keys, rendered via esc()) ----------
  const MAX_BYTES = 500000, MAX_ITEMS = 2000;
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const str = (s, max) => (typeof s === 'string' && s.trim() && s.length <= max) ? s.trim() : null;
  const FORM_RE = /^[a-zàèéìòù' ]+$/i;

  function cleanPhrase(x) {
    if (!x || typeof x !== 'object' || !Number.isInteger(x.id) || x.id < 10000 || x.id > 99999999) return null;
    if (LEVELS.indexOf(x.level) < 0 || typeof x.focus !== 'string' || !has(FOCUSES, x.focus)) return null;
    const it = str(x.it, 200), en = str(x.en, 200), nl = str(x.nl, 200);
    if (!it || !en || !nl) return null;
    const p = { id: x.id, level: x.level, focus: x.focus, it, en, nl, alt: str(x.alt, 200) || it };
    const note = str(x.note, 600), noteNl = str(x.noteNl, 600);
    if (!note && !noteNl) return null;
    if (note) p.note = note;
    if (noteNl) p.noteNl = noteNl;
    return p;
  }

  function cleanVerb(x) {
    if (!x || typeof x !== 'object' || typeof x.inf !== 'string' || x.inf.length > 40) return null;
    if (!/^[a-zàèéìòù]+(are|ere|ire|rre)$/.test(x.inf) || LEVELS.indexOf(x.level) < 0) return null;
    const en = str(x.en, 100), nl = str(x.nl, 100);
    if (!en || !nl) return null;
    const v = { inf: x.inf, en, nl, level: x.level, remote: true };
    if (x.aux === 'essere') v.aux = 'essere';
    if (x.isc === true) v.isc = true;
    if (typeof x.pp === 'string' && /^[a-zàèéìòù]{2,30}$/.test(x.pp)) v.pp = x.pp;
    if (x.forms && typeof x.forms === 'object') {
      Object.keys(TENSES).forEach(t => {
        if (typeof x.forms[t] !== 'string' || x.forms[t].length > 200) return;
        const f = x.forms[t].split(',').map(a => a.trim());
        if (f.length === 6 && f.every(a => a.length <= 40 && FORM_RE.test(a))) (v.forms = v.forms || {})[t] = f.join(',');
      });
    }
    return v;
  }

  function sanitizeContent(d) {
    if (!d || typeof d !== 'object' || d.app !== 'ciaobella-content' || d.v !== 1) return null;
    if (typeof d.rev !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.rev)) return null;
    const ps = Array.isArray(d.phrases) ? d.phrases : [], vs = Array.isArray(d.verbs) ? d.verbs : [];
    if (ps.length + vs.length > MAX_ITEMS) return null;
    const seen = {};
    const phrasesOk = ps.map(cleanPhrase).filter(p => p && !seen[p.id] && (seen[p.id] = 1));
    const seenV = {};
    const verbsOk = vs.map(cleanVerb).filter(v => v && !seenV[v.inf] && (seenV[v.inf] = 1));
    return phrasesOk.length || verbsOk.length ? { rev: d.rev, phrases: phrasesOk, verbs: verbsOk } : null;
  }

  function readCachedContent() {
    try { return sanitizeContent(JSON.parse(localStorage.getItem(CONTENT_KEY))); } catch (e) { return null; }
  }

  // Adds missing items and overwrites remote-origin ones only; S and shown are never touched.
  function mergeContent(c) {
    const out = { addedP: [], addedV: [], changedP: [], changedV: [] };
    c.phrases.forEach(p => {
      const i = phrases.findIndex(x => x.id === p.id);
      if (i < 0) { phrases.push(p); out.addedP.push(p); }
      else if (JSON.stringify(phrases[i]) !== JSON.stringify(p)) { phrases[i] = p; out.changedP.push(p); }
    });
    c.verbs.forEach(v => {
      const i = verbs.findIndex(x => x.inf === v.inf);
      if (i < 0) { verbs.push(v); out.addedV.push(v); }
      else if (verbs[i].remote && JSON.stringify(verbs[i]) !== JSON.stringify(v)) { verbs[i] = v; out.changedV.push(v); }
    });
    return out;
  }

  function postNew(m) {
    if (!online) return;
    const p = m.addedP.concat(m.changedP), v = m.addedV.concat(m.changedV);
    if (p.length) api('/api/phrases', 'POST', p);
    if (v.length) api('/api/verbs', 'POST', v);
  }

  async function fetchRemoteContent(cached) {
    try {
      const r = await fetch(CONTENT_URL, { cache: 'no-cache' });
      if (!r.ok || +r.headers.get('content-length') > MAX_BYTES) return;
      const txt = await r.text();
      if (txt.length > MAX_BYTES) return;
      const c = sanitizeContent(JSON.parse(txt));
      if (!c || (cached && cached.rev === c.rev)) return;
      try { localStorage.setItem(CONTENT_KEY, JSON.stringify(Object.assign({ app: 'ciaobella-content', v: 1 }, c))); } catch (e) {}
      const m = mergeContent(c);
      postNew(m);
      const nP = m.addedP.length, nV = m.addedV.length;
      if (nP || nV) toast([nP ? `${nP} nieuwe ${nP === 1 ? 'zin' : 'zinnen'}` : '', nV ? `${nV} ${nV === 1 ? 'nieuw werkwoord' : 'nieuwe werkwoorden'}` : ''].filter(Boolean).join(' en ') + ' toegevoegd');
      if ((nP || nV || m.changedP.length || m.changedV.length) && !sess && !editing && S.profile && view !== 'manage') render();
    } catch (e) { /* offline, missing file or bad JSON: keep what we have */ }
  }

  let toastEl = null, toastTimer = 0;
  function toast(msg) {
    hideToast(true);
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    toastEl.innerHTML = `<span>${esc(msg)}</span> <button type="button" class="toast-close" aria-label="Melding sluiten">×</button>`;
    toastEl.querySelector('.toast-close').addEventListener('click', () => hideToast());
    document.body.appendChild(toastEl);
    announce(msg);
    requestAnimationFrame(() => requestAnimationFrame(() => { if (toastEl) toastEl.classList.add('show'); }));
    toastTimer = setTimeout(() => hideToast(), 10000);
  }
  function hideToast(now) {
    clearTimeout(toastTimer);
    const el = toastEl; toastEl = null;
    if (!el) return;
    el.classList.remove('show');
    if (now) el.remove(); else setTimeout(() => el.remove(), 400);
  }

  // ---------- automatic back-ups (localStorage, last 5, newest first) ----------
  function readBackups() {
    try {
      const a = JSON.parse(localStorage.getItem(BACKUP_KEY));
      return Array.isArray(a) ? a.filter(b => b && b.t && b.state && typeof b.shown === 'object') : [];
    } catch (e) { return []; }
  }
  function backupNow() {
    if (online) return; // the database already holds the progress
    try {
      const list = readBackups();
      const snap = JSON.stringify({ state: S, shown });
      if (list[0] && JSON.stringify({ state: list[0].state, shown: list[0].shown }) === snap) return;
      list.unshift({ t: new Date().toISOString(), state: JSON.parse(snap).state, shown: JSON.parse(snap).shown });
      list.length = Math.min(list.length, BACKUP_MAX);
      while (list.length) {
        try { localStorage.setItem(BACKUP_KEY, JSON.stringify(list)); return; }
        catch (e) { list.pop(); } // quota: drop the oldest and retry
      }
    } catch (e) {}
  }

  // Shared by file import and restore; throws on an invalid backup.
  function applyBackup(d) {
    if (!d || d.app !== 'ciaobella' || !d.state || !d.state.profile || !d.shown || typeof d.shown !== 'object') throw new Error('invalid');
    S = Object.assign({ profile: null, queue: [], streak: 0, last: null }, d.state);
    shown = d.shown;
    try { localStorage.setItem(SHOWN_KEY, JSON.stringify(shown)); } catch (x) {}
    save();
  }

  function downloadJson(obj, name) {
    const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const fmtBackup = b => new Date(b.t).toLocaleString('nl-NL', { dateStyle: 'medium', timeStyle: 'short' });
  function backupsHtml() {
    const list = readBackups();
    return `<div class="card"><h2 style="margin-top:0">Automatische back-ups</h2>
      <p class="small muted">Na elke sessie bewaart de app een kopie in deze browser (de laatste ${BACKUP_MAX}).</p>
      ${list.length ? `<ul class="backup-list">${list.map((b, i) => `<li class="backup-item"><span class="backup-meta">${esc(fmtBackup(b))} · ${b.state.sessions || 0} ${(b.state.sessions || 0) === 1 ? 'sessie' : 'sessies'}</span>
        <span class="backup-actions"><button class="btn ghost" data-act="restore" data-i="${i}" aria-label="Zet back-up van ${esc(fmtBackup(b))} terug">Terugzetten</button></span></li>`).join('')}</ul>
      <div class="row"><button class="btn ghost" data-act="dlbackup">Download laatste back-up</button></div>`
      : '<p class="small">Nog geen back-ups. Rond een sessie af om de eerste te maken.</p>'}</div>`;
  }

  // ---------- conjugation rules ----------
  const join = (stem, end) => (stem.slice(-1) === 'i' && end[0] === 'i') ? stem + end.slice(1) : stem + end;
  const AUX_HAVE = ['ho', 'hai', 'ha', 'abbiamo', 'avete', 'hanno'];
  const AUX_BE = ['sono', 'sei', 'è', 'siamo', 'siete', 'sono'];

  // Six forms (io, tu, lui/lei, noi, voi, loro) for a verb in a tense.
  function conj(v, t) {
    if (v.forms && v.forms[t]) return v.forms[t].split(',');
    const end = v.inf.slice(-3), stem = v.inf.slice(0, -3);
    const th = end === 'are' ? 'a' : end === 'ere' ? 'e' : 'i';
    if (t === 'presente') {
      if (end === 'are') {
        const h = /[cg]$/.test(stem) ? 'h' : '';
        return [join(stem, 'o'), join(stem + h, 'i'), join(stem, 'a'), join(stem + h, 'iamo'), join(stem, 'ate'), join(stem, 'ano')];
      }
      if (end === 'ere') return ['o', 'i', 'e', 'iamo', 'ete', 'ono'].map(e => join(stem, e));
      return (v.isc ? ['isco', 'isci', 'isce', 'iamo', 'ite', 'iscono'] : ['o', 'i', 'e', 'iamo', 'ite', 'ono']).map(e => join(stem, e));
    }
    if (t === 'imperfetto') return ['vo', 'vi', 'va', 'vamo', 'vate', 'vano'].map(e => stem + th + e);
    if (t === 'futuro' || t === 'condizionale') {
      let s = stem;
      if (end === 'are') {
        if (/[cg]$/.test(s)) s += 'h'; else if (/[cg]i$/.test(s)) s = s.slice(0, -1);
      }
      const base = s + (end === 'ire' ? 'i' : 'e');
      const endings = t === 'futuro' ? ['rò', 'rai', 'rà', 'remo', 'rete', 'ranno'] : ['rei', 'resti', 'rebbe', 'remmo', 'reste', 'rebbero'];
      return endings.map(e => base + e);
    }
    // passato prossimo
    const pp = v.pp || stem + (end === 'are' ? 'ato' : end === 'ere' ? 'uto' : 'ito');
    if (v.aux === 'essere') {
      const pl = pp.replace(/o$/, 'i');
      return AUX_BE.map((a, i) => a + ' ' + (i < 3 ? pp : pl));
    }
    return AUX_HAVE.map(a => a + ' ' + pp);
  }

  // Accepted spellings: verbs with «essere» also take feminine participles (stata, andate…).
  function accepted(v, t, i) {
    const f = conj(v, t)[i], out = [f];
    if (t === 'passato' && v.aux === 'essere') out.push(f.replace(/o$/, 'a').replace(/i$/, 'e'));
    return out;
  }

  const dayStr = d => d.toLocaleDateString('sv');
  const today = () => dayStr(new Date());
  const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dayStr(d); };
  const streakActive = () => S.last === today() || S.last === yesterday();

  function markToday() {
    if (S.last === today()) return;
    S.streak = S.last === yesterday() ? S.streak + 1 : 1;
    S.last = today();
    save();
  }

  // ---------- helpers ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lv = l => LEVELS.indexOf(l);
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const norm = s => s.toLowerCase().replace(/[’‘`]/g, "'").normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
  const strict = s => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/[.!?,;:]/g, '').replace(/\s+/g, ' ').trim();
  const tr = p => p[S.profile.lang] || p.en;
  const phraseById = id => phrases.find(p => p.id === id);
  const verbByInf = inf => verbs.find(v => v.inf === inf);

  // ---------- queue ----------
  const addQ = k => { if (S.queue.indexOf(k) < 0) S.queue.push(k); save(); };
  const delQ = k => { S.queue = S.queue.filter(x => x !== k); save(); };

  // ---------- speech ----------
  let slow = false;
  let curUtt = null, playBtn = null;
  function setPlaying(btn) {
    if (playBtn) playBtn.classList.remove('playing');
    playBtn = btn || null;
    if (playBtn) playBtn.classList.add('playing');
  }
  function speak(text, btn) {
    if (!('speechSynthesis' in window)) { alert('Audio wordt niet ondersteund in deze browser.'); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    curUtt = u;
    const wave = btn && btn.classList.contains('wave-btn') ? btn : null;
    setPlaying(wave);
    const done = () => { if (curUtt === u) setPlaying(null); };
    u.onend = done; u.onerror = done;
    u.lang = 'it-IT';
    u.rate = slow ? 0.55 : 0.95;
    const v = speechSynthesis.getVoices().find(x => x.lang && x.lang.replace('_', '-').toLowerCase() === 'it-it');
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  const waveBtn = (text, label) => `<button class="wave-btn" data-act="speak" data-text="${esc(text)}" aria-label="${label || 'Beluister de zin'}"><span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>Luister</button>`;
  const audioBar = text => `<div class="row" role="group" aria-label="Audio">
    ${waveBtn(text)}
    <button class="chip" data-act="slow" aria-pressed="${slow}">🐢 Langzaam</button></div>`;
  const noteOf = p => NOTES_NL[p.id] || p.noteNl || p.note;

  // ---------- session building ----------
  // Unseen questions first, then the ones shown longest ago.
  const seenScore = key => shown[key] ? Date.parse(shown[key].last) || 1 : Math.random();

  function pool() {
    const L = lv(S.profile.level);
    return phrases.filter(p => lv(p.level) <= L && lv(p.level) >= L - 1);
  }
  function pickPhrases(n) {
    const f = S.profile.focus;
    const all = pool().map(p => ({ p, unseen: shown['p:' + p.id] ? 1 : 0, foc: p.focus === f ? 0 : 1, t: seenScore('p:' + p.id) }))
      .sort((a, b) => a.unseen - b.unseen || a.foc - b.foc || a.t - b.t).map(x => x.p);
    const out = [];
    for (let i = 0; i < n; i++) out.push(all[i % all.length]);
    return out;
  }
  const verbKey = s => `v:${s.inf}|${s.tense}|${s.pi}`;

  // Every (verb, tense, person) combination is a possible question; prefer ones not shown yet.
  function pickVerbs(n) {
    const L = lv(S.profile.level);
    const vs = verbs.filter(v => lv(v.level) <= L);
    const ts = Object.keys(TENSES).filter(t => lv(TENSES[t].level) <= L);
    const cands = [];
    vs.forEach(v => ts.forEach(t => PRONOUNS.forEach((_, pi) => {
      const s = { k: 'verb', inf: v.inf, tense: t, pi };
      cands.push({ s, score: seenScore(verbKey(s)) });
    })));
    cands.sort((a, b) => a.score - b.score);
    const out = [], used = {};
    cands.forEach(x => { if (out.length < n && !used[x.s.inf]) { used[x.s.inf] = 1; out.push(x.s); } });
    cands.forEach(x => { if (out.length < n && out.indexOf(x.s) < 0) out.push(x.s); });
    return out;
  }
  const stepKey = s => s.k === 'verb' ? verbKey(s) : 'p:' + s.p.id;
  function queueStep(k) {
    if (k.startsWith('p:')) { const p = phraseById(+k.slice(2)); return p && { k: 'translate', p, review: true }; }
    const [inf, tense, pi] = k.slice(2).split('|');
    return verbByInf(inf) && { k: 'verb', inf, tense, pi: +pi, review: true };
  }
  function dueSteps(n) { return S.queue.slice(0, n).map(queueStep).filter(Boolean); }

  function startDaily() {
    const [a, b, c] = pickPhrases(3);
    const nVerbs = S.profile.focus === 'grammar' ? 6 : 4;
    const steps = [{ k: 'lesson', p: a }];
    dueSteps(2).forEach(s => steps.push(s));
    steps.push({ k: 'translate', p: a }, { k: 'translate', p: b }, { k: 'order', p: c });
    pickVerbs(nVerbs).forEach(v => steps.push(v));
    sess = { steps, i: 0, missed: 0, daily: true };
    render();
  }
  function startReview() {
    const steps = dueSteps(8);
    if (!steps.length) return render();
    sess = { steps, i: 0, missed: 0, daily: false };
    render();
  }
  function startVerbs() {
    sess = { steps: pickVerbs(6), i: 0, missed: 0, daily: false, verbsOnly: true };
    render();
  }

  // ---------- rendering ----------
  const FLAME = '<span class="flame" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="#e2751f" d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 2 4-5z"/><path fill="#f2c230" d="M12 12c1 2 3 3 3 5a3 3 0 0 1-6 0c0-2 2-3 3-5z"/></svg></span>';
  const ICONS = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    verbs: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    review: '<path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4v5h-5"/>',
    stats: '<path d="M5 20V10M12 20V4M19 20v-7"/>'
  };
  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const announce = t => { const l = $('#live'); if (l) { l.textContent = ''; setTimeout(() => { l.textContent = t; }, 30); } };

  function header() {
    const lb = $('#langBtn');
    lb.hidden = !S.profile;
    if (S.profile) lb.textContent = S.profile.lang.toUpperCase();
    const st = $('#streak');
    const on = S.profile && streakActive() && S.streak;
    st.innerHTML = on ? `${FLAME}${S.streak} dagen op rij` : '';
    st.classList.toggle('hot', !!on && S.last === today());
  }

  // ---------- tab bar ----------
  let tabbar = null;
  function renderTabs(show, active) {
    document.body.classList.toggle('has-tabbar', show);
    if (!show) { if (tabbar) tabbar.hidden = true; return; }
    const q = S.queue.length;
    const tabs = [['home', 'Start'], ['verbs', 'Werkwoorden'], ['review', q ? `Herhalen (${q})` : 'Herhalen'], ['stats', 'Voortgang']];
    if (!tabbar) {
      tabbar = document.createElement('nav');
      tabbar.className = 'tabbar';
      tabbar.setAttribute('aria-label', 'Hoofdmenu');
      document.body.appendChild(tabbar);
      tabbar.addEventListener('click', e => {
        const b = e.target.closest('[data-tab]');
        if (!b || b.disabled) return;
        const t = b.dataset.tab;
        if (t === 'home') { sess = null; view = null; render(); }
        else if (t === 'stats') { sess = null; view = 'stats'; render(); }
        else if (t === 'verbs') { view = null; startVerbs(); }
        else if (t === 'review') { view = null; startReview(); }
      });
      tabbar.addEventListener('keydown', e => {
        const k = e.key;
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(k) < 0) return;
        const list = Array.prototype.slice.call(tabbar.querySelectorAll('.tab:not(:disabled)'));
        let i = list.indexOf(document.activeElement);
        if (i < 0) return;
        i = k === 'Home' ? 0 : k === 'End' ? list.length - 1 : (i + (k === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
        list[i].focus(); e.preventDefault();
      });
    }
    tabbar.hidden = false;
    const had = tabbar.contains(document.activeElement) && document.activeElement.dataset.tab;
    tabbar.innerHTML = tabs.map(([k, l]) => `<button class="tab" data-tab="${k}" ${k === active ? 'aria-current="page"' : ''} ${k === 'review' && !q ? 'disabled' : ''}>
      <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>${l}</button>`).join('');
    if (had) { const t = tabbar.querySelector(`[data-tab=${had}]`); if (t && !t.disabled) t.focus(); }
  }

  // ---------- effects ----------
  function confetti() {
    if (reduced() || !document.body.animate) return;
    const box = document.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:50';
    const cols = ['#b94623', '#f2c230', '#6b8e3d', '#e2751f', '#5a9aa5'];
    for (let i = 0; i < 28; i++) {
      const p = document.createElement('i'), x = 50 + (Math.random() - .5) * 30, size = 6 + Math.random() * 6;
      p.style.cssText = `position:absolute;left:${x}%;top:35%;width:${size}px;height:${size * 1.5}px;background:${cols[i % cols.length]};border-radius:2px`;
      box.appendChild(p);
      const dx = (Math.random() - .5) * 360, dy = -80 - Math.random() * 120;
      p.animate([
        { transform: 'translate(0,0) rotate(0)', opacity: 1 },
        { transform: `translate(${dx / 2}px,${dy}px) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: .4 },
        { transform: `translate(${dx}px,${window.innerHeight * .6}px) rotate(${Math.random() * 720}deg)`, opacity: 0 }
      ], { duration: 1100 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'forwards' });
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 1800);
  }

  function fxResult() {
    const fb = $('.fb', app);
    if (!fb) return;
    const ok = fb.classList.contains('ok'), h = $('h3', fb);
    fb.removeAttribute('role'); // announced via the persistent #live region
    announce((ok ? 'Goed. ' : 'Niet juist. ') + (h ? h.textContent : ''));
    if (reduced()) return;
    const cls = ok ? 'bounce' : 'shake';
    fb.classList.add(cls);
    fb.addEventListener('animationend', () => fb.classList.remove(cls), { once: true });
    if (ok) confetti();
  }

  function animateCharts() {
    const arcs = app.querySelectorAll('.arc[data-v]'), bars = app.querySelectorAll('[data-h]'), hb = app.querySelectorAll('.hbar>i[data-w]');
    if (!arcs.length && !bars.length && !hb.length) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      arcs.forEach(a => a.setAttribute('stroke-dasharray', a.dataset.v + ' 100'));
      bars.forEach(b => b.style.setProperty('--h', b.dataset.h));
      hb.forEach(b => { b.style.width = b.dataset.w; });
    }));
  }

  let lastSig = '', lastSess = null;
  function transition() {
    const sig = (!S.profile || editing ? 'ob' : view || 'home') + '|' + (sess ? sess.i : '');
    const changed = sig !== lastSig || sess !== lastSess;
    lastSig = sig; lastSess = sess;
    if (!changed || reduced()) return;
    app.classList.remove('fx-in');
    void app.offsetWidth;
    app.classList.add('fx-in');
  }

  function setTheme(t) {
    if (t) document.documentElement.setAttribute('data-theme', t);
    const cur = document.documentElement.getAttribute('data-theme');
    const dark = cur ? cur === 'dark' : !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    const b = $('#themeBtn');
    b.setAttribute('aria-pressed', String(dark));
    b.textContent = dark ? '🌙' : '☀️';
    return dark;
  }

  function render() {
    header();
    transition();
    const inSession = !!sess, onboarding = !S.profile || editing;
    renderTabs(!onboarding && !inSession && view !== 'manage', view === 'stats' ? 'stats' : 'home');
    if (onboarding) renderOnboarding();
    else if (view === 'manage') { renderManage(); return; }
    else if (view === 'stats' && !sess) renderStats();
    else if (!sess) renderHome();
    else if (sess.i >= sess.steps.length) renderDone();
    else renderStep(sess.steps[sess.i]);
    const f = $('[data-focus]', app);
    if (f) f.focus({ preventScroll: false });
    window.scrollTo(0, 0);
  }

  const COFFEE = '<svg class="hero-art" viewBox="0 0 64 64" aria-hidden="true"><path d="M12 26h34v10a14 14 0 0 1-14 14h-6a14 14 0 0 1-14-14z" fill="#fffaf0" stroke="#3a2a20" stroke-width="3"/><path d="M46 29h4a6 6 0 0 1 0 12h-5" fill="none" stroke="#3a2a20" stroke-width="3"/><path d="M20 26h18" stroke="#6b3a1f" stroke-width="5"/><path d="M22 18c-3-4 3-6 0-10M32 18c-3-4 3-6 0-10" fill="none" stroke="#b94623" stroke-width="2.5" stroke-linecap="round"/></svg>';
  const VESPA = '<svg class="illus lg" viewBox="0 0 120 70" aria-hidden="true"><circle cx="26" cy="54" r="10" fill="#3a2a20"/><circle cx="96" cy="54" r="10" fill="#3a2a20"/><path d="M20 50c0-18 14-26 32-26h14c8 0 12 6 12 14v14H40z" fill="#5a9aa5"/><path d="M82 38l8-24h8" fill="none" stroke="#3a2a20" stroke-width="4" stroke-linecap="round"/><rect x="44" y="20" width="24" height="8" rx="4" fill="#b94623"/></svg>';
  const LEMON = '<svg class="illus sm" viewBox="0 0 64 64" aria-hidden="true"><ellipse cx="32" cy="36" rx="22" ry="16" transform="rotate(-20 32 36)" class="c-lemon"/><path class="c-leaf" d="M34 14c8-6 18-4 20 2-8 4-16 4-20-2z"/></svg>';

  // One phrase per calendar day, stable across reloads.
  function dailyPhrase() {
    const pl = pool();
    if (!pl.length) return null;
    const d = today();
    let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d.charCodeAt(i)) >>> 0;
    return pl[h % pl.length];
  }

  function renderOnboarding(focusId) {
    const levelNames = { A1: 'Beginner', A2: 'Basis', B1: 'Gevorderd', B2: 'Hoger gevorderd' };
    app.innerHTML = `
      ${VESPA}
      <h1 data-focus tabindex="-1">Benvenuto! 👋</h1>
      <p class="muted">Twee snelle keuzes en we beginnen. Je kunt ze altijd aanpassen.</p>
      <h2 id="lvl">Waar begin je?</h2>
      <div class="opts" role="group" aria-labelledby="lvl">
        ${LEVELS.map(l => `<button class="opt" id="ob-l-${l}" data-act="ob-level" data-v="${l}" aria-pressed="${ob.level === l}"><b>${l}</b><span>${levelNames[l]}</span></button>`).join('')}
      </div>
      <h2 id="foc">Waar wil je je op richten?</h2>
      <div class="opts" role="group" aria-labelledby="foc">
        ${Object.keys(FOCUSES).map(k => `<button class="opt" id="ob-f-${k}" data-act="ob-focus" data-v="${k}" aria-pressed="${ob.focus === k}"><b>${FOCUSES[k].label}</b><span>${FOCUSES[k].desc}</span></button>`).join('')}
      </div>
      <button class="btn block" data-act="ob-start" ${ob.level && ob.focus ? '' : 'disabled'}>Aan de slag</button>`;
    if (focusId) { const e = document.getElementById(focusId); if (e) e.focus(); }
  }

  function renderHome() {
    const p = S.profile, doneToday = S.last === today(), q = S.queue.length;
    const hp = dailyPhrase();
    app.innerHTML = `
      <h1 data-focus tabindex="-1">${doneToday ? 'Brava/o! Hai fatto la tua sessione.' : 'Ciao! Klaar voor vandaag?'}</h1>
      <p class="muted">${p.level} · ${FOCUSES[p.focus].label} · ongeveer 4 minuten</p>
      <div class="home-grid">
      ${hp ? `<section class="hero" aria-label="Zin van de dag"><div class="eyebrow">Zin van de dag</div>
        <p class="it" lang="it">${esc(hp.it)}</p><div class="tr">${esc(tr(hp))}</div>
        <div class="hero-actions">${waveBtn(hp.it, 'Beluister de zin van de dag')}</div>${COFFEE}</section>` : ''}
      <div class="home-side">
      <div class="card">
        <p>${doneToday ? 'Vandaag is af – alles extra is bonus.' : 'Eén zin, twee vertalingen, één zinspuzzel en een paar werkwoorden.'}</p>
        <button class="btn block" data-act="daily">${doneToday ? 'Nog even oefenen' : 'Start de sessie van vandaag'}</button>
      </div>
      <div class="row">
        <button class="btn ghost" data-act="verbs">Werkwoorden</button>
        <button class="btn ghost" data-act="review" ${q ? '' : 'disabled'}>Herhalen${q ? ` (${q})` : ''}</button>
      </div></div></div>
      <p class="muted small">${q ? 'Gemiste zinnen en werkwoorden wachten hier op je – geen haast.' : 'Niets te herhalen. Mooi!'}
        ${seenCounts()}</p>
      <p class="small"><button class="chip" data-act="stats">📊 Mijn voortgang</button> <button class="chip" data-act="manage">Werkwoorden toevoegen</button> <button class="chip" data-act="settings">Niveau of focus wijzigen</button></p>
      <p class="small muted">${online ? 'Voortgang wordt opgeslagen in de database.' : 'Offline-modus: voortgang wordt alleen in deze browser bewaard.'}</p>
      <p class="small muted">Hulp bij werkwoorden: <a href="https://coniugazione.reverso.net/coniugazione-italiano.html" target="_blank" rel="noopener">Reverso Coniugazione</a></p>`;
  }

  function seenCounts() {
    const keys = Object.keys(shown);
    const pv = keys.filter(k => k[0] === 'p').length, vv = keys.filter(k => k[0] === 'v').length;
    return pv + vv ? `<br>Tot nu toe gezien: ${pv} ${pv === 1 ? 'zin' : 'zinnen'}, ${vv} ${vv === 1 ? 'werkwoordvraag' : 'werkwoordvragen'}.` : '';
  }

  // ---------- add verbs ----------
  function parseVerbs(text) {
    const out = [], errors = [];
    text.split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
      const [inf, en, nl, level, ...flags] = line.split(';').map(x => x.trim());
      if (!/^[a-zàèéìòù]+(are|ere|ire|rre)$/i.test(inf || '')) { errors.push(`“${line}”: geen werkwoord in de infinitief`); return; }
      const v = { inf: inf.toLowerCase(), en: en || '', nl: nl || '', level: LEVELS.indexOf(level) >= 0 ? level : 'B1' };
      flags.forEach(f => {
        const [k, val] = f.split('=');
        if (f === 'isc') v.isc = true;
        else if (f === 'essere') v.aux = 'essere';
        else if (k === 'pp' && val) v.pp = val.trim();
        else if (TENSES[k] && val && val.split(',').length === 6) (v.forms = v.forms || {})[k] = val.split(',').map(x => x.trim()).join(',');
        else errors.push(`“${inf}”: “${f}” genegeerd`);
      });
      out.push(v);
    });
    return { out, errors };
  }

  async function saveVerbs(text) {
    const { out, errors } = parseVerbs(text);
    let msg = errors.map(e => `<p class="small">⚠ ${esc(e)}</p>`).join('');
    if (out.length) {
      if (!online) msg += '<p>Start de server om werkwoorden in de database op te slaan.</p>';
      else if (await api('/api/verbs', 'POST', out) === undefined) msg += '<p>Opslaan mislukt – draait de server?</p>';
      else {
        await loadContent();
        msg += `<div class="fb ok" role="status"><h3>${out.length} ${out.length > 1 ? 'werkwoorden' : 'werkwoord'} opgeslagen.</h3>
          <p class="small">Vormen worden met regels gegenereerd – controleer onregelmatige werkwoorden op Reverso:</p>
          <ul>${out.map(v => `<li><b>${esc(v.inf)}</b>: ${esc(conj(v, 'presente').join(', '))}
            – <a href="${reversoUrl(v.inf)}" target="_blank" rel="noopener">controleer op Reverso ↗</a></li>`).join('')}</ul></div>`;
      }
    }
    renderManage(msg);
  }

  function renderStats() {
    const tot = { p: { n: 0, w: 0 }, v: { n: 0, w: 0 } };
    Object.keys(shown).forEach(k => { const t = tot[k[0]]; if (t) { t.n += shown[k].times; t.w += shown[k].wrong; } });
    const n = tot.p.n + tot.v.n, bad = tot.p.w + tot.v.w, good = n - bad;
    const pct = n ? Math.round(good / n * 100) : 0;
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const e = (S.days || {})[dayStr(d)] || { ok: 0, bad: 0 };
      days.push({ lbl: d.toLocaleDateString('nl-NL', { weekday: 'short' }), ok: e.ok, bad: e.bad });
    }
    const max = Math.max(1, ...days.map(d => d.ok + d.bad));
    const bar = (d, i) => `<div class="vbar${i === 6 ? ' today' : ''}" title="${d.ok} goed, ${d.bad} fout"><i data-h="${(d.ok + d.bad) / max * 100}%" style="--h:0%"></i><span>${d.lbl}</span></div>`;
    const kind = (label, t) => `<li style="flex-wrap:wrap;gap:8px"><span>${label}</span><b>${t.n - t.w} goed · ${t.w} fout</b>
      <div class="hbar" style="flex-basis:100%" role="img" aria-label="${t.n ? Math.round((t.n - t.w) / t.n * 100) : 0}% goed"><i data-w="${t.n ? (t.n - t.w) / t.n * 100 : 0}%" style="width:0"></i></div></li>`;
    const dsum = days.map(d => `${d.lbl}: ${d.ok + d.bad}`).join(', ');
    app.innerHTML = `<h1 data-focus tabindex="-1">Mijn voortgang 📊</h1>
      <div class="card">
        <div class="donut-wrap">
          <div class="donut-box" role="img" aria-label="${pct}% goed"><svg class="donut-svg" viewBox="0 0 36 36" aria-hidden="true"><circle class="track" cx="18" cy="18" r="15.9" pathLength="100"/><circle class="arc" cx="18" cy="18" r="15.9" pathLength="100" stroke-dasharray="0 100" data-v="${pct}"/></svg><span class="donut-val">${pct}%</span></div>
          <ul class="legend"><li><i class="dot good"></i>${good} goed</li><li><i class="dot bad"></i>${bad} fout</li><li class="muted">${n} antwoorden in totaal</li></ul>
        </div>
      </div>
      <div class="tiles-row">
        <div class="stat"><b>${S.sessions || 0}</b><span>sessies</span></div>
        <div class="stat"><b>${streakActive() ? S.streak : 0}</b><span>dagen op rij</span></div>
        <div class="stat"><b>${Object.keys(shown).length}</b><span>verschillende vragen</span></div>
      </div>
      <div class="card"><h2 style="margin-top:0">Laatste 7 dagen</h2>
        <div class="vbars" role="img" aria-label="Antwoorden per dag, laatste 7 dagen. ${dsum}">${days.map(bar).join('')}</div></div>
      <ul class="kinds">${kind('Zinnen', tot.p)}${kind('Werkwoorden', tot.v)}</ul>
      ${online ? '' : `<div class="card"><h2 style="margin-top:0">Back-up</h2>
        <p class="small muted">Bewaar je voortgang in een bestand, bijvoorbeeld voordat je je browsergegevens wist of van telefoon wisselt.</p>
        <div class="row"><button class="btn ghost" data-act="export">Back-up opslaan</button>
        <button class="btn ghost" data-act="import">Back-up terugzetten</button></div>
        <input type="file" id="impfile" accept="application/json,.json" hidden>
        <p class="small" id="impmsg" role="status"></p></div>${backupsHtml()}`}
      <p class="center"><button class="btn block" data-act="home">Terug naar start</button></p>`;
    animateCharts();
  }

  function renderManage(msg) {
    app.innerHTML = `<h1 data-focus tabindex="-1">Werkwoorden toevoegen</h1>
      <p class="muted">Zoek een werkwoord op <a href="https://coniugazione.reverso.net/coniugazione-italiano.html" target="_blank" rel="noopener">Reverso Coniugazione</a> en voeg het hier toe. Eén werkwoord per regel:</p>
      <p class="small"><code>infinitief; Engels; Nederlands; niveau; opties…</code></p>
      <p class="small muted">Regelmatige werkwoorden hebben geen opties nodig. Mogelijke opties: <code>isc</code> (type capisco), <code>essere</code>, <code>pp=letto</code>,
        of een hele tijd zoals <code>presente=dico,dici,dice,diciamo,dite,dicono</code>.</p>
      <form id="mform">
        <label for="vtext" class="small muted">Werkwoorden</label>
        <textarea id="vtext" rows="6" style="width:100%;font:inherit;padding:10px;border:2px solid var(--line);border-radius:14px" placeholder="lavorare; to work; werken; A1&#10;dire; to say; zeggen; A2; pp=detto"></textarea>
        <div class="row"><button class="btn block" type="submit">Opslaan</button></div>
      </form>${msg || ''}
      <p class="small muted">${verbs.length} werkwoorden beschikbaar · <button class="chip" data-act="home">Terug</button></p>`;
    const f = $('[data-focus]', app); if (f) f.focus();
  }

  function progress() {
    const pct = Math.round(sess.i / sess.steps.length * 100);
    return `<div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"     aria-label="Voortgang van de sessie"><i style="width:${pct}%"></i></div>`;
  }
      const nextBtn = (label) => `<button class="btn block" data-act="next" data-focus>${label || 'Verder'}</button>`;
      const quit = `<p class="center"><button class="chip" data-act="home">Voor nu stoppen</button></p>`;
      const accents = `<div class="accents" role="group" aria-label="Letters met accent">${['à', 'è', 'é', 'ì', 'ò', 'ù'].map(c => `<button type="button" data-act="acc" data-c="${c}" aria-label="voeg ${c} in">${c}</button>`).join('')}</div>`;

  function renderStep(s) {
    ({ lesson: lessonView, translate: translateView, order: orderView, verb: verbView })[s.k](s);
  }

  function langChips() {
    return `<span role="group" aria-label="Vertaaltaal">
      <button class="chip" data-act="lang" data-v="en" aria-pressed="${S.profile.lang === 'en'}">EN</button>
      <button class="chip" data-act="lang" data-v="nl" aria-pressed="${S.profile.lang === 'nl'}">NL</button></span>`;
  }

  function lessonView(s) {
    const p = s.p;
    app.innerHTML = `${progress()}<div class="step-label">De zin van vandaag</div>
      <div class="card">
        <p class="it" lang="it" data-focus tabindex="-1">${esc(p.it)}</p>
        ${audioBar(p.it)}
        <p class="tr">${esc(tr(p))}</p>${langChips()}
        <div class="note">        <b>Goed om te weten:</b> ${esc(noteOf(p))}</div>
                <p class="small muted">Een natuurlijkere manier om het te zeggen: <i lang="it">${esc(p.alt)}</i>
                  <button class="chip" data-act="speak" data-text="${esc(p.alt)}" aria-label="Luister naar het alternatief">🔊</button></p>
              </div>${nextBtn("Begrepen – laten we oefenen")}${quit}`;
    speakSoon(p.it);
  }
  function speakSoon() {} // audio only on user action (browser autoplay rules)

  function translateView(s) {
    const p = s.p, r = s.result;
    app.innerHTML = `${progress()}<div class="step-label">${s.review ? 'Herhaling · ' : ''}Vertaal naar het Italiaans</div>
      <div class="card"><p class="it" ${r ? '' : 'data-focus tabindex="-1"'}>${esc(tr(p))}</p>${langChips()}</div>
      ${r ? feedbackTranslate(s) : `
      <form id="tform" autocomplete="off">
        <label for="ans" class="small muted">Jouw Italiaans</label>
        <input type="text" id="ans" lang="it" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
        ${accents}
        <div class="row"><button class="btn block"         type="submit">Controleer</button></div>
                <div class="row"><button type="button" class="chip" data-act="hint">Toon eerste woorden</button><span class="small muted" id="hint" aria-live="polite"></span></div>
      </form>`}${quit}`;
    if (!r) $('#ans').focus();
  }

  function diffWords(ans, target) {
    const t = norm(target).split(' '), a = norm(ans).split(' ').filter(Boolean);
    return { missing: t.filter(w => a.indexOf(w) < 0), extra: a.filter(w => t.indexOf(w) < 0) };
  }

  function checkTranslate(s, ans) {
    const p = s.p, targets = [p.it, p.alt];
    const na = norm(ans);
    const hit = targets.find(t => norm(t) === na);
    if (hit) {
      s.result = { ok: true, accentSlip: strict(hit) !== strict(ans), usedAlt: hit === p.alt && hit !== p.it, ans };
    } else {
      const d = targets.map(t => diffWords(ans, t)).sort((x, y) => (x.missing.length + x.extra.length) - (y.missing.length + y.extra.length))[0];
      s.result = { ok: false, ans, d, close: d.missing.length + d.extra.length <= 2 };
    }
    record(s, s.result.ok);
  }

  function feedbackTranslate(s) {
    const p = s.p, r = s.result;
    if (r.ok) return `<div class="fb ok" role="status"><h3>Perfetto! 🎉</h3>
      ${r.accentSlip ? '<p>Let op de accenten – in het Italiaans geven ze klemtoon en betekenis aan (bv. «è» is "is", «e» is "en").</p>' : ''}
      <p>Voorbeeldzin: <b lang="it">${esc(p.it)}</b></p>
      <p class="small">Natuurlijk alternatief: <i lang="it">${esc(p.alt)}</i></p></div>
      ${audioBar(p.it)}${nextBtn()}`;
    const bits = [];
    if (r.d.missing.length) bits.push(`Ontbreekt: ${r.d.missing.map(w => `<mark>${esc(w)}</mark>`).join(' ')}`);
    if (r.d.extra.length) bits.push(`Niet nodig / anders: ${r.d.extra.map(w => `<mark>${esc(w)}</mark>`).join(' ')}`);
    return `<div class="fb no" role="status"><h3>${r.close ? 'Bijna!' : 'Nog niet helemaal – zo leer je.'}</h3>
      <p>Jij schreef: <i>${esc(r.ans || '(niets)')}</i></p>
      <p>Juist: <b lang="it">${esc(p.it)}</b></p>
      <p class="small">Natuurlijk alternatief: <i lang="it">${esc(p.alt)}</i></p>
      <ul>${bits.map(b => `<li>${b}</li>`).join('')}</ul>
      <p class="small"><b>Waarom:</b> ${esc(noteOf(p))}</p>
      <p class="small muted">Deze komt later terug.</p></div>
      ${audioBar(p.it)}${nextBtn()}`;
  }

  // --- ordering ---
  function orderView(s) {
    const p = s.p;
    if (!s.tiles) {
      const words = p.it.split(' ');
      s.tiles = shuffle(words.map((w, i) => ({ w, i })));
      if (s.tiles.map(t => t.w).join(' ') === p.it) s.tiles.reverse();
      s.picked = [];
    }
    app.innerHTML = `${progress()}<div class="step-label">Zet de woorden in de juiste volgorde</div>
      <div class="card"><p class="it" data-focus tabindex="-1">${esc(tr(p))}</p>${langChips()}</div>
      <div id="otray" class="tray"       aria-label="Jouw zin" aria-live="polite"></div>
            <div id="obank" class="tray" style="border-style:solid" aria-label="Woordenbak"></div>
      <div id="oact"></div>${quit}`;
    drawOrder();
  }
  function drawOrder(focusSel) {
    const s = sess.steps[sess.i], p = s.p, r = s.result;
    $('#otray').innerHTML = s.picked.map((ti, n) => `<button class="tile" data-act="unpick" data-n="${n}" ${r ? 'disabled' : ''}>${esc(s.tiles[ti].w)}</button>`).join('');
    $('#obank').innerHTML = s.tiles.map((t, ti) => `<button class="tile ${s.picked.indexOf(ti) >= 0 ? 'used' : ''}" id="tile${ti}" data-act="pick" data-ti="${ti}" ${s.picked.indexOf(ti) >= 0 || r ? 'tabindex="-1" disabled' : ''}>${esc(t.w)}</button>`).join('');
    if (!r) {
      $('#oact').innerHTML = `<div class="row"><button class="btn block" data-act="ocheck" ${s.picked.length === s.tiles.length ?       '' : 'disabled'}>Controleer</button></div>`;
    } else if (r.ok) {
            $('#oact').innerHTML = `<div class="fb ok" role="status"><h3>Bellissimo! 🎉</h3><p lang="it"><b>${esc(p.it)}</b></p><p class="small">${esc(noteOf(p))}</p></div>${audioBar(p.it)}${nextBtn()}`;
    } else {
            $('#oact').innerHTML = `<div class="fb no" role="status"><h3>Bijna – woordvolgorde is lastig.</h3>
              <p>Jij maakte: <i>${esc(s.picked.map(i => s.tiles[i].w).join(' '))}</i></p>
              <p>Juist: <b lang="it">${esc(p.it)}</b></p><p class="small"><b>Waarom:</b> ${esc(noteOf(p))}</p>
              <p class="small muted">Deze komt later terug.</p></div>${audioBar(p.it)}${nextBtn()}`;
    }
    if (focusSel) { const e = $(focusSel); if (e && !e.disabled) e.focus(); else { const f = $('#otray .tile, #obank .tile:not(.used)'); if (f) f.focus(); } }
    if (r) { const n = $('[data-act=next]'); if (n) n.focus(); }
  }

  // --- verbs ---
  function verbView(s) {
    const v = verbByInf(s.inf), t = TENSES[s.tense], r = s.result;
    app.innerHTML = `${progress()}<div class="step-label">${s.review ? 'Herhaling · ' : ''}Vervoeging</div>
      <div class="card">
        <p class="it" data-focus tabindex="-1">${esc(v.inf)} <span class="muted small">        ${esc(v.nl || v.en)}</span></p>
                <p class="tr">${t.label} <span class="muted small">(${esc(t.nl)})</span></p>
        <p class="it"><span class="muted">${PRONOUNS[s.pi]}</span> ${r ? `<b>${esc(conj(v, s.tense)[s.pi])}</b>` : '…'}</p>
      </div>
      ${r ? feedbackVerb(s, v) : `
      <form id="vform" autocomplete="off">
        <label for="ans" class="small muted">Typ de vorm (zonder “${PRONOUNS[s.pi]}”)</label>
        <input type="text" id="ans" lang="it" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
        ${accents}
        <button class="btn block"         type="submit">Controleer</button>
      </form>`}${quit}`;
    if (!r) $('#ans').focus();
  }
  function checkVerb(s, ans) {
    const v = verbByInf(s.inf);
    const a = ans.toLowerCase().trim().replace(/^(io|tu|lui|lei|lui\/lei|noi|voi|loro)\s+/, '');
    const targets = accepted(v, s.tense, s.pi);
    const ok = targets.some(t => norm(t) === norm(a));
    s.result = { ok, ans, accentSlip: ok && targets.every(t => t !== a.replace(/\s+/g, ' ')) };
    record(s, ok);
  }
  function feedbackVerb(s, v) {
    const r = s.result, f = conj(v, s.tense);
    const table = `<table aria-label="${esc(v.inf)} ${TENSES[s.tense].label}">${PRONOUNS.map((p, i) => `<tr class="${i === s.pi ? 'hit' : ''}"><td>${p}</td><td>${esc(f[i])}</td></tr>`).join('')}</table>`;
    return `<div class="fb ${r.ok ? 'ok' : 'no'}" role="status">
      <h3>${r.ok ? 'Esatto! ✅' :       `Niet deze keer – het is “${esc(f[s.pi])}”.`}</h3>
            ${r.ok && r.accentSlip ? '<p>Let op het accent: het verandert het woord.</p>' : ''}
            ${!r.ok ? `<p>Jij schreef: <i>${esc(r.ans || '(niets)')}</i></p><p class="small muted">Deze komt later terug.</p>` : ''}
      ${table}
            <p class="small"><a href="${reversoUrl(v.inf)}" target="_blank" rel="noopener">Alle vormen van “${esc(v.inf)}” op Reverso ↗</a></p></div>
      ${audioBar(PRONOUNS[s.pi].split('/')[0] + ' ' + f[s.pi])}${nextBtn()}`;
  }

  function record(s, ok) {
    const k = stepKey(s);
    markShown(k, s.k === 'verb' ? 'verb' : 'phrase', ok);
    if (ok) delQ(k); else { addQ(k); sess.missed++; }
    const d = (S.days = S.days || {}), t = (d[today()] = d[today()] || { ok: 0, bad: 0 });
    if (ok) t.ok++; else t.bad++;
    save();
  }

  function renderDone() {
    if (sess.daily) markToday();
    S.sessions = (S.sessions || 0) + 1; save(); backupNow();
    header();
    const q = S.queue.length;
    app.innerHTML = `<div class="big" aria-hidden="true">${VESPA}</div>
      <h1 data-focus tabindex="-1" style="text-align:center">      ${sess.daily ? 'Bravo! Sessie voltooid.' : 'Goed gedaan!'}</h1>
            <p style="text-align:center" class="muted">${sess.missed ? `${sess.missed} ${sess.missed > 1 ? 'onderdelen' : 'onderdeel'} bewaard voor rustige herhaling.` : 'Alles goed – splendido!'}
            ${sess.daily && S.streak ? `<br>${S.streak} dagen op rij. A domani!` : ''}</p>
            <button class="btn block" data-act="home">Terug naar start</button>
            ${q ? `<div class="row"><button class="btn ghost block" data-act="review">Nu herhalen (${q})</button></div>` : ''}`;
    const missed = sess.missed;
    sess = null;
    if (!missed) confetti();
  }

  // ---------- events ----------
  function advance() { sess.i++; render(); }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    const s = sess && sess.steps[sess.i];
    switch (act) {
      case 'speak': speak(b.dataset.text, b); break;
      case 'slow': slow = !slow; document.querySelectorAll('[data-act=slow]').forEach(x => x.setAttribute('aria-pressed', slow)); break;
      case 'lang': setLang(b.dataset.v, b); break;
      case 'ob-level': ob.level = b.dataset.v; renderOnboarding(b.id); break;
      case 'ob-focus': ob.focus = b.dataset.v; renderOnboarding(b.id); break;
      case 'ob-start':
        S.profile = { level: ob.level, focus: ob.focus, lang: (S.profile && S.profile.lang) || 'nl' };
        editing = false; save(); render(); break;
      case 'settings': ob = { level: S.profile.level, focus: S.profile.focus }; sess = null; editing = true; render(); break;
      case 'daily': startDaily(); break;
      case 'review': startReview(); break;
      case 'verbs': startVerbs(); break;
      case 'home': sess = null; view = null; render(); break;
      case 'manage': view = 'manage'; render(); break;
      case 'stats': view = 'stats'; render(); break;
      case 'export':
        downloadJson({ app: 'ciaobella', v: 1, state: S, shown }, 'ciaobella-backup-' + today() + '.json');
        $('#impmsg').textContent = 'Back-up opgeslagen in je downloads.'; break;
      case 'dlbackup': {
        const lb = readBackups()[0];
        if (lb) downloadJson({ app: 'ciaobella', v: 1, state: lb.state, shown: lb.shown }, 'ciaobella-backup-' + lb.t.slice(0, 10) + '.json');
        break;
      }
      case 'restore': {
        const bk = readBackups()[+b.dataset.i];
        if (!bk || !confirm('Back-up van ' + fmtBackup(bk) + ' terugzetten? Je huidige voortgang wordt eerst als back-up bewaard.')) break;
        const data = { app: 'ciaobella', v: 1, state: bk.state, shown: bk.shown };
        try {
          backupNow();
          applyBackup(data); render();
          const m = $('#impmsg'); if (m) m.textContent = 'Back-up teruggezet.';
          announce('Back-up teruggezet.');
        } catch (x) { const m = $('#impmsg'); if (m) m.textContent = 'Terugzetten is niet gelukt.'; }
        break;
      }
      case 'import': $('#impfile').click(); break;
      case 'next': advance(); break;
      case 'acc': { const i = $('#ans'); if (i) { const st = i.selectionStart, en = i.selectionEnd; i.setRangeText(b.dataset.c, st, en, 'end'); i.focus(); } break; }
      case 'hint': { const w = s.p.it.split(' '); $('#hint').textContent = w.slice(0, Math.min(2, w.length)).join(' ') + ' …'; break; }
      case 'pick': s.picked.push(+b.dataset.ti); drawOrder('#otray .tile:last-child'); break;
      case 'unpick': { const ti = s.picked.splice(+b.dataset.n, 1)[0]; drawOrder('#tile' + ti); break; }
      case 'ocheck': {
        const built = s.picked.map(i => s.tiles[i].w).join(' ');
        s.result = { ok: strict(built) === strict(s.p.it) };
        record(s, s.result.ok); drawOrder(); fxResult(); break;
      }
    }
  });

  function setLang(l, btn) {
    if (!S.profile) return;
    S.profile.lang = l; save();
    const id = btn && btn.dataset && btn.dataset.act === 'lang' ? l : null;
    render();
    if (id) { const e = $(`[data-act=lang][data-v=${id}]`); if (e) e.focus(); }
  }

  document.addEventListener('change', e => {
    if (e.target.id !== 'impfile' || !e.target.files[0]) return;
    const rd = new FileReader();
    rd.onload = () => {
      const msg = $('#impmsg');
      try {
        const d = JSON.parse(rd.result);
        applyBackup(d); render();
      } catch (x) { msg.textContent = 'Dit is geen geldige CiaoBella-back-up.'; }
    };
    rd.readAsText(e.target.files[0]);
  });

  document.addEventListener('submit', e => {
    e.preventDefault();
    const s = sess && sess.steps[sess.i];
    const val = ($('#ans') || {}).value || '';
    if (e.target.id === 'tform') { checkTranslate(s, val); translateView(s); fxResult(); }
    if (e.target.id === 'vform') { checkVerb(s, val); verbView(s); fxResult(); }
    if (e.target.id === 'mform') saveVerbs($('#vtext').value);
    const n = $('[data-act=next]'); if (n) n.focus();
  });

  $('#homeBtn').addEventListener('click', () => { sess = null; view = null; editing = false; render(); });
  $('#langBtn').addEventListener('click', () => { if (S.profile) setLang(S.profile.lang === 'en' ? 'nl' : 'en'); });
  $('#themeBtn').addEventListener('click', () => {
    const dark = setTheme(setTheme() ? 'light' : 'dark');
    try { localStorage.setItem('ciaobella.theme', dark ? 'dark' : 'light'); } catch (e) {}
  });
  setTheme();

  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  boot();
})();

