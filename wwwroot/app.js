(function () {
  'use strict';
  const KEY = 'ciaobella.v1';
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
    render();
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
  function speak(text) {
    if (!('speechSynthesis' in window)) { alert('Audio wordt niet ondersteund in deze browser.'); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'it-IT';
    u.rate = slow ? 0.55 : 0.95;
    const v = speechSynthesis.getVoices().find(x => x.lang && x.lang.replace('_', '-').toLowerCase() === 'it-it');
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  const audioBar = text => `<div class="row" role="group" aria-label="Audio">
    <button class="btn ghost" data-act="speak" data-text="${esc(text)}">🔊 Luister</button>
    <button class="chip" data-act="slow" aria-pressed="${slow}">🐢 Langzaam</button></div>`;
  const noteOf = p => NOTES_NL[p.id] || p.note;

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
  function header() {
    const lb = $('#langBtn');
    lb.hidden = !S.profile;
    if (S.profile) lb.textContent = S.profile.lang.toUpperCase();
    const st = $('#streak');
    st.textContent = S.profile && streakActive() && S.streak ? `🔥 ${S.streak} dagen op rij` : '';
  }

  function render() {
    header();
    if (!S.profile || editing) renderOnboarding();
    else if (view === 'manage') { renderManage(); return; }
    else if (view === 'stats' && !sess) renderStats();
    else if (!sess) renderHome();
    else if (sess.i >= sess.steps.length) renderDone();
    else renderStep(sess.steps[sess.i]);
    const f = $('[data-focus]', app);
    if (f) f.focus({ preventScroll: false });
    window.scrollTo(0, 0);
  }

  function renderOnboarding(focusId) {
    const levelNames = { A1: 'Beginner', A2: 'Basis', B1: 'Gevorderd', B2: 'Hoger gevorderd' };
    app.innerHTML = `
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
    app.innerHTML = `
      <h1 data-focus tabindex="-1">${doneToday ? 'Brava/o! Hai fatto la tua sessione.' : 'Ciao! Klaar voor vandaag?'}</h1>
      <p class="muted">${p.level} · ${FOCUSES[p.focus].label} · ongeveer 4 minuten</p>
      <div class="card">
        <p>${doneToday ? 'Vandaag is af – alles extra is bonus.' : 'Eén zin, twee vertalingen, één zinspuzzel en een paar werkwoorden.'}</p>
        <button class="btn block" data-act="daily">${doneToday ? 'Nog even oefenen' : 'Start de sessie van vandaag'}</button>
      </div>
      <div class="row">
        <button class="btn ghost" data-act="verbs">Werkwoorden</button>
        <button class="btn ghost" data-act="review" ${q ? '' : 'disabled'}>Herhalen${q ? ` (${q})` : ''}</button>
      </div>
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
    const bar = (a, b) => `<div class="col" title="${a} goed, ${b} fout"><span class="num">${a + b || ''}</span>
      <div class="stack"><i class="bad" style="height:${b / max * 100}%"></i><i class="good" style="height:${a / max * 100}%"></i></div></div>`;
    const kind = (label, t) => `<li><span>${label}</span><b>${t.n - t.w} goed · ${t.w} fout</b></li>`;
    app.innerHTML = `<h1 data-focus tabindex="-1">Mijn voortgang 📊</h1>
      <div class="card">
        <div class="donut-wrap">
          <div class="donut" role="img" aria-label="${pct}% goed" style="--p:${pct * 3.6}deg"><b>${pct}%</b></div>
          <ul class="legend"><li><i class="dot good"></i>${good} goed</li><li><i class="dot bad"></i>${bad} fout</li><li class="muted">${n} antwoorden in totaal</li></ul>
        </div>
      </div>
      <div class="tiles-row">
        <div class="stat"><b>${S.sessions || 0}</b><span>sessies</span></div>
        <div class="stat"><b>${streakActive() ? S.streak : 0}</b><span>dagen op rij</span></div>
        <div class="stat"><b>${Object.keys(shown).length}</b><span>verschillende vragen</span></div>
      </div>
      <div class="card"><h2 style="margin-top:0">Laatste 7 dagen</h2>
        <div class="bars" role="img" aria-label="Antwoorden per dag, laatste 7 dagen">${days.map(d => bar(d.ok, d.bad)).join('')}</div>
        <div class="bars lbls">${days.map(d => `<span>${d.lbl}</span>`).join('')}</div></div>
      <ul class="kinds">${kind('Zinnen', tot.p)}${kind('Werkwoorden', tot.v)}</ul>
      ${online ? '' : `<div class="card"><h2 style="margin-top:0">Back-up</h2>
        <p class="small muted">Bewaar je voortgang in een bestand, bijvoorbeeld voordat je je browsergegevens wist of van telefoon wisselt.</p>
        <div class="row"><button class="btn ghost" data-act="export">Back-up opslaan</button>
        <button class="btn ghost" data-act="import">Back-up terugzetten</button></div>
        <input type="file" id="impfile" accept="application/json,.json" hidden>
        <p class="small" id="impmsg" role="status"></p></div>`}
      <p class="center"><button class="btn block" data-act="home">Terug naar start</button></p>`;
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
    S.sessions = (S.sessions || 0) + 1; save();
    header();
    const q = S.queue.length;
    app.innerHTML = `<div class="big" aria-hidden="true">🍝</div>
      <h1 data-focus tabindex="-1" style="text-align:center">      ${sess.daily ? 'Bravo! Sessie voltooid.' : 'Goed gedaan!'}</h1>
            <p style="text-align:center" class="muted">${sess.missed ? `${sess.missed} ${sess.missed > 1 ? 'onderdelen' : 'onderdeel'} bewaard voor rustige herhaling.` : 'Alles goed – splendido!'}
            ${sess.daily && S.streak ? `<br>${S.streak} dagen op rij. A domani!` : ''}</p>
            <button class="btn block" data-act="home">Terug naar start</button>
            ${q ? `<div class="row"><button class="btn ghost block" data-act="review">Nu herhalen (${q})</button></div>` : ''}`;
    sess = null;
  }

  // ---------- events ----------
  function advance() { sess.i++; render(); }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    const s = sess && sess.steps[sess.i];
    switch (act) {
      case 'speak': speak(b.dataset.text); break;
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
      case 'export': {
        const blob = new Blob([JSON.stringify({ app: 'ciaobella', v: 1, state: S, shown })], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'ciaobella-backup-' + today() + '.json';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        $('#impmsg').textContent = 'Back-up opgeslagen in je downloads.'; break;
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
        record(s, s.result.ok); drawOrder(); break;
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
        if (d.app !== 'ciaobella' || !d.state || !d.state.profile || typeof d.shown !== 'object') throw 0;
        S = Object.assign({ profile: null, queue: [], streak: 0, last: null }, d.state);
        shown = d.shown;
        try { localStorage.setItem(SHOWN_KEY, JSON.stringify(shown)); } catch (x) {}
        save(); render();
      } catch (x) { msg.textContent = 'Dit is geen geldige CiaoBella-back-up.'; }
    };
    rd.readAsText(e.target.files[0]);
  });

  document.addEventListener('submit', e => {
    e.preventDefault();
    const s = sess && sess.steps[sess.i];
    const val = ($('#ans') || {}).value || '';
    if (e.target.id === 'tform') { checkTranslate(s, val); translateView(s); }
    if (e.target.id === 'vform') { checkVerb(s, val); verbView(s); }
    if (e.target.id === 'mform') saveVerbs($('#vtext').value);
    const n = $('[data-act=next]'); if (n) n.focus();
  });

  $('#homeBtn').addEventListener('click', () => { sess = null; view = null; editing = false; render(); });
  $('#langBtn').addEventListener('click', () => { if (S.profile) setLang(S.profile.lang === 'en' ? 'nl' : 'en'); });

  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  boot();
})();

