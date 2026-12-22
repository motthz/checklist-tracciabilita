/* Interfaccia. I dati vivono in `db`, ogni modifica viene salvata subito su disco. */
(function () {
  'use strict';
  const E = window.Engine, $ = s => document.querySelector(s);
  const token = new URLSearchParams(location.search).get('t') || '';
  // Nell'exe la pagina riceve un token e salva su disco. Senza token è l'anteprima online: stessi file, dati solo in questo browser.
  const online = !token, KEY = 'checklist:';
  const TYPES = { number: 'Numero', text: 'Testo', date: 'Data', list: 'Lista di lotti', time: 'Ora', bool: 'Sì o no', choice: 'Scelta tra più voci' };
  const DEFAULTS = { id: 'app', company: '', logo: '', accent: '#0f5c6e', theme: 'auto', zoom: '1', pos: 'Positivo', neg: 'Negativo', wait: 'Non presente', guide: false, dates: 'both', last: '', started: false, update: true, seen: '' };
  let db = { checklists: [], configs: [], set: Object.assign({}, DEFAULTS), dir: '' };
  let cur = null;      // checklist aperta
  let open = null;     // calcolo con i dettagli visibili
  let draft = null;    // calcolo in modifica: { id, isNew, name, formula, ... } con le formule in forma leggibile
  let query = '';

  // ---------- Date ----------
  // dates: 'both' = data e settimana, 'date' = solo data, 'week' = solo settimana
  function weekText(d, year) { const { w, y } = E.weekOf(d); return 'sett. ' + w + (year || y !== new Date(d.n * 864e5).getUTCFullYear() ? ' del ' + y : ''); }
  function V(v, dec, unit) {
    if (v instanceof E.List) return few(v.items.map(x => V(x)), '; ');
    if (!(v instanceof E.Day) || db.set.dates === 'date') return E.fmtVal(v, dec, unit);
    return db.set.dates === 'week' ? weekText(v, true) : E.fmtVal(v) + ' (' + weekText(v) + ')';
  }
  // Numero della settimana accanto a un campo data, aggiornato mentre si scrive
  function weekTag(inp) {
    if (inp.type !== 'date' || db.set.dates === 'date') return null;
    const s = h('span', { class: 'week' }), upd = () => { const d = E.dayFromISO(inp.value); s.textContent = d ? weekText(d) : ''; };
    inp.addEventListener('input', upd); upd(); return s;
  }

  // ---------- Costruzione degli elementi ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat(9).filter(x => x != null && x !== false));
    if (tag === 'select' && attrs && attrs.value != null) el.value = attrs.value;
    return el;
  }
  const btn = (label, fn, cls, x) => h('button', Object.assign({ type: 'button', class: 'btn ' + (cls || ''), onclick: fn }, x), label);
  const ico = (sym, name, fn, off) => h('button', { type: 'button', class: 'ico', title: name, 'aria-label': name, onclick: fn, disabled: off }, sym);
  // Icone semplici, disegnate a tratto
  const svg = d => { const t = document.createElement('template'); t.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">' + d + '</svg>'; return t.content.firstChild; };
  const SUN = '<circle cx="10" cy="10" r="3.6"/><path d="M10 1.8v2M10 16.2v2M1.8 10h2M16.2 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4"/>', MOON = '<path d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7Z" stroke-linejoin="round"/>';
  const HELP = '<circle cx="10" cy="10" r="8"/><path d="M7.6 7.7a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1 .8-1 1.6M10 14.2v.1"/>';
  const labeled = (text, el) => h('label', {}, text, el);

  // ---------- Salvataggio ----------
  const pending = new Map(); let chain = Promise.resolve(), failed = '';
  function browserStore(method, url, body) {
    const k = KEY + url.replace('/api/doc/', '');
    if (method === 'PUT') localStorage.setItem(k, body);
    else if (method === 'DELETE') localStorage.removeItem(k);
    else {
      const o = { dir: 'questo browser (anteprima online)', settings: [], checklists: [], configs: [], unreadable: [] };
      try {
        for (const x of Object.keys(localStorage)) if (x.startsWith(KEY)) { try { o[x.slice(KEY.length).split('/')[0]].push(JSON.parse(localStorage[x])); } catch (e) { o.unreadable.push(x); } }
      } catch (e) { /* archivio del browser non disponibile: si parte dall'esempio */ }
      return { json: () => o };
    }
  }
  const call = async (method, url, body) => online ? browserStore(method, url, body) : fetch(url, { method, headers: { 'X-Token': token }, body, keepalive: !!body && body.length < 60000 })
    .then(async r => { if (!r.ok) throw new Error(await r.text()); return r; });
  function flush() {
    for (const [url, get] of pending) {
      pending.delete(url);
      const body = JSON.stringify(get());
      chain = chain.then(() => call('PUT', url, body)).then(() => setFailed(''), e => { if (!pending.has(url)) pending.set(url, get); setFailed(e.message || 'errore sconosciuto'); });
    }
    return chain;
  }
  let timer;
  function later() { clearTimeout(timer); timer = setTimeout(flush, 200); }
  function setFailed(m) {
    if (m) { clearTimeout(timer); timer = setTimeout(flush, 5000); }
    if (m === failed) return; failed = m;
    const old = $('.alarm'); if (old) old.remove();
    if (m) $('#app').prepend(h('div', { class: 'alarm', role: 'alert' }, 'Non riesco a salvare. Ci riprovo da solo, tu non chiudere il programma. (' + m.trim() + ')'));
  }
  function save(c = cur, kind = 'checklists') { c.updated = new Date().toISOString(); pending.set('/api/doc/' + kind + '/' + c.id, () => c); later(); }
  function saveSet() { pending.set('/api/doc/settings/app', () => db.set); later(); }
  function drop(c, kind = 'checklists') { const u = '/api/doc/' + kind + '/' + c.id; pending.delete(u); chain = chain.then(() => call('DELETE', u)).catch(e => toast('Non riesco a eliminarla: ' + e.message)); }
  addEventListener('pagehide', flush);
  document.addEventListener('change', () => { if (pending.size) flush(); });

  // ---------- Messaggi, finestre, menu ----------
  let toastT;
  function hideToast() { clearTimeout(toastT); $('#toast').removeAttribute('popover'); $('#toast').replaceChildren(); }
  function toast(msg, undo, ms) {
    const t = $('#toast'), hide = hideToast; hide();
    t.append(msg, ...(undo ? [h('button', { type: 'button', class: 'link', onclick: () => { hide(); undo(); } }, 'Annulla')] : []));
    // Con una finestra aperta l'avviso le va messo sopra, altrimenti resta coperto.
    if ($('dialog[open]')) { t.popover = 'manual'; t.showPopover(); }
    toastT = setTimeout(hide, ms || (undo ? 9000 : 4000));
  }
  function modal(title, ...body) {
    const d = h('dialog', { onclose: () => d.remove() }, h('h2', {}, title), ...body);
    $('#stage').append(d); d.showModal(); return d;
  }
  let closeMenu = () => {};
  function menu(anchor, cls, kids) {
    closeMenu();
    const m = h('div', { class: 'menu ' + cls }, kids), r = anchor.getBoundingClientRect();
    const st = $('#stage'), o = st.getBoundingClientRect(), z = scale || 1, W = scale ? 1280 : innerWidth, H = scale ? 800 : innerHeight;
    const right = (r.right - o.left) / z, top = (r.top - o.top) / z, bottom = (r.bottom - o.top) / z;
    st.append(m);
    m.style.left = Math.max(8, Math.min(right - m.offsetWidth, W - m.offsetWidth - 8)) + 'px';
    m.style.top = Math.max(8, bottom + 4 + m.offsetHeight > H ? top - m.offsetHeight - 4 : bottom + 4) + 'px';
    const out = e => { if (!m.contains(e.target)) closeMenu(); }, esc = e => { if (e.key === 'Escape') closeMenu(); };
    const arm = setTimeout(() => document.addEventListener('mousedown', out)); document.addEventListener('keydown', esc);
    // Togliere il menu fa scattare il salvataggio del campo in cui si scriveva, che può ridisegnare tutto.
    closeMenu = () => { closeMenu = () => {}; clearTimeout(arm); document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc); const a = document.activeElement; if (m.contains(a)) { a.blur(); if (anchor.isConnected) anchor.focus({ preventScroll: true }); } m.remove(); };
    const f = m.querySelector('input,select,button'); if (f) f.focus();
    if (cls === 'list') m.addEventListener('keydown', e => {
      const b = [...m.children], i = b.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[e.key];
      if (to != null) { e.preventDefault(); b.at(to % b.length).focus(); }
    });
  }
  const actions = (anchor, list) => menu(anchor, 'list', list.filter(Boolean).map(([t, fn, bad]) => h('button', { type: 'button', class: bad ? 'bad' : '', onclick: () => { closeMenu(); fn(); } }, t)));

  // ---------- Dimensioni ----------
  // Online, su schermi piccoli, si vede la finestra di Windows (1280x800) in scala invece di una versione da telefono.
  let scale = 0, fit = 1;
  function resize() {
    const r = document.documentElement, mini = online && innerWidth < 1100, wasFit = !scale || Math.abs(scale - fit) < .001;
    r.classList.toggle('mini', mini);
    const w = innerWidth / db.set.zoom; // con il testo grande lo spazio finisce prima
    r.classList.toggle('mid', !mini && w <= 1080); r.classList.toggle('narrow', !mini && w <= 860);
    if (!mini) { scale = 0; $('#stage').style.transform = $('#sizer').style.cssText = ''; r.style.removeProperty('--scale'); return; }
    fit = Math.min(1, innerWidth / 1280); zoomTo(wasFit ? fit : scale);
  }
  function zoomTo(z, x, y) {
    const v = $('#view'), old = scale || z; if (x == null) { x = v.clientWidth / 2; y = v.clientHeight / 2; }
    scale = Math.max(fit, Math.min(1.5, z));
    const X = (v.scrollLeft + x) / old, Y = (v.scrollTop + y) / old;
    $('#stage').style.transform = 'scale(' + scale + ')'; $('#sizer').style.cssText = `width:${1280 * scale}px;height:${800 * scale}px`;
    for (const [n, w] of [['--scale', 580], ['--scale-guide', 660], ['--scale-wide', 910]]) document.documentElement.style.setProperty(n, Math.min(1, innerWidth * .96 / w, innerHeight * .96 / (n === '--scale-guide' ? 520 : 760)));
    v.scrollLeft = X * scale - x; v.scrollTop = Y * scale - y;
  }
  if (online) {
    document.body.prepend(h('div', { id: 'zoom' }, h('span', {}, 'Così è su Windows. Per ingrandire usa due dita o i pulsanti.'),
      h('button', { type: 'button', 'aria-label': 'Rimpicciolisci', onclick: () => zoomTo(scale / 1.5) }, '−'), h('button', { type: 'button', onclick: () => zoomTo(fit) }, 'Intera'), h('button', { type: 'button', 'aria-label': 'Ingrandisci', onclick: () => zoomTo(scale * 1.5) }, '+')));
    let g = null; const v = $('#view'), dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    v.addEventListener('touchstart', e => { if (scale && e.touches.length === 2) g = { d: dist(e.touches), z: scale }; }, { passive: true });
    v.addEventListener('touchmove', e => {
      if (!g || e.touches.length !== 2) return; e.preventDefault();
      const b = v.getBoundingClientRect(), t = e.touches; zoomTo(g.z * dist(t) / g.d, (t[0].clientX + t[1].clientX) / 2 - b.left, (t[0].clientY + t[1].clientY) / 2 - b.top);
    }, { passive: false });
    v.addEventListener('touchend', () => { g = null; });
  }
  addEventListener('resize', resize); resize(); $('#app').tabIndex = -1;

  // ---------- Aspetto ----------
  function look() {
    const s = db.set, r = document.documentElement, n = parseInt(s.accent.slice(1), 16);
    const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
    const L = .2126 * lin(n >> 16) + .7152 * lin(n >> 8 & 255) + .0722 * lin(n & 255);
    r.style.setProperty('--accent', s.accent); r.style.setProperty('--on-accent', L > .18 ? '#0b1618' : '#fff'); r.style.setProperty('--zoom', s.zoom); resize();
    // Un colore troppo chiaro va bene per i pulsanti pieni, ma non per le scritte sul bianco: lì si scurisce.
    let k = 1; const dim = q => [n >> 16, n >> 8 & 255, n & 255].map(v => Math.round(v * q)), lum = c => .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]);
    while (k > 0 && 1 / (lum(dim(k)) + .05) * .95 < 5) k -= .05;
    r.style.setProperty('--ink-accent', 'rgb(' + dim(k) + ')');
    r.dataset.look = s.theme === 'auto' ? r.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') : s.theme;
  }
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', look);
  new MutationObserver(look).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  // Un calcolo senza tutti i dati è "Non presente"; l'esito complessivo in quel caso è "Incompleto".
  const themeButton = () => { const dark = document.documentElement.dataset.look === 'dark'; return ico(svg(dark ? SUN : MOON), dark ? 'Passa al tema chiaro' : 'Passa al tema scuro', () => { db.set.theme = dark ? 'light' : 'dark'; saveSet(); render(); }); };
  const helpButton = () => ico(svg(HELP), 'Apri la guida', () => guide());
  const word = (s, whole) => (s === 'pos' ? db.set.pos : s === 'neg' ? db.set.neg : whole ? 'Incompleto' : db.set.wait);
  const stamp = (s, whole) => h('span', { class: 'stamp ' + s }, { pos: '✓', neg: '✕', wait: '–' }[s], ' ', word(s, whole));

  let version = '1.9.0'; // nell'exe la sostituisce quella della release
  const credits = () => 'Creato da Stefano Motta, versione ' + version;

  // ---------- Elenco ----------
  const fmtDate = iso => { const d = new Date(iso); return iso && !isNaN(d) ? d.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };
  function openList(c) { flush(); hideToast(); cur = c; open = draft = null; db.set.last = c ? c.id : ''; saveSet(); render(); }
  function addList(c) { if (!canLeave()) return false; c.created = new Date().toISOString(); db.checklists.push(c); save(c); openList(c); return true; }
  // Stessi punti, caselle e calcoli, senza dati
  function emptied(c) { const n = wipe(E.reid(c)); n.points.forEach(p => { p.closed = false; }); return n; }
  // Toglie spunte e dati, lascia punti, caselle e calcoli
  function wipe(n) {
    n.points.forEach(p => { p.done = false; if (p.info) p.info = { rows: p.info.rows.filter(r => r.name).map(r => ({ name: r.name, value: '' })), note: '' }; });
    n.points.concat(n.general || []).forEach(p => p.fields.forEach(f => { f.value = ''; if (f.type === 'list') f.rows = [emptyRow(f)]; }));
    return n;
  }
  function blankCopy(c) {
    if (addList(emptied(c))) { focusName(); toast('Fatto: stessi punti e calcoli, caselle vuote'); }
  }
  const focusName = () => { const i = $('.top .title'); if (i) { i.focus(); i.select(); } };
  function newList() { if (addList({ id: E.uid(), name: 'Nuova checklist', points: [], calcs: [] })) focusName(); }
  function removeList(c) {
    db.checklists = db.checklists.filter(x => x !== c); drop(c);
    if (cur === c) openList(null); else render();
    toast('Checklist eliminata', () => { db.checklists.push(c); save(c); render(); });
  }

  // ---------- Configurazioni: checklist senza dati, da riusare o portare su un altro PC ----------
  const sameName = (n, but) => db.configs.find(x => x !== but && x.name.trim().toLowerCase() === n.trim().toLowerCase());
  function freeName(n) { let s = n, i = 2; while (sameName(s)) s = n + ' (' + i++ + ')'; return s; }
  function askName(title, value, action, but, done) {
    const i = h('input', { class: 'inp', value, autocomplete: 'off', oninput: () => check() }), note = h('p', { class: 'hint', 'aria-live': 'polite' });
    const check = () => { note.textContent = !sameName(i.value, but) ? '' : but ? 'Questo nome c\'è già. Scegline un altro.' : 'Questo nome c\'è già: se salvi, la sostituisci.'; };
    const d = modal(title, h('form', { class: 'form', onsubmit: e => {
      e.preventDefault(); const n = i.value.trim(); if (!n || (but && sameName(n, but))) return i.focus(); d.close(); done(n);
    } }, labeled('Nome', i), note, h('div', { class: 'row' }, h('button', { class: 'btn main' }, action), btn('Annulla', () => d.close()))));
    check(); i.focus(); i.select();
  }
  function saveConfig(c) {
    askName('Salva come configurazione', c.name || 'Configurazione', 'Salva', null, name => {
      const old = sameName(name), n = emptied(c); n.name = name; n.created = new Date().toISOString();
      const swap = (out, inn) => { if (out) { db.configs = db.configs.filter(x => x !== out); drop(out, 'configs'); } if (inn) { db.configs.push(inn); save(inn, 'configs'); } if (!cur) render(); };
      swap(old, n); toast(old ? 'Configurazione sostituita' : 'Configurazione salvata, senza dati. La trovi in "Le mie checklist"', old && (() => swap(n, old)));
    });
  }
  function useConfig(k) { if (addList(emptied(k))) focusName(); }
  const exportFile = (name, o) => download(safeName(name) + '.json', JSON.stringify(Object.assign({ app: 'checklist' }, o), null, 1), 'application/json');
  const exportConfig = c => { const n = emptied(c); n.name = c.name; exportFile('Configurazione ' + (c.name || 'checklist'), { configs: [n] }); };
  const configMenu = (a, k) => actions(a, [
    ['Usa', () => useConfig(k)],
    ['Cambia nome', () => askName('Cambia nome', k.name, 'Salva', k, n => { k.name = n; save(k, 'configs'); render(); })],
    ['Esporta in un file', () => exportConfig(k)],
    ['Elimina configurazione', () => { db.configs = db.configs.filter(x => x !== k); drop(k, 'configs'); render(); toast('Configurazione eliminata', () => { db.configs.push(k); save(k, 'configs'); render(); }); }, true]
  ]);
  const configList = () => [h('header', {}, h('h2', {}, 'Configurazioni'), btn('Importa', importFile)),
    h('p', { class: 'note' }, db.configs.length ? 'Punti, caselle e calcoli già pronti, senza dati. Premine una per usarla.' : 'Vuoi riusare punti e calcoli? Apri una checklist, premi "⋯" e poi "Salva come configurazione".'),
    [...db.configs].sort((a, b) => a.name.localeCompare(b.name, 'it')).map(k => h('div', { class: 'item config' },
      h('button', { type: 'button', class: 'open', onclick: () => useConfig(k) }, h('b', {}, k.name), h('small', {}, many(k.points.length, 'punto', 'punti') + ', ' + many(k.calcs.length, 'calcolo', 'calcoli'))),
      ico('⋯', 'Azioni per la configurazione ' + k.name, e => configMenu(e.currentTarget, k))))];
  const startNew = e => db.configs.length ? actions(e.currentTarget, [['Checklist vuota', newList], ...[...db.configs].sort((a, b) => a.name.localeCompare(b.name, 'it')).map(k => ['Da "' + k.name + '"', () => useConfig(k)])]) : newList();

  const listMenu = (a, c, inside) => actions(a, [
    ['Riusa con le caselle vuote', () => blankCopy(c)],
    ['Fai una copia con i dati', () => { const n = E.reid(c); n.name = c.name + ' (copia)'; addList(n); }],
    inside && ['Stampa o salva in PDF', () => print(c)],
    ['Salva per Excel', () => csv(c)],
    ['Salva un file da mandare a qualcuno', () => exportFile(c.name, { checklists: [c] })],
    ['Salva come configurazione', () => saveConfig(c)],
    ['Esporta la configurazione, senza dati', () => exportConfig(c)],
    ['Elimina checklist', () => removeList(c), true]
  ]);
  function home() {
    const body = h('div', {});
    const fill = () => {
      const q = query.trim().toLowerCase();
      const look = f => [f.value, f.rows, f.type === 'date' ? val(f) : f.type === 'list' ? val(f) : ''];
      const l = db.checklists.filter(c => !q || JSON.stringify([c.name, c.general ? c.general.fields.map(look) : '', c.points.map(p => [p.title, p.info ? [p.info.rows.map(r => r.value), p.info.note] : '', p.fields.map(look)])]).toLowerCase().includes(q)).sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
      body.replaceChildren(...(l.length ? l.map(c => h('div', { class: 'item' },
        h('button', { type: 'button', class: 'open', onclick: () => openList(c) }, h('b', {}, c.name.trim() || 'Senza nome'), h('small', {}, 'Modificata il ' + fmtDate(c.updated))),
        c.calcs.length > 0 && stamp(E.evaluate(c).final, true), ico('⋯', 'Azioni per ' + (c.name.trim() || 'la checklist senza nome'), e => listMenu(e.currentTarget, c))))
        : [h('p', { class: 'empty' }, q ? 'Non trovo "' + query + '" in nessuna checklist.' : 'Qui è ancora vuoto. Premi "Nuova checklist" per iniziare.')]));
    };
    fill();
    return [
      h('div', { class: 'top' }, db.set.logo && h('img', { src: db.set.logo, alt: '' }), h('h1', {}, db.set.company || 'Checklist Tracciabilità'),
        helpButton(), themeButton(), btn('Impostazioni', settings), btn('Apri un file', importFile), btn('Nuova checklist', startNew, 'main')),
      h('main', { class: 'home' }, h('div', { class: 'pane' },
        h('header', {}, h('h2', {}, 'Le mie checklist'), h('input', { class: 'inp search', type: 'search', placeholder: 'Cerca un nome, un lotto…', 'aria-label': 'Cerca', value: query, oninput: e => { query = e.target.value; fill(); } })), body, configList()),
        h('div', { class: 'credits' }, credits()))
    ];
  }

  // ---------- Checklist aperta ----------
  let result;
  // Dopo aver ridisegnato, il fuoco torna sullo stesso comando: chi usa la tastiera non deve ripartire da capo.
  function keepFocus(draw) {
    const a = document.activeElement, box = a && a.closest('#app') && a !== $('#app') ? a.closest('[data-box],[data-calc],[data-id]') || $('#app') : null;
    const label = e => e.getAttribute('aria-label') || e.title || e.textContent, name = box && label(a).replace(/^Passa al tema.*/, 'tema'), where = box && ['box', 'calc', 'id'].filter(k => box.dataset[k]).map(k => '[data-' + k + '="' + box.dataset[k] + '"]').join('');
    draw();
    if (!box || a.isConnected) return;
    const now = where ? $(where) : $('#app'), el = now && [...now.querySelectorAll('button,input,select,textarea')].find(e => !e.disabled && !e.hidden && label(e).replace(/^Passa al tema.*/, 'tema') === name);
    (el || (where && now && now.querySelector('button:not([disabled])')) || $('#app')).focus({ preventScroll: true });
  }
  const render = () => { closeMenu(); keepFocus(render0); };
  function render0() {
    look();
    const keep = $('.points') ? $('.points').scrollTop : 0, keepR = $('.calcs') ? $('.calcs').scrollTop : 0;
    const app = $('#app'); app.replaceChildren(...(cur ? sheet() : home()).filter(Boolean));
    const f = failed; if (f) { failed = ''; setFailed(f); } upBar();
    if (cur) { refresh(); $('.points').scrollTop = keep; $('.calcs').scrollTop = keepR; }
  }
  // Dati validi per tutta la checklist, sopra i punti
  function generalBox() {
    const g = cur.general || (cur.general = { id: E.uid(), fields: [] });
    return h('article', { class: 'general', 'aria-label': E.GENERAL }, h('div', {}, h('b', {}, E.GENERAL), h('small', {}, 'Valgono per tutta la tracciabilità')),
      h('div', { class: 'boxes' }, g.fields.map(f => box(g, f)), addButton(g, 'Aggiungi una casella ai dati generali')));
  }
  const addButton = (p, label) => btn('+ Casella', e => actions(e.currentTarget, Object.entries(TYPES).map(([t, name]) => [name, () => addBox(p, t)])), 'add', { 'aria-label': label });
  function sheet() {
    return [
      h('div', { class: 'top' }, btn('‹ Le mie checklist', () => { if (canLeave()) openList(null); }), db.set.logo && h('img', { src: db.set.logo, alt: '' }),
        h('input', { class: 'ghost title', 'aria-label': 'Nome della checklist', placeholder: 'Nome della checklist', value: cur.name, oninput: e => { cur.name = e.target.value; save(); } }),
        helpButton(), themeButton(), btn('Nuova checklist', startNew), btn('Stampa / PDF', () => print(cur)), ico('⋯', 'Altre azioni', e => listMenu(e.currentTarget, cur, true))),
      h('main', { class: 'work' },
        h('section', { class: 'pane', 'aria-label': 'Checklist' }, h('header', {}, h('h2', {}, 'Checklist'), h('span', { id: 'count' }), btn('Togli spunte e dati', () => undoable('Spunte e dati tolti. Punti e calcoli sono rimasti.', () => wipe(cur), 20000), 'add', { id: 'uncheck' }), h('button', { type: 'button', class: 'btn add', id: 'fold', onclick: () => { const c = cur.points.some(p => !p.closed); cur.points.forEach(p => fold(p, c)); } })),
          h('div', { class: 'scroll points' }, generalBox(),
            !cur.points.length && h('p', { class: 'empty' }, 'Cosa devi controllare? Aggiungi il primo punto, per esempio "Pesatura".'),
            cur.points.map(pointRow), h('div', { class: 'foot' }, btn('+ Aggiungi punto', addPoint, cur.points.length ? 'add' : 'add first')))),
        h('section', { class: 'pane', 'aria-label': 'Calcoli' }, h('header', {}, h('h2', {}, 'Calcoli'), btn('+ Nuovo calcolo', e => actions(e.currentTarget, [['Fai un conto', () => edit(null, 'formula')], ['Cerca i lotti in altri documenti', () => edit(null, 'match')]]), 'main')),
          h('div', { id: 'final', class: 'whole' }), h('div', { class: 'scroll calcs' })))
    ];
  }
  const filled = c => c.points.concat(c.general || []).some(p => hasInfo(p) || p.fields.some(f => String(f.value).trim() || (f.type === 'list' && f.rows.some(r => r.key.trim() || r.vals.some(v => v.trim())))));
  function undoable(msg, change, ms) {
    const c = cur, before = JSON.stringify({ points: c.points, calcs: c.calcs, general: c.general });
    change(); save(); render();
    toast(msg, () => { Object.assign(c, JSON.parse(before)); save(c); if (draft && cur === c && !draft.isNew && !c.calcs.some(k => k.id === draft.id)) draft = null; render(); }, ms);
  }
  const move = (arr, x, d) => { const i = arr.indexOf(x), j = i + d; if (j < 0 || j >= arr.length) return; arr.splice(i, 1); arr.splice(j, 0, x); save(); render(); };
  function addPoint() {
    cur.points.push({ id: E.uid(), title: '', done: false, fields: [] }); save(); render();
    const t = [...document.querySelectorAll('.point textarea')].pop(); t.focus(); t.scrollIntoView({ block: 'nearest' });
  }
  // ---------- Informazioni su un documento (tasto destro sul punto) ----------
  const hasInfo = p => !!p.info && (!!p.info.note.trim() || p.info.rows.some(r => r.value.trim()));
  function infoBox(p) {
    if (document.querySelector('dialog')) return;
    const o = p.info ? JSON.parse(JSON.stringify(p.info)) : { rows: [], note: '' }, c = cur, rows = h('div', { class: 'inforows' });
    if (!o.rows.length) o.rows.push({ name: '', value: '' });
    // Si salva mentre si scrive; le righe vuote non si conservano.
    const keep = () => {
      const l = o.rows.filter(r => r.name.trim() || r.value.trim());
      if (l.length || o.note.trim()) p.info = { rows: l, note: o.note }; else delete p.info;
      save(c); const i = $('.point[data-id="' + p.id + '"] .about'); if (i) i.hidden = !hasInfo(p);
    };
    const inp = (r, k, ph, label) => h('input', { class: 'inp', value: r[k], placeholder: ph, 'aria-label': label, autocomplete: 'off', oninput: e => { r[k] = e.target.value; keep(); },
      onkeydown: e => { if (e.key !== 'Enter') return; e.preventDefault(); if (k === 'name') e.target.nextElementSibling.focus(); else if (r === o.rows[o.rows.length - 1] && r.value.trim()) add(); } });
    const draw = () => rows.replaceChildren(...o.rows.map((r, i) => h('div', {}, inp(r, 'name', 'Cosa', 'Nome dell\'informazione ' + (i + 1)), inp(r, 'value', 'Scrivi qui', 'Informazione ' + (i + 1)),
      ico('×', 'Elimina informazione ' + (i + 1), () => { o.rows.splice(i, 1); keep(); draw(); }))));
    const add = () => { o.rows.push({ name: '', value: '' }); draw(); rows.lastChild.firstChild.focus(); };
    draw();
    const d = modal('Informazioni su "' + (p.title.trim() || 'Punto ' + (cur.points.indexOf(p) + 1)) + '"', h('div', { class: 'form' },
      h('div', { class: 'hint' }, 'Per esempio: numero del documento, data, fornitore. Si salva da solo.'), rows, h('div', {}, btn('+ Informazione', add, 'add')),
      labeled('Note', h('textarea', { class: 'inp', rows: 4, value: o.note, oninput: e => { o.note = e.target.value; keep(); } }))),
      h('div', { class: 'row' }, btn('Chiudi', () => d.close(), 'main push')));
    rows.querySelector('input').focus();
  }
  // Nei campi dei dati resta il menu normale, che serve per copiare e incollare.
  const rightClick = p => e => { if (e.target.closest('.boxes input, .boxes select')) return; e.preventDefault(); closeMenu(); infoBox(p); };
  const infoText = p => (hasInfo(p) ? p.info.rows.filter(r => r.value.trim()).map(r => (r.name.trim() ? r.name + ': ' : '') + r.value).concat(p.info.note.trim() ? 'Note: ' + p.info.note.trim() : []) : []);

  // Apre o chiude le caselle di un punto. Non conta come modifica della checklist.
  function fold(p, closed) {
    p.closed = closed; const c = cur; pending.set('/api/doc/checklists/' + c.id, () => c); later();
    const el = $('.point[data-id="' + p.id + '"]'), b = el.querySelector('.chev'), t = closed ? 'Apri questo punto' : 'Chiudi questo punto';
    el.classList.toggle('closed', closed); b.setAttribute('aria-expanded', String(!closed)); b.title = t; b.setAttribute('aria-label', t); foldAll();
  }
  function foldAll() { const b = $('#fold'); b.hidden = cur.points.length < 2; b.textContent = cur.points.some(p => !p.closed) ? 'Chiudi tutti' : 'Apri tutti'; }
  // Cosa c'è dentro un punto chiuso
  function gist(p) {
    const n = p.fields.length, bad = p.fields.filter(f => result.fields[f.id]).length, left = p.fields.filter(f => (f.type === 'list' ? !E.keysOf(f).length : !String(f.value).trim())).length;
    return [n ? many(n, 'casella', 'caselle') : 'Nessuna casella', left && left + ' da scrivere', bad && h('span', { class: 'bad' }, bad + ' da correggere')].filter(Boolean).flatMap((x, i) => (i ? [', ', x] : [x]));
  }
  function pointRow(p) {
    const i = cur.points.indexOf(p) + 1;
    return h('article', { class: 'point' + (p.closed ? ' closed' : ''), 'data-id': p.id, oncontextmenu: rightClick(p) },
      h('input', { type: 'checkbox', checked: p.done, 'aria-label': 'Punto ' + i + ' controllato', onchange: e => { p.done = e.target.checked; save(); refresh(); } }),
      h('textarea', { class: 'ghost', rows: 1, 'aria-label': 'Nome del punto ' + i, placeholder: 'Punto ' + i, value: p.title,
        onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }, oninput: e => { p.title = e.target.value.replace(/\n/g, ' '); save(); refresh(); } }),
      h('div', { class: 'boxes' }, p.fields.map(f => box(p, f)), addButton(p, 'Aggiungi casella al punto ' + i)),
      h('button', { type: 'button', class: 'gist', onclick: () => fold(p, false) }),
      h('div', { class: 'side' }, h('button', { type: 'button', class: 'ico about', hidden: !hasInfo(p), title: 'Leggi le informazioni', 'aria-label': 'Leggi le informazioni sul punto ' + i, onclick: () => infoBox(p) }, svg('<circle cx="10" cy="10" r="8"/><path d="M10 9.2v4.6M10 6.2v.1"/>')), h('button', { type: 'button', class: 'ico chev', title: p.closed ? 'Apri questo punto' : 'Chiudi questo punto', 'aria-label': p.closed ? 'Apri questo punto' : 'Chiudi questo punto', 'aria-expanded': String(!p.closed), onclick: () => fold(p, !p.closed) }, svg('<path d="M5 12.5l5-5 5 5" stroke-linejoin="round"/>')),
        ico('⋯', 'Azioni per il punto ' + i, e => actions(e.currentTarget, [
        ['Informazioni sul documento', () => infoBox(p)],
        i > 1 && ['Sposta su', () => move(cur.points, p, -1)], i < cur.points.length && ['Sposta giù', () => move(cur.points, p, 1)],
        ['Duplica', () => { const n = E.reid(p); cur.points.splice(cur.points.indexOf(p) + 1, 0, n); save(); render(); }],
        ['Elimina punto', () => undoable('Punto eliminato', () => { cur.points = cur.points.filter(x => x !== p); }), true]]))));
  }
  function addBox(p, type) {
    const f = { id: E.uid(), name: '', type, unit: '', value: '', options: [] };
    if (type === 'list') { Object.assign(f, { keyLabel: 'Lotto', columns: [] }); f.rows = [emptyRow(f)]; }
    p.fields.push(f); save(); render(); $('[data-box="' + f.id + '"] .ghost').focus();
  }
  const emptyRow = f => ({ id: E.uid(), key: '', vals: f.columns.map(() => '') });
  const focusCell = id => { const i = $('[data-cell="' + id + '"]'); if (i) { i.focus(); i.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } };
  // Incolla da Excel o da un testo: una riga per lotto, i valori nelle colonne successive.
  function pasteRows(e, f, r, n) {
    const t = (e.clipboardData || { getData: () => '' }).getData('text').replace(/\r/g, '').replace(/\n+$/, '');
    let lines = t.split('\n').filter(x => x.trim()).map(x => x.split('\t'));
    if (n < 0 && lines.length === 1 && lines[0].length === 1 && /;/.test(t)) lines = t.split(';').filter(x => x.trim()).map(x => [x]);
    if (!lines.length || (lines.length === 1 && lines[0].length === 1)) return;
    e.preventDefault();
    const start = f.rows.indexOf(r), wide = Math.max(...lines.map(l => l.length)) + n;
    undoable('Ho incollato ' + many(lines.length, 'riga', 'righe'), () => {
      while (f.columns.length < wide) { f.columns.push({ id: E.uid(), name: 'Valore ' + (f.columns.length + 1), type: 'text', unit: '' }); f.rows.forEach(x => x.vals.push('')); }
      lines.forEach((l, i) => {
        const row = f.rows[start + i] || f.rows[f.rows.push(emptyRow(f)) - 1];
        l.forEach((v, j) => { const c = n + j; v = v.trim(); if (c < 0) row.key = v; else { const d = /^(\d\d?)\/(\d\d?)\/(\d{4})$/.exec(v); row.vals[c] = f.columns[c].type === 'date' && d ? d[3] + '-' + d[2].padStart(2, '0') + '-' + d[1].padStart(2, '0') : v; } });
      });
    });
  }
  function listBox(p, f) {
    const cell = (r, n) => {
      const k = f.columns[n];
      const i = h('input', { class: 'inp data', 'data-cell': r.id + '/' + n, type: k && k.type === 'date' ? 'date' : 'text', inputmode: k && k.type === 'number' ? 'decimal' : null, autocomplete: 'off', value: k ? r.vals[n] : r.key,
        'aria-label': (k ? k.name || 'Valore' : f.keyLabel) + ', riga ' + (f.rows.indexOf(r) + 1), onpaste: e => pasteRows(e, f, r, n),
        oninput: e => { if (k) r.vals[n] = e.target.value; else r.key = e.target.value; save(); refresh(); },
        onkeydown: e => {
          if (e.key !== 'Enter') return; e.preventDefault();
          if (r === f.rows[f.rows.length - 1] && n === f.columns.length - 1 && r.key.trim()) return addRow();
          nextData(e.target);
        } });
      return h('td', {}, h('div', { class: 'val' }, i, weekTag(i)));
    };
    const addRow = () => { const r = emptyRow(f); f.rows.push(r); save(); render(); focusCell(r.id + '/-1'); };
    const addCol = () => { const k = { id: E.uid(), name: '', type: 'number', unit: '' }; f.columns.push(k); f.rows.forEach(r => r.vals.push('')); save(); render(); $('[data-col="' + k.id + '"] .ghost').focus(); };
    return h('div', { class: 'box list', 'data-box': f.id },
      h('div', { class: 'cap' }, nameInput(f, () => f.rows[0] && focusCell(f.rows[0].id + '/-1')), ico('⋯', 'Impostazioni della casella', e => boxMenu(e.currentTarget, p, f))),
      h('div', { class: 'lot-wrap' }, h('table', { class: 'lots' }, h('thead', {}, h('tr', {},
        h('th', {}, h('div', {}, h('input', { class: 'ghost', 'aria-label': 'Nome della prima colonna', value: f.keyLabel, oninput: e => { f.keyLabel = e.target.value; save(); } }))),
        f.columns.map((k, n) => h('th', { 'data-col': k.id }, h('div', {}, h('input', { class: 'ghost', placeholder: 'Dai un nome', 'aria-label': 'Nome del valore', value: k.name, oninput: e => { k.name = e.target.value; save(); refresh(); } }),
          k.unit && h('span', {}, k.unit), ico('⋯', 'Impostazioni del valore', e => menu(e.currentTarget, '', [
            labeled('Cosa ci scrivi?', h('select', { class: 'inp', value: k.type, onchange: x => setCol(f, k, n, x.target.value) }, ['number', 'text', 'date'].map(t => h('option', { value: t }, TYPES[t])))),
            k.type === 'number' && labeled('Unità di misura', h('input', { class: 'inp', value: k.unit, placeholder: 'kg, °C, %…', onchange: x => { k.unit = x.target.value.trim(); save(); render(); } })),
            btn('Elimina valore', () => undoable('Valore eliminato', () => { f.columns.splice(n, 1); f.rows.forEach(r => r.vals.splice(n, 1)); }), 'bad')].filter(Boolean)))))),
        h('th', {}))),
        h('tbody', {}, f.rows.map((r, i) => h('tr', {}, cell(r, -1), f.columns.map((_, n) => cell(r, n)), h('td', {}, ico('×', 'Elimina riga ' + (i + 1), () => undoable('Riga eliminata', () => { f.rows = f.rows.filter(x => x !== r); })))))))),
      h('div', { class: 'row' }, btn('+ Riga', addRow, 'add', { 'aria-label': 'Aggiungi riga' }), btn('+ Valore', addCol, 'add', { 'aria-label': 'Aggiungi un valore da indicare per ogni lotto' }), h('span', { class: 'hint' }, 'Puoi incollare le righe da Excel')), h('div', { class: 'msg', hidden: true }));
  }
  const nextData = el => { const a = [...document.querySelectorAll('.data')].filter(i => !i.closest('.closed')), n = a[a.indexOf(el) + 1]; if (n) { n.focus(); if (n.select) n.select(); } };
  const nameInput = (f, go) => h('input', { class: 'ghost', placeholder: 'Dai un nome', 'aria-label': 'Nome della casella', title: f.name, value: f.name,
    oninput: e => { f.name = e.target.value; save(); refresh(); }, onkeydown: e => { if (e.key === 'Enter') go(); } });
  function box(p, f) {
    if (f.type === 'list') return listBox(p, f);
    const set = e => { f.value = e.target.value; save(); refresh(); };
    const common = { class: 'inp data', 'aria-label': 'Dato: ' + (f.name || 'casella'), value: f.value, oninput: set };
    let inp;
    if (f.type === 'bool' || f.type === 'choice') {
      const o = f.type === 'bool' ? [['si', 'Sì'], ['no', 'No']] : [...new Set(f.options.concat(f.value || []))].map(x => [x, x]);
      inp = h('select', common, h('option', { value: '' }, ''), o.map(([v, t]) => h('option', { value: v }, t)));
      // Senza voci non c'è niente da scegliere: prima si scrivono.
      if (!o.length) inp = h('button', { type: 'button', class: 'inp fill', onclick: e => boxMenu(e.currentTarget, p, f, true) }, 'Scrivi le voci');
    } else inp = h('input', Object.assign({ type: f.type === 'date' || f.type === 'time' ? f.type : 'text', inputmode: f.type === 'number' ? 'decimal' : null, autocomplete: 'off',
      onkeydown: e => { if (e.key === 'Enter') nextData(e.target); } }, common));
    return h('div', { class: 'box' + (f.type === 'date' ? ' date' : ''), 'data-box': f.id },
      h('div', { class: 'cap' }, nameInput(f, () => inp.focus()),
        ico('⋯', 'Impostazioni della casella', e => boxMenu(e.currentTarget, p, f))),
      h('div', { class: 'val' }, inp, weekTag(inp), f.unit && h('span', {}, f.unit)), h('div', { class: 'msg', hidden: true }));
  }
  function setType(f, t) {
    if (t === f.type) return;
    if (t === 'list') {
      const keys = f.type === 'text' ? E.keysOf(f) : f.value.trim() && f.type !== 'bool' ? [{ key: f.value.trim() }] : [];
      Object.assign(f, { type: 'list', value: '', unit: '', keyLabel: 'Lotto', columns: [] });
      f.rows = keys.map(k => Object.assign(emptyRow(f), { key: k.key })); if (!f.rows.length) f.rows = [emptyRow(f)];
      save(); return render();
    }
    if (f.type === 'list') return undoable('Ora non è più una lista, ma: ' + TYPES[t].toLowerCase(), () => {
      const keys = E.keysOf(f).map(k => k.key); ['keyLabel', 'columns', 'rows'].forEach(k => delete f[k]);
      f.type = t; f.value = t === 'text' ? keys.join('; ') : t === 'number' && keys.length === 1 ? keys[0] : '';
    });
    // Un dato non valido per il nuovo tipo non sarebbe visibile: meglio svuotarlo.
    const fits = { number: true, text: true, choice: true, date: !!E.dayFromISO(f.value), time: /^\d\d:\d\d/.test(f.value), bool: ['si', 'no'].includes(f.value) };
    if (!fits[t] && f.value.trim()) return undoable('Ho tolto "' + f.value.trim() + '": non va bene come ' + TYPES[t].toLowerCase(), () => { f.value = ''; f.type = t; });
    if (!fits[t]) f.value = '';
    f.type = t; save(); render();
  }
  function setCol(f, k, n, t) {
    const lost = t === 'date' ? f.rows.filter(r => r.vals[n].trim() && !E.dayFromISO(r.vals[n])) : [];
    if (lost.length) return undoable('Ho tolto i valori che non sono date', () => { k.type = t; lost.forEach(r => { r.vals[n] = ''; }); });
    k.type = t; save(); render();
  }
  function boxMenu(a, p, f, choices) {
    menu(a, '', [
      labeled('Cosa ci scrivi?', h('select', { class: 'inp', value: f.type, onchange: e => setType(f, e.target.value) }, Object.entries(TYPES).map(([v, t]) => h('option', { value: v }, t)))),
      f.type === 'number' && labeled('Unità di misura', h('input', { class: 'inp', value: f.unit, placeholder: 'kg, °C, %…', onchange: e => { f.unit = e.target.value.trim(); save(); render(); } })),
      f.type === 'choice' && labeled('Voci, separate da punto e virgola', h('input', { class: 'inp', value: f.options.join('; '), placeholder: 'Buono; Scarto', onchange: e => { f.options = e.target.value.split(';').map(x => x.trim()).filter(Boolean); save(); render(); } })),
      h('div', { class: 'row' }, ico('←', 'Sposta a sinistra', () => move(p.fields, f, -1), p.fields[0] === f), ico('→', 'Sposta a destra', () => move(p.fields, f, 1), p.fields[p.fields.length - 1] === f),
        btn('Elimina', () => undoable('Casella eliminata', () => { p.fields = p.fields.filter(x => x !== f); }), 'bad push'))
    ].filter(Boolean));
    if (choices) $('.menu input').focus();
  }

  // Aggiorna esiti e messaggi senza ricostruire le caselle in cui si sta scrivendo.
  const refresh = () => keepFocus(refresh0);
  function refresh0() {
    result = E.evaluate(cur);
    $('#final').replaceChildren(...(cur.calcs.length ? [h('b', {}, 'Esito finale'), stamp(result.final, true)] : [])); $('#final').title = 'Va bene solo se vanno bene tutti i calcoli';
    $('#count').textContent = cur.points.length ? result.done + ' di ' + cur.points.length + ' controllati' : ''; $('#uncheck').hidden = !result.done && !filled(cur); foldAll();
    cur.points.forEach(p => $('.point[data-id="' + p.id + '"] .gist').replaceChildren(...gist(p)));
    [cur.general].concat(cur.points).forEach(p => p.fields.forEach(f => {
      const el = $('[data-box="' + f.id + '"]'), err = result.fields[f.id], m = el.querySelector('.msg');
      if (f.type === 'list') el.querySelectorAll('[data-cell]').forEach(i => i.classList.toggle('wrong', !!result.cells[i.dataset.cell]));
      el.classList.toggle('err', !!err); m.hidden = !err;
      m.replaceChildren(...(err ? [err + '. ', f.type === 'number' && !/^Scrivi/.test(err) ? h('button', { type: 'button', class: 'link', onclick: () => setType(f, 'text') }, 'Lascialo come testo') : ''] : []));
    }));
    const pane = $('.calcs'), top = pane.scrollTop;
    if (draft && $('.form.calcform')) { preview(); cur.calcs.forEach(k => { const el = $('[data-calc="' + k.id + '"] .stamp'); if (el) el.replaceWith(stamp(result.calcs[k.id].s)); }); return; }
    pane.replaceChildren(...[draft && draft.isNew && form(),
      !cur.calcs.length && !draft && h('p', { class: 'empty' }, cur.general.fields.length || cur.points.some(p => p.fields.length) ? 'Ora crea un calcolo: scegli i dati, scrivi quanto deve fare e vedi subito se torna.' : 'Qui vedrai se i conti tornano. Prima metti i dati a sinistra, poi crea un calcolo.'),
      ...cur.calcs.map(calcRow)].filter(Boolean));
    pane.scrollTop = top; if (draft) preview();
  }
  function calcRow(k) {
    if (draft && draft.id === k.id) return form();
    const o = result.calcs[k.id], on = open === k.id;
    return h('article', { class: 'calc' + (on ? ' open' : ''), 'data-calc': k.id },
      h('button', { type: 'button', 'aria-expanded': String(on), onclick: () => { open = on ? null : k.id; refresh(); const b = $('[data-calc="' + k.id + '"]>button'); b.focus(); if (!on) b.parentElement.scrollIntoView({ block: 'nearest' }); } }, h('b', {}, k.name || 'Calcolo senza nome'), stamp(o.s)),
      on && detail(k, o));
  }
  const show = (v, k) => V(typeof v === 'number' ? E.tidy(v) : v, null, typeof v === 'number' && k ? k.unit : '');
  function tolText(k) {
    const m = E.parseNum(k.tolMinus) || 0, p = E.parseNum(k.tolPlus) || 0, u = k.tolUnit === '%' ? '%' : k.unit ? ' ' + k.unit : '';
    return m === p ? (m ? '± ' + E.fmtNum(m) + u : 'Nessuna') : '− ' + E.fmtNum(m) + u + ' / + ' + E.fmtNum(p) + u;
  }
  const days = n => (Math.abs(n) === 1 ? ' giorno' : ' giorni');
  const few = (l, sep = ', ') => (l.length > 12 ? l.slice(0, 10).join(sep) + ' e altri ' + (l.length - 10) : l.join(sep));
  const docName = x => x.name.trim() || x.group;
  const unitOf = (k, t) => { const x = E.index(cur || {}).by.get(t); return x ? x.f.unit : ''; };
  const many = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  // Una riga per lotto: [lotto, valore di partenza, celle [positivo, testo]]
  const found = (k, o) => o.rows.map(r => [r.label, r.base == null ? '' : V(r.base, null, typeof r.base === 'number' ? unitOf(k, k.sourceCol) : ''),
    r.cells.map((c, i) => [c.ok, !c.found ? 'Manca' : c.v == null ? 'Presente' : V(typeof c.v === 'number' ? E.tidy(c.v) : c.v, null, typeof c.v === 'number' ? unitOf(k, k.targets[i].col) : '')]), r.ok]);
  const summary = (k, o) => many(o.good, 'lotto', 'lotti') + ' su ' + o.rows.length + (k.sourceCol && k.targets.some(t => t.col) ? ' a posto' : o.good === 1 ? ' trovato' : ' trovati') + (k.need === 'any' && k.targets.length > 1 ? ' in almeno un documento' : k.targets.length > 1 ? ' in tutti i documenti' : ' in "' + docName(o.docs[0]) + '"');
  const extras = o => [...o.extra.reduce((m, e) => m.set(e.doc, (m.get(e.doc) || []).concat(e.label)), new Map())].map(([d, l]) => docName(d) + ': ' + few(l));
  function facts(k, o) {
    if (k.kind === 'match') {
      if (!o.rows) return [];
      const rows = [['Lotti', summary(k, o)]].concat(found(k, o).map(([l, b, c]) => [l + (b ? ' (' + b + ')' : ''), c.map(([ok, t], i) => docName(o.docs[i]) + ': ' + t + (ok || t === 'Manca' ? '' : ' (non torna)')).join('; ')]));
      if (k.sourceCol) rows.push(['Tolleranza', tolText(k)]);
      return rows.concat(o.extra.length ? [['Lotti in più', extras(o).join('; ')]] : []);
    }
    const ix = E.index(cur || {}), rows = [];
    rows.push(['Conto', E.toDisplay(k.formula, ix) || 'Non c\'è ancora']);
    if (E.usesAngles(k.formula) || E.usesAngles(k.expected)) rows.push(['Angoli', k.angle === 'rad' ? 'In radianti' : 'In gradi']);
    if (o.value != null) rows.push(['Risultato', V(o.value, k.decimals === '' ? null : +k.decimals, typeof o.value === 'number' ? k.unit : ''), 'big']);
    if (o.expected != null) rows.push(['Risultato atteso', show(o.expected, k)]);
    if (o.lo != null) rows.push(['Tolleranza', tolText(k)], ['Va bene', E.fmtVal(o.lo) === E.fmtVal(o.hi) ? 'solo ' + show(o.lo, k) : 'da ' + show(o.lo, k) + ' a ' + show(o.hi, k)]);
    if (o.diff != null) rows.push(['Differenza', (o.diff > 0 ? '+' : '') + E.fmtNum(E.tidy(o.diff)) + (o.lo instanceof E.Day ? days(o.diff) : k.unit ? ' ' + k.unit : '')]);
    return rows;
  }
  function bar(o, k) {
    const n = v => (v instanceof E.Day ? v.n : v), lo = n(o.lo), hi = n(o.hi), v = n(o.value);
    let a = Math.min(lo, v), b = Math.max(hi, v); const pad = (b - a || Math.abs(b) || 1) * .15; a -= pad; b += pad;
    const x = q => (q - a) / (b - a) * 100, at = x(v);
    return h('div', { class: 'bar', 'aria-hidden': 'true' }, h('div', { class: 'track' }), h('div', { class: 'ok', style: `left:${x(lo)}%;width:${x(hi) - x(lo)}%` }), h('div', { class: 'dot', style: `left:${at}%` }),
      h('div', { class: 'lab', style: at > 70 ? `right:${100 - at}%` : at < 30 ? `left:${at}%` : `left:${at}%;transform:translateX(-50%)` }, 'Risultato ' + show(o.value, k)));
  }
  function matchDetail(k, o) {
    const src = E.index(cur).by.get(k.source), ex = o.rows ? extras(o) : [];
    return [o.s === 'wait' && h('p', { class: o.err ? 'bad' : '' }, o.why),
      o.rows && [h('p', { class: 'verdict' }, summary(k, o) + '.' + (o.good < o.rows.length ? ' Da guardare: ' + few(o.rows.filter(r => !r.ok).map(r => r.label)) + '.' : '')),
        h('div', { class: 'lot-wrap' }, h('table', { class: 'found' }, h('thead', {}, h('tr', {}, h('th', {}, docName(src)), k.sourceCol && h('th', {}, E.index(cur).by.get(k.sourceCol).name), o.docs.map(d => h('th', {}, docName(d))))),
          h('tbody', {}, found(k, o).map(([l, b, c]) => h('tr', {}, h('td', {}, l), k.sourceCol && h('td', {}, b), c.map(([ok, t]) => h('td', { class: ok ? 'yes' : 'no' }, (ok ? '✓ ' : '✕ ') + t))))))),
        k.sourceCol && h('p', { style: 'margin:.7rem 0 0' }, 'Tolleranza: ' + tolText(k)),
        ex.length > 0 && h('p', { class: k.strict ? 'bad' : '', style: 'margin:.7rem 0 0' }, 'Lotti in più, che in "' + docName(src) + '" non ci sono. ' + ex.join('; '))], h('br')];
  }
  // L'esito in una frase, prima dei numeri
  function verdict(k, o) {
    const n = v => (v instanceof E.Day ? v.n : v), ok = o.s === 'pos', yes = ok ? 'Va bene. ' : 'Non va bene. ';
    if (o.lo != null) {
      if (ok) return yes + 'Fa ' + show(o.value, k) + (n(o.lo) === n(o.hi) ? ', come deve.' : ' e può andare da ' + show(o.lo, k) + ' a ' + show(o.hi, k) + '.');
      const low = n(o.value) < n(o.lo), lim = low ? o.lo : o.hi, gap = E.fmtNum(E.tidy(Math.abs(n(o.value) - n(lim)))) + (lim instanceof E.Day ? days(n(o.value) - n(lim)) : k.unit ? ' ' + k.unit : '');
      return yes + 'Fa ' + show(o.value, k) + ': ' + gap + (low ? ' in meno' : ' in più') + (n(o.lo) === n(o.hi) ? ' di quanto deve.' : low ? ' del minimo.' : ' del massimo.');
    }
    if (typeof o.value === 'boolean') return ok ? 'Va bene. La condizione è rispettata.' : 'Non va bene. La condizione non è rispettata.';
    return yes + (ok ? 'È ' + show(o.value, k) + ', come deve.' : 'È ' + show(o.value, k) + ', ma doveva essere ' + show(o.expected, k) + '.');
  }
  // Porta alla casella da riempire o da correggere
  function goTo(x) {
    const all = [...document.querySelectorAll('[data-box="' + (x.list || x.f).id + '"] .data')], el = all.find(i => !i.value) || all[0];
    if (el) { const a = el.closest('.point.closed'); if (a) fold(cur.points.find(q => q.id === a.dataset.id), false); el.scrollIntoView({ block: 'center' }); el.focus(); }
  }
  function usedValue(u) {
    const lost = u.err || u.v == null;
    if (!lost) return V(u.v, null, typeof u.v === 'number' ? u.x.f.type === 'time' ? 'min' : u.x.f.unit : '');
    return u.x.kind === 'calc' ? 'manca' : h('button', { type: 'button', class: 'link', onclick: () => goTo(u.x) }, u.err ? 'Correggi' : 'Scrivi il dato');
  }
  function detail(k, o) {
    return h('div', { class: 'detail' }, k.kind === 'match' ? matchDetail(k, o) : [h('p', { class: 'verdict' + (o.err ? ' bad' : '') }, o.s === 'wait' ? o.why : verdict(k, o)),
      h('dl', {}, facts(k, o).map(([a, b, c]) => [h('dt', {}, a), h('dd', { class: c }, b)])), o.diff != null && bar(o, k),
      o.uses.length > 0 && h('div', { class: 'uses' }, h('h3', {}, 'Dati usati'), o.uses.map(u => h('div', {}, h('span', {}, u.x.group + ' › ' + (u.x.name || 'senza nome')), h('span', {}, usedValue(u)))))],
      h('div', { class: 'row' }, btn('Modifica', () => edit(k)), ico('↑', 'Sposta su', () => move(cur.calcs, k, -1), cur.calcs[0] === k), ico('↓', 'Sposta giù', () => move(cur.calcs, k, 1), cur.calcs[cur.calcs.length - 1] === k),
        btn('Duplica', () => { const n = E.reid(k); n.name = k.name + ' (copia)'; cur.calcs.splice(cur.calcs.indexOf(k) + 1, 0, n); open = n.id; save(); refresh(); }),
        btn('Elimina', () => undoable('Calcolo eliminato', () => { cur.calcs = cur.calcs.filter(x => x !== k); }), 'bad push')));
  }

  // ---------- Modifica di un calcolo ----------
  function edit(k, kind) {
    if (!canLeave()) return;
    const ix = E.index(cur);
    if (k ? k.kind === 'match' : kind === 'match') draft = k ? JSON.parse(JSON.stringify(k)) : { id: E.uid(), isNew: true, kind: 'match', name: '', source: '', sourceCol: '', targets: [], need: 'all', strict: false, tolMinus: '', tolPlus: '', tolUnit: 'abs' };
    else draft = k ? Object.assign({}, k, { formula: E.toDisplay(k.formula, ix), expected: E.toDisplay(k.expected, ix) })
      : { id: E.uid(), isNew: true, name: '', formula: '', unit: '', decimals: '', expected: '', tolMinus: '', tolPlus: '', tolUnit: 'abs' };
    draft.start = JSON.stringify(draft); render(); if (!k) $('.calcs').scrollTop = 0;
    $('.calcform .inp').focus(); $('.calcform').scrollIntoView({ block: 'nearest' });
  }
  const touched = d => d.start !== JSON.stringify(Object.assign({}, d, { start: undefined }));
  function canLeave() {
    if (!draft || !touched(draft)) return true;
    toast('Hai un calcolo aperto: prima salvalo o annullalo'); $('.calcform').scrollIntoView({ block: 'nearest' }); return false;
  }
  function compiled() {
    const ix = E.index(cur), k = Object.assign({}, draft); delete k.isNew; delete k.start;
    if (k.kind === 'match') return k;
    k.formula = E.fromDisplay(draft.formula, ix); k.expected = E.fromDisplay(draft.expected, ix);
    return k;
  }
  // Controlli che impediscono il salvataggio: [campo, messaggio]
  function problem(k) {
    const ix = E.index(cur);
    if (!k.name.trim()) return ['name', 'Dai un nome a questo calcolo'];
    if (k.kind === 'match') {
      if (!ix.by.has(k.source)) return ['source', 'Scegli da dove prendere i lotti'];
      if (!k.targets.length) return ['source', 'Scegli almeno un documento dove cercarli'];
      if (k.targets.some(t => !ix.by.has(t.field))) return ['source', 'Una delle caselle scelte non c\'è più'];
      if (k.sourceCol && !k.targets.some(t => t.col)) return ['sourceCol', 'Scegli il valore da confrontare in almeno un documento'];
    }
    let e = k.kind === 'match' ? null : E.check(k.formula, ix, k.id); if (e) return ['formula', e];
    if (k.kind !== 'match' && k.expected.trim() && (e = E.check(k.expected, ix, k.id))) return ['expected', 'Risultato atteso: ' + e];
    for (const f of ['tolMinus', 'tolPlus']) { const n = E.parseNum(k[f]); if (Number.isNaN(n) || n < 0) return [f, 'Nella tolleranza va un numero, per esempio 0,5']; }
    return null;
  }
  function preview() {
    const el = $('#prev'); if (!el) return;
    if (draft.kind === 'match') {
      const k = compiled(), bad = problem(Object.assign({}, k, { name: 'x' }));
      el.className = 'prev';
      if (bad) return el.replaceChildren(bad[1]);
      const o = E.evaluate(Object.assign({}, cur, { calcs: [k] })).calcs[k.id];
      return el.replaceChildren(h('div', { class: 'row' }, 'Adesso: ' + (o.rows ? summary(k, o) : o.why), h('span', { class: 'push' }, stamp(o.s))));
    }
    const k = compiled(), bad = draft.formula.trim() ? problem(Object.assign({}, k, { name: 'x' })) : null;
    el.className = 'prev' + (bad ? ' err' : '');
    if (!draft.formula.trim()) return el.replaceChildren('Tocca i tuoi dati e i segni qui sopra per scrivere il conto.');
    if (bad) return el.replaceChildren(bad[1]);
    const c = Object.assign({}, cur, { calcs: cur.calcs.filter(x => x.id !== k.id).concat(k) }), o = E.evaluate(c).calcs[k.id];
    el.replaceChildren(h('div', { class: 'row' }, (o.value == null ? o.why : 'Adesso fa ' + V(o.value, k.decimals === '' ? null : +k.decimals, typeof o.value === 'number' ? k.unit : '')), h('span', { class: 'push' }, stamp(o.s))),
      o.value != null && o.s === 'wait' ? o.why : o.lo != null ? E.fmtVal(o.lo) === E.fmtVal(o.hi) ? 'Deve fare ' + show(o.lo, k) : 'Va bene da ' + show(o.lo, k) + ' a ' + show(o.hi, k) : '');
  }
  const closeDraft = () => { draft = null; $('.calcform').remove(); refresh(); };
  function cancelDraft() {
    const d = draft, c = cur, lost = touched(d); closeDraft();
    if (lost) toast('Calcolo non salvato', () => { if (cur === c && !draft) { draft = d; render(); $('.calcform').scrollIntoView({ block: 'nearest' }); } });
  }
  function submitDraft(e, el) {
    e.preventDefault(); const k = compiled(), bad = problem(k);
    if (bad) { if (el[bad[0]]) el[bad[0]].focus(); return toast(bad[1]); }
    hideToast(); k.name = k.name.trim(); ['tolMinus', 'tolPlus'].forEach(f => { k[f] = k[f].trim(); });
    const i = cur.calcs.findIndex(x => x.id === k.id); if (i < 0) cur.calcs.push(k); else cur.calcs[i] = k;
    open = k.id; save(); flush(); closeDraft(); const b = $('[data-calc="' + k.id + '"]>button'); b.focus(); b.parentElement.scrollIntoView({ block: 'nearest' });
  }
  const formShell = (el, ...kids) => h('form', { class: 'form calcform', onsubmit: e => submitDraft(e, el), onkeydown: e => { if (e.key === 'Escape') cancelDraft(); } }, ...kids,
    h('div', { class: 'row' }, h('button', { class: 'btn main' }, 'Salva calcolo'), btn('Annulla', cancelDraft)));
  const tolFields = field => h('div', { class: 'cols' }, labeled('Tolleranza in meno', field('tolMinus', { placeholder: '0', inputmode: 'decimal' })), labeled('Tolleranza in più', field('tolPlus', { placeholder: '0', inputmode: 'decimal' })),
    labeled('Tolleranza in', h('select', { class: 'inp', value: draft.tolUnit, onchange: e => { draft.tolUnit = e.target.value; preview(); } }, h('option', { value: 'abs' }, 'numero'), h('option', { value: '%' }, '%'))));
  function matchForm() {
    const el = {}, all = E.index(cur).all.filter(x => x.kind === 'field' && E.canMatch(x.f)).sort((a, b) => (b.f.type === 'list') - (a.f.type === 'list'));
    const label = x => (x.name.trim() ? x.name + ' (' + x.group + ')' : 'Casella senza nome (' + x.group + ')');
    const redo = id => { const p = $('.calcs'), t = p.scrollTop; $('.calcform').replaceWith(matchForm()); p.scrollTop = t; preview(); const n = id && document.getElementById(id); if (n) n.focus(); };
    const field = (k, x) => (el[k] = h('input', Object.assign({ class: 'inp', name: k, value: draft[k], autocomplete: 'off', oninput: e => { draft[k] = e.target.value; preview(); } }, x)));
    const src = all.find(x => x.id === draft.source), cols = src && src.f.type === 'list' ? src.f.columns : [];
    el.source = h('select', { class: 'inp', id: 'm-src', value: draft.source, onchange: e => { draft.source = e.target.value; draft.sourceCol = ''; draft.targets = draft.targets.filter(t => t.field !== draft.source).map(t => ({ field: t.field, col: '' })); redo('m-src'); } },
      h('option', { value: '' }, 'Scegli…'), all.map(x => h('option', { value: x.id }, label(x))));
    el.sourceCol = cols.length ? h('select', { class: 'inp', id: 'm-col', value: draft.sourceCol, onchange: e => { draft.sourceCol = e.target.value; draft.targets.forEach(t => { if (!draft.sourceCol) t.col = ''; }); redo('m-col'); } },
      h('option', { value: '' }, 'No, basta che il lotto ci sia'), cols.map(k => h('option', { value: k.id }, k.name || 'Valore senza nome'))) : null;
    const others = all.filter(x => x.id !== draft.source);
    return formShell(el, labeled('Nome del calcolo', field('name', { placeholder: 'Per esempio: Lotti in produzione' })),
      labeled('Quali lotti cerchi?', el.source),
      el.sourceCol && labeled('Vuoi confrontare anche un valore?', el.sourceCol),
      draft.source && h('div', { class: 'lab2' }, 'Dove devono esserci?', h('div', { class: 'pick' }, others.length ? others.map(x => {
        const t = draft.targets.find(y => y.field === x.id);
        return h('div', {}, h('label', {}, h('input', { type: 'checkbox', id: 'm-' + x.id, checked: !!t, onchange: e => { if (e.target.checked) draft.targets.push({ field: x.id, col: '' }); else draft.targets = draft.targets.filter(y => y !== t); redo('m-' + x.id); } }), label(x)),
          t && draft.sourceCol && x.f.type === 'list' && x.f.columns.length > 0 && h('select', { class: 'inp', 'aria-label': 'Valore da confrontare in ' + label(x), value: t.col, onchange: e => { t.col = e.target.value; preview(); } }, h('option', { value: '' }, 'Basta che ci sia'), x.f.columns.map(k => h('option', { value: k.id }, k.name || 'Valore senza nome'))));
      }) : 'Serve un\'altra casella con dei lotti. Aggiungila a sinistra.')),
      draft.targets.length > 1 && labeled('Ogni lotto deve esserci', h('select', { class: 'inp', value: draft.need, onchange: e => { draft.need = e.target.value; preview(); } }, h('option', { value: 'all' }, 'in tutti i documenti'), h('option', { value: 'any' }, 'in almeno un documento'))),
      draft.source && h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: draft.strict, onchange: e => { draft.strict = e.target.checked; preview(); } }), 'Se trovo lotti in più, non va bene'),
      draft.sourceCol && tolFields(field), h('div', { id: 'prev', class: 'prev', 'aria-live': 'polite' }));
  }
  // Tastiera: [testo, da inserire, chiusura dopo il cursore, descrizione]
  const PAD = [['7'], ['8'], ['9'], ['÷', ' / '], ['('], [')'], ['x²', '²', '', 'Al quadrato'], ['4'], ['5'], ['6'], ['×', ' * '], ['√', '√(', ')', 'Radice quadrata'], ['ⁿ√', 'RADICE(', '; 3)', 'Radice con indice a scelta: RADICE(valore; indice)'], ['xʸ', '^', '', 'Potenza'],
    ['1'], ['2'], ['3'], ['−', ' - '], ['%', '%', '', 'Percento'], ['π', 'π', '', 'Pi greco'], ['×10ˣ', '*10^', '', 'Notazione scientifica'], ['0'], [','], ['00'], ['+', ' + '], [';', '; ', '', 'Separa i valori di una funzione'], ['x³', '³', '', 'Al cubo'], ['1/x', '1/(', ')', 'Inverso']];
  const fx = (name, tip, tail) => [name, name + '(', (tail || '') + ')', tip];
  const FX = {
    Funzioni: [fx('LOG', 'Logaritmo in base 10, oppure LOG(valore; base)'), fx('LN', 'Logaritmo naturale'), ['eˣ', 'EXP(', ')', 'Esponenziale'], ['10ˣ', '10^(', ')', 'Potenza di 10'], ['n!', '!', '', 'Fattoriale'], ['|x|', 'ASS(', ')', 'Valore senza segno'],
      ['e', 'E', '', 'Numero di Eulero'], fx('COMBINAZIONI', 'COMBINAZIONI(n; k)'), fx('PERMUTAZIONI', 'PERMUTAZIONI(n; k)'), fx('MCD', 'Massimo comune divisore'), fx('MCM', 'Minimo comune multiplo'), fx('RESTO', 'Resto della divisione: RESTO(a; b)')],
    Angoli: [...[['SEN', 'Seno'], ['COS', 'Coseno'], ['TAN', 'Tangente'], ['ASEN', 'Angolo dal seno'], ['ACOS', 'Angolo dal coseno'], ['ATAN', 'Angolo dalla tangente'], ['SENH', 'Seno iperbolico'], ['COSH', 'Coseno iperbolico'], ['TANH', 'Tangente iperbolica'], ['GRADI', 'Da radianti a gradi'], ['RADIANTI', 'Da gradi a radianti']].map(x => fx(...x))],
    Statistica: [...[['SOMMA', 'Somma dei valori'], ['MEDIA', 'Media'], ['MEDIANA', 'Valore centrale'], ['MIN', 'Il più piccolo'], ['MAX', 'Il più grande'], ['CONTA', 'Quanti valori ci sono'], ['PRODOTTO', 'Prodotto dei valori'], ['DEVST', 'Deviazione standard (campione)'], ['DEVSTP', 'Deviazione standard (tutti i valori)'], ['VAR', 'Varianza (campione)'], ['VARP', 'Varianza (tutti i valori)']].map(x => fx(...x))],
    Arrotonda: [fx('ARROTONDA', 'ARROTONDA(valore; decimali)', '; 2'), fx('ARROTECC', 'Per eccesso', '; 0'), fx('ARROTDIF', 'Per difetto', '; 0'), fx('TRONCA', 'Toglie i decimali'), fx('INT', 'Intero inferiore'), fx('SEGNO', '1, 0 oppure -1')],
    Altro: [fx('SE', 'SE(condizione; se vera; se falsa)'), fx('E', 'Tutte vere'), fx('O', 'Almeno una vera'), fx('NON', 'Il contrario'), ['=', ' = '], ['≠', ' ≠ '], ['<', ' < '], ['>', ' > '], ['≤', ' ≤ '], ['≥', ' ≥ '], fx('SCARTO', 'Differenza in %: SCARTO(a; b)'), fx('VALORE', 'Valore di un lotto: VALORE(lista; "lotto")'), fx('CONTIENE', 'CONTIENE(testo o lista; cosa cercare)'), fx('VUOTO', 'Vero se la casella è vuota'), ['OGGI', 'OGGI()', '', 'Data di oggi'], fx('SETTIMANA', 'Numero della settimana di una data')]
  };
  const TABS = ['I tuoi dati', 'Numeri', ...Object.keys(FX)], OPS = [['+', ' + '], ['−', ' - '], ['×', ' * '], ['÷', ' / '], ['('], [')']];
  let tab = 'I tuoi dati';
  function form() {
    if (draft.kind === 'match') return matchForm();
    let target = 'formula'; const el = {};
    const field = (k, x) => (el[k] = h('input', Object.assign({ class: 'inp', name: k, value: draft[k], autocomplete: 'off', spellcheck: 'false', oninput: e => { draft[k] = e.target.value; preview(); }, onfocus: () => { if (k === 'formula' || k === 'expected') target = k; } }, x)));
    const done = i => { draft[target] = i.value; i.focus(); preview(); };
    // Se c'è del testo selezionato, una funzione lo racchiude.
    const put = (s, tail) => {
      const i = el[target], a = i.selectionStart, b = i.selectionEnd, sel = tail ? i.value.slice(a, b) : '';
      i.setRangeText(s + sel + (tail || ''), a, b, 'end'); if (tail && !sel) i.selectionStart = i.selectionEnd = a + s.length;
      done(i);
    };
    const erase = () => {
      const i = el[target], b = i.selectionEnd; let a = i.selectionStart;
      if (a === b) { const m = /(\[[^\]]*\]|[A-ZÀ-Ý_]+\(| [-+*\/=<>≠≤≥] |[\s\S])$/.exec(i.value.slice(0, a)); a -= m ? m[0].length : 0; }
      i.setRangeText('', a, b, 'end'); done(i);
    };
    const key = ([t, s, tail, tip]) => h('button', { type: 'button', title: tip, 'aria-label': tip, onclick: () => put(s || t, tail) }, t);
    const clear = () => h('button', { type: 'button', title: 'Cancella tutto', onclick: () => { const i = el[target]; i.value = ''; done(i); } }, 'C'), back = () => h('button', { type: 'button', title: 'Cancella', 'aria-label': 'Cancella', onclick: erase }, '⌫');
    const fxBox = h('div', {}), drawFx = () => fxBox.replaceChildren(
      h('div', { class: 'tabs' }, TABS.map(n => h('button', { type: 'button', 'aria-pressed': String(n === tab), onclick: () => { tab = n; drawFx(); } }, n))),
      tab === 'Numeri' ? h('div', { class: 'pad' }, PAD.map(key)) : tab === 'I tuoi dati' ? boxKeys() : h('div', { class: 'keys' }, tab === 'Angoli' && h('select', { class: 'inp angle', 'aria-label': 'Unità degli angoli', value: draft.angle || 'deg', onchange: e => { draft.angle = e.target.value; preview(); } }, h('option', { value: 'deg' }, 'Angoli in gradi'), h('option', { value: 'rad' }, 'Angoli in radianti')), FX[tab].map(key)));
    const ix = E.index(cur), groups = new Map();
    ix.all.filter(x => x.id !== draft.id && x.kind !== 'match' && x.name.trim()).forEach(x => groups.set(x.group, (groups.get(x.group) || []).concat(x)));
    const boxKeys = () => h('div', { class: 'keys' }, [...groups].map(([g, l]) => [h('h3', {}, g), l.map(x => h('button', { type: 'button', onclick: () => {
      const t = E.labelFor(x.id, ix), w = x.kind === 'col' && x.f.type === 'number' ? 'SOMMA' : x.kind === 'field' && x.f.type === 'list' ? 'CONTA' : '';
      put(w && !/[(;]\s*$/.test(el[target].value.slice(0, el[target].selectionStart)) ? w + '(' + t + ')' : t);
    } }, x.name))]), !groups.size && h('h3', {}, 'Qui trovi le caselle a cui hai dato un nome.'));
    drawFx();
    return formShell(el,
      labeled('Nome del calcolo', field('name', { placeholder: 'Per esempio: Bilancio di massa' })),
      labeled('Conto da fare', field('formula', { placeholder: '[Casella A] + [Casella B]' })),
      h('div', { class: 'tool' }, h('div', { class: 'ops' }, OPS.map(key), back(), clear()), fxBox),
      h('div', { class: 'cols' }, labeled('Risultato atteso', field('expected', { placeholder: 'Es. 100' })), labeled('Unità', field('unit', { placeholder: 'kg, %…' })), labeled('Decimali', field('decimals', { type: 'number', min: 0, max: 10, placeholder: 'Tutti' }))),
      tolFields(field),
      h('div', { id: 'prev', class: 'prev', 'aria-live': 'polite' }),
      h('details', { class: 'help' }, h('summary', {}, 'Esempi di conti'), h('table', {}, [
        ['SOMMA, MEDIA, MIN, MAX', 'SOMMA([A]; [B]; [C]), ignora le caselle vuote'], ['Potenze e radici', '[A]^2, √([A]), RADICE([A]; 3)'], ['LOG, LN, EXP', 'LOG([A]) in base 10, LOG([A]; 2) in base 2'], ['SEN, COS, TAN', 'SEN(30) = 0,5 con gli angoli in gradi'], ['1,5E-3', 'notazione scientifica: 0,0015'], ['ARROTONDA', 'ARROTONDA([A]; 2)'], ['SCARTO', 'SCARTO([A]; [B]), differenza in % rispetto a B'],
        ['VALORE', 'VALORE([Quantità]; "L123"), il valore di un lotto in una lista'], ['CONTA', 'CONTA([Lotti]), quanti lotti ci sono'], ['SE, E, O, NON', 'SE([A] > 10; [B]; 0)'], ['[Lotto A] = [Lotto B]', 'confronta due caselle: positivo se uguali'], ['OGGI', '[Scadenza] - OGGI() dà i giorni che mancano'], ['SETTIMANA', 'SETTIMANA([Data]), il numero della settimana'], ['Ore', '[Fine] - [Inizio] dà i minuti']
      ].map(([a, b]) => h('tr', {}, h('td', {}, h('code', {}, a)), h('td', {}, b)))), h('p', {}, 'Decimali con la virgola, valori separati da punto e virgola. Se scegli i decimali, conta il risultato arrotondato.')));
  }

  // ---------- Stampa ed esportazione ----------
  const val = f => { try { return f.type === 'list' ? E.keysOf(f).map(r => r.key + f.columns.map((k, n) => { const v = val({ type: k.type, unit: k.unit, value: f.rows[r.i].vals[n] }); return v ? ', ' + (k.name || 'Valore') + ' ' + v : ''; }).join('')).join('; ') : f.type === 'number' ? f.value + (f.value && f.unit ? ' ' + f.unit : '') : f.type === 'date' ? V(E.dayFromISO(f.value)) : f.type === 'bool' ? { si: 'Sì', no: 'No' }[f.value] || '' : f.value; } catch (e) { return f.value; } };
  const listPaper = f => h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, f.keyLabel), f.columns.map(k => h('th', {}, k.name)))), h('tbody', {}, E.keysOf(f).map(r => h('tr', {}, h('td', {}, r.key), f.columns.map((k, n) => h('td', {}, val({ type: k.type, unit: k.unit, value: f.rows[r.i].vals[n] })))))));
  const paperField = f => h('div', {}, (f.name || 'Casella') + ': ', f.type === 'list' && E.keysOf(f).length ? listPaper(f) : h('b', {}, val(f) || '______'));
  function print(c) {
    const r = E.evaluate(c), s = db.set;
    $('#print').replaceChildren(...[
      h('header', {}, s.logo && h('img', { src: s.logo, alt: '' }), h('div', {}, h('h1', {}, c.name.trim() || 'Senza nome'), (s.company ? s.company + ', ' : '') + 'stampato il ' + fmtDate(new Date().toISOString())), h('strong', { class: r.final }, c.calcs.length ? word(r.final, true) : '')),
      c.general && c.general.fields.length > 0 && h('div', { class: 'gen' }, h('h2', {}, E.GENERAL), c.general.fields.map(paperField)),
      h('table', { class: 'points' }, h('thead', {}, h('tr', {}, ['', 'Punto', 'Dati'].map(t => h('th', {}, t)))), h('tbody', {}, c.points.map((p, i) => h('tr', {}, h('td', {}, p.done ? '☑' : '☐'), h('td', {}, p.title.trim() || 'Punto ' + (i + 1), infoText(p).map(t => h('div', { class: 'info' }, t))), h('td', {}, p.fields.map(paperField)))))),
      c.calcs.length > 0 && h('h2', {}, 'Calcoli'),
      c.calcs.length > 0 && h('table', {}, h('thead', {}, h('tr', {}, ['Calcolo', 'Dettagli', 'Esito'].map(t => h('th', {}, t)))), h('tbody', {}, c.calcs.map(k => { const o = r.calcs[k.id]; return h('tr', {}, h('td', {}, k.name), h('td', {}, facts(k, o).map(([a, b]) => h('div', {}, a + ': ' + b)), o.s === 'wait' && o.why), h('td', { class: o.s }, word(o.s))); }))),
      h('div', { class: 'sign' }, h('span', {}, 'Data'), h('span', {}, 'Firma'))].filter(Boolean));
    if (online) { // il riquadro online non può stampare: mostra il foglio
      const d = modal('Anteprima di stampa', h('div', { class: 'paper' }, [...$('#print').childNodes]), h('div', { class: 'row' }, h('span', {}, 'Nel programma per Windows da qui stampi o salvi in PDF.'), btn('Chiudi', () => d.close(), 'main push')));
      d.classList.add('wide'); d.scrollTop = 0; return;
    }
    const go = () => window.print(), img = $('#print img');
    if (img && img.decode) img.decode().then(go, go); else go();
  }
  const safeName = s => (s || 'checklist').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 80) || 'checklist';
  async function download(name, text, type) {
    if (online) {
      try {
        const d = window.claude && await window.claude.use('downloads'); if (!d) throw {};
        await d.save({ filename: name, data: text }); toast('File salvato: ' + name);
      } catch (e) { if (e.code !== 'declined') toast('Da qui non riesco a salvare il file. Nel programma per Windows si può.'); }
      return;
    }
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast('File salvato: ' + name);
  }
  function csv(c) {
    const back = cur; cur = c; try { csv0(c); } finally { cur = back; }
  }
  function csv0(c) {
    // In Excel la data resta una data e la settimana ha la sua colonna.
    const week = (t, v) => { const d = t === 'date' && E.dayFromISO(v); return d ? E.weekOf(d).w : ''; };
    const r = E.evaluate(c), rows = [['Checklist', c.name.trim() || 'Senza nome'], ['Esito finale', c.calcs.length ? word(r.final, true) : ''], [], ['Punto', 'Controllato', 'Casella', 'Dato', 'Unità', 'Settimana']];
    const ticked = p => (c.general && p.id === c.general.id ? '' : p.done ? 'Sì' : 'No');
    E.holders(c).filter(p => p.fields.length || ticked(p)).forEach(p => (p.fields.length ? p.fields : [null]).forEach(f => f && f.type === 'list' && E.keysOf(f).length ? E.keysOf(f).forEach(r => {
      const start = [p.title, ticked(p)];
      rows.push([...start, (f.name || 'Casella') + ', ' + f.keyLabel, r.key, '']);
      f.columns.forEach((k, n) => { const v = f.rows[r.i].vals[n]; rows.push([...start, (f.name || 'Casella') + ', ' + (k.name || 'Valore') + ' di ' + r.key, k.type === 'number' ? v : k.type === 'date' ? E.fmtVal(E.dayFromISO(v)) : v, k.unit, week(k.type, v)]); });
    }) : rows.push([p.title, ticked(p), f ? f.name || 'Casella' : '', f ? (f.type === 'number' ? f.value : f.type === 'date' ? E.fmtVal(E.dayFromISO(f.value)) : val(f)) : '', f ? f.unit : '', f ? week(f.type, f.value) : ''])));
    if (c.points.some(hasInfo)) rows.push([], ['Punto', 'Informazione', 'Testo']);
    c.points.filter(hasInfo).forEach(p => { const t = p.title.trim() || 'Punto ' + (c.points.indexOf(p) + 1); p.info.rows.filter(r => r.value.trim()).forEach(r => rows.push([t, r.name, r.value])); if (p.info.note.trim()) rows.push([t, 'Note', p.info.note.trim()]); });
    rows.push([], ['Calcolo', 'Risultato', 'Atteso', 'Minimo accettato', 'Massimo accettato', 'Unità', 'Esito']);
    const n = v => (typeof v === 'number' ? String(E.tidy(v)).replace('.', ',') : E.fmtVal(v));
    c.calcs.forEach(k => { const o = r.calcs[k.id]; if (k.kind === 'match') { rows.push([k.name, o.rows ? summary(k, o) : o.why, '', '', '', '', word(o.s)]); return; } rows.push([k.name, n(o.value), n(o.expected), n(o.lo), n(o.hi), k.unit, word(o.s)]); });
    // Un testo che inizia con = + - @ verrebbe eseguito da Excel come formula.
    const cell = v => { v = String(v == null ? '' : v); if (/^[=+\-@\t]/.test(v) && !/^[+-]?[\d.,]+$/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    download(safeName(c.name) + '.csv', '\ufeff' + rows.map(x => x.map(cell).join(';')).join('\r\n'), 'text/csv');
  }
  function pick(accept, fn) { const i = h('input', { type: 'file', accept, onchange: () => i.files[0] && fn(i.files[0]) }); i.click(); }
  function importFile() {
    pick('.json', async file => {
      let list, configs, style;
      try {
        const o = JSON.parse(await file.text()), read = l => (Array.isArray(l) ? l : []).map(x => E.normalize(E.reid(E.normalize(x))));
        configs = read(o.configs).map(emptied); style = readStyle(o.style);
        list = read(o.checklists || o.configs || o.style ? o.checklists : [o]);
        if (!list.length && !configs.length && !style) throw new Error();
      } catch (e) { return toast(e instanceof E.FErr ? e.message : 'Questo file non è una checklist salvata da qui'); }
      list.forEach(c => { c.created = c.created || new Date().toISOString(); db.checklists.push(c); save(c); });
      configs.forEach(c => { c.name = freeName(c.name); c.created = new Date().toISOString(); db.configs.push(c); save(c, 'configs'); });
      const one = list.concat(configs); render(); if (style) askStyle(style);
      if (one.length) toast(one.length === 1 ? (configs.length ? 'Configurazione aggiunta: ' : 'Aggiunta: ') + one[0].name : 'Ho aggiunto: ' + [list.length && list.length + ' checklist', configs.length && many(configs.length, 'configurazione', 'configurazioni')].filter(Boolean).join(' e '));
    });
  }

  // ---------- Impostazioni ----------
  const STYLE = ['company', 'logo', 'accent', 'theme', 'zoom', 'pos', 'neg', 'wait', 'dates'];
  const myStyle = () => Object.fromEntries(STYLE.map(k => [k, db.set[k]]));
  // Dal file si prendono solo impostazioni conosciute e valide.
  function readStyle(o) {
    if (!o || typeof o !== 'object') return null;
    const one = (...l) => v => l.includes(v), ok = { accent: v => /^#[0-9a-f]{6}$/i.test(v), logo: v => !v || /^data:image\/(png|jpeg);base64,/.test(v), theme: one('auto', 'light', 'dark'), zoom: one('0.9', '1', '1.15', '1.3'), dates: one('both', 'date', 'week') };
    const l = STYLE.filter(k => typeof o[k] === 'string' && (!ok[k] || ok[k](o[k]))).map(k => [k, o[k]]);
    return l.length ? Object.fromEntries(l) : null;
  }
  function askStyle(s) {
    if (Object.keys(s).every(k => s[k] === db.set[k])) return;
    const d = modal('Uso anche le impostazioni del file?', h('p', { style: 'margin:0' }, 'Cambiano nome dell\'azienda, logo, colori, tema, date e scritte degli esiti. Le checklist non si toccano.'),
      h('div', { class: 'row' }, btn('Sì, usale', () => { d.close(); Object.assign(db.set, s); saveSet(); render(); toast('Impostazioni cambiate'); }, 'main'), btn('No, tieni le mie', () => d.close())));
  }
  function settings() {
    const s = db.set, upd = (k, v) => { s[k] = v; saveSet(); render(); };
    const text = (k, ph) => h('input', { class: 'inp', value: s[k], placeholder: ph || '', onchange: e => { upd(k, e.target.value.trim() || DEFAULTS[k]); e.target.value = s[k]; } });
    const logo = h('span', {}), drawLogo = () => logo.replaceChildren(s.logo ? btn('Togli il logo', () => { upd('logo', ''); drawLogo(); }) : btn('Scegli un\'immagine', () => pick('image/png,image/jpeg', async f => {
      try {
        const u = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
        const im = new Image(); im.src = u; await im.decode();
        const z = Math.min(1, 480 / im.width, 200 / im.height), c = h('canvas', { width: Math.max(1, Math.round(im.width * z)), height: Math.max(1, Math.round(im.height * z)) });
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); upd('logo', c.toDataURL('image/png')); drawLogo();
      } catch (e) { toast('Non riesco a leggere questa immagine'); }
    })));
    drawLogo();
    const upNote = h('span', { id: 'upnote', 'aria-live': 'polite' });
    const d = modal('Impostazioni', h('div', { class: 'form' },
      labeled('Nome dell\'azienda', text('company', 'Si vede in alto e sui fogli stampati')), h('div', { class: 'lab2' }, 'Logo', logo),
      h('div', { class: 'cols' }, labeled('Colore', h('input', { class: 'inp', type: 'color', value: s.accent, style: 'height:2.4rem', onchange: e => upd('accent', e.target.value) })),
        labeled('Tema', h('select', { class: 'inp', value: s.theme, onchange: e => upd('theme', e.target.value) }, [['auto', 'Automatico'], ['light', 'Chiaro'], ['dark', 'Scuro']].map(([v, t]) => h('option', { value: v }, t)))),
        labeled('Dimensione testo', h('select', { class: 'inp', value: s.zoom, onchange: e => upd('zoom', e.target.value) }, [['0.9', 'Piccola'], ['1', 'Normale'], ['1.15', 'Grande'], ['1.3', 'Molto grande']].map(([v, t]) => h('option', { value: v }, t))))),
      labeled('Come vuoi vedere le date?', h('select', { class: 'inp', value: s.dates, onchange: e => upd('dates', e.target.value) }, [['both', 'Data e numero della settimana'], ['date', 'Solo data'], ['week', 'Solo numero della settimana']].map(([v, t]) => h('option', { value: v }, t)))),
      h('div', { class: 'cols' }, labeled('Se va bene scrivi', text('pos')), labeled('Se non va bene scrivi', text('neg')), labeled('Se mancano dati scrivi', text('wait'))),
      h('div', { class: 'lab2' }, 'Copia di riserva', h('div', {}, btn('Salva una copia di tutto', () => exportFile('checklist-copia-' + E.todayISO(), { checklists: db.checklists, configs: db.configs, style: myStyle() })))),
      h('div', { class: 'lab2' }, 'Per un altro PC, senza i dati', h('div', { class: 'row', style: 'margin:0' }, btn('Esporta configurazioni e impostazioni', () => exportFile('configurazioni-' + E.todayISO(), { configs: db.configs, style: myStyle() })), btn('Importa', () => { d.close(); importFile(); }))),
      !online && h('div', { class: 'lab2' }, 'Aggiornamenti', h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: s.update, onchange: e => upd('update', e.target.checked) }), 'Aggiorna il programma da solo'),
        h('div', { class: 'row', style: 'margin:0' }, btn('Controlla adesso', async e => { const b = e.currentTarget; b.disabled = true; upNote.textContent = 'Controllo…'; await askUpdate('POST'); b.disabled = false; }), upNote)),
      h('div', { class: 'lab2' }, 'I tuoi dati sono qui', h('span', { style: 'overflow-wrap:anywhere;user-select:all;color:var(--ink)' }, db.dir))),
      h('p', { style: 'margin:1rem 0 0;color:var(--dim)' }, credits()),
      h('div', { class: 'row' }, btn('Chiudi', () => d.close(), 'main push')));
  }

  // ---------- Aggiornamenti (solo nell'exe) ----------
  const UP = { latest: () => 'Hai già l\'ultima versione.', ready: v => 'La versione ' + v + ' è pronta. Chiudi e riapri il programma per usarla.', manual: v => 'C\'è la versione ' + v + ', ma qui non riesco a installarla.', error: () => 'Non riesco a controllare. Riprova più tardi.' };
  let newVersion = null;
  function upBar() {
    const old = $('.update'); if (old) old.remove(); if (!newVersion) return;
    $('#app').prepend(h('div', { class: 'update', role: 'status' }, h('span', {}, UP[newVersion.state](newVersion.version)), newVersion.state === 'manual' && h('a', { href: newVersion.url, target: '_blank', rel: 'noopener' }, 'Scaricala da GitHub'),
      h('button', { type: 'button', class: 'link', onclick: () => { newVersion = null; clearInterval(upT); upBar(); } }, 'Ho capito')));
  }
  async function askUpdate(method) {
    try {
      const u = await (await call(method || 'GET', '/api/update')).json(), n = $('#upnote');
      if (n && method) n.textContent = UP[u.state] ? UP[u.state](u.version) : 'Questa copia di prova non si aggiorna.';
      if ((u.state === 'ready' || u.state === 'manual') && !newVersion) { newVersion = u; upBar(); }
    } catch (e) { /* programma in chiusura */ }
  }
  let upT;

  // ---------- Guida ----------
  function guide() {
    const b = (name, value, unit) => h('div', { class: 'box' }, h('div', { class: 'cap' }, h('span', { class: 'ghost' }, name)), h('div', { class: 'val' }, h('div', { class: 'inp' }, value), unit && h('span', {}, unit)));
    const row = (name, s) => h('div', {}, h('b', {}, name), stamp(s));
    const table = (head, rows) => h('table', { class: 'found' }, h('tr', {}, head.map(x => h('th', {}, x))), rows.map(l => h('tr', {}, l.map(x => h('td', { class: /^✓/.test(x) ? 'yes' : /^✕/.test(x) ? 'no' : '' }, x)))));
    const steps = [
      ['Funziona così', 'A sinistra scrivi i dati. A destra vedi se i conti tornano. In "Dati generali" metti quello che vale per tutta la tracciabilità. Tutto si salva da solo.',
        () => h('div', { class: 'split' }, h('div', {}, h('b', {}, 'Checklist'), h('i', {}, 'I tuoi dati')), h('div', {}, h('b', {}, 'Calcoli'), h('i', {}, 'Torna o non torna?')))],
      ['Scrivi i dati', 'Premi "+ Aggiungi punto" e scrivi cosa controlli. Poi premi "+ Casella", scegli cosa ci va dentro, dalle un nome e scrivi il dato. Con la freccia chiudi il punto. Con il tasto destro ci aggiungi informazioni.',
        () => h('div', { class: 'line' }, h('b', {}, 'Pesatura'), b('Peso lordo', '105,5', 'kg'), b('Tara', '5', 'kg'))],
      ['Hai più lotti?', 'Premi "+ Casella" e scegli "Lista di lotti": una riga per ogni lotto. Con "+ Valore" aggiungi quantità, scadenza o quello che ti serve.',
        () => table(['Lotto', 'Quantità', 'Scadenza'], [['L2451', '400 kg', '10/03/2027'], ['L2452', '350 kg', '18/03/2027'], ['L2453', '250 kg', '02/04/2027']])],
      ['Fai un conto', 'Premi "+ Nuovo calcolo", poi "Fai un conto". Tocca i dati da usare, scrivi quanto deve fare e quanta tolleranza dai.',
        () => h('div', { class: 'rows' }, h('div', {}, h('div', { class: 'inp' }, '[Peso lordo] - [Tara]')), h('div', { class: 'line' }, b('Risultato atteso', '100', 'kg'), b('Tolleranza', '± 0,5', 'kg')))],
      ['Cerca i lotti in altri documenti', 'Premi "+ Nuovo calcolo", poi "Cerca i lotti in altri documenti". Scegli i lotti e dove devono esserci: vedi subito quali mancano.',
        () => table(['Lotti nel DDT', 'Registro', 'Produzione'], [['L2451', '✓ Presente', '✓ Presente'], ['L2452', '✓ Presente', '✕ Manca'], ['L2453', '✓ Presente', '✓ Presente']])],
      ['Guarda l\'esito', '"' + db.set.wait + '" vuol dire che manca qualche dato. Tocca un calcolo per capire il perché. Per rivedere questa guida premi "?" in alto.',
        () => h('div', { class: 'rows' }, row('Peso netto', 'pos'), row('Lotti in produzione', 'neg'), row('Temperatura', 'wait'))],
      ['Riusala quando vuoi', 'Per ricominciare premi "Togli spunte e dati". Per tenere punti e calcoli da parte premi "⋯" in alto e poi "Salva come configurazione": la puoi anche portare su un altro PC.',
        () => h('div', { class: 'rows' }, ['Salva come configurazione', 'Esporta la configurazione, senza dati', 'Importa'].map(t => h('div', {}, h('b', {}, t))))]
    ];
    let i = 0;
    const d = h('dialog', { class: 'guide', 'aria-label': 'Guida', onclose: () => { d.remove(); if (!db.set.guide) { db.set.guide = true; saveSet(); } } });
    const draw = go => {
      const [t, text, pic] = steps[i], last = i === steps.length - 1;
      const next = btn(last ? 'Inizia' : 'Avanti', () => { if (last) d.close(); else { i++; draw(true); } }, 'main');
      d.replaceChildren(h('div', { class: 'show', 'aria-hidden': 'true' }, pic()), h('div', { 'aria-live': 'polite' }, h('h2', {}, t), h('p', {}, text)),
        h('div', { class: 'row' }, h('span', { style: 'color:var(--dim)' }, (i + 1) + ' di ' + steps.length), !last && btn('Chiudi la guida', () => d.close(), 'add'), h('span', { class: 'push' }), i > 0 && btn('Indietro', () => { i--; draw(true); }), next));
      if (go) next.focus();
    };
    draw(); $('#stage').append(d); d.showModal(); d.querySelector('.main').focus();
  }

  // ---------- Avvio ----------
  async function start() {
    const o = await (await call('GET', '/api/state')).json(); let broken = o.unreadable.length;
    db.dir = o.dir; if (/^\d+\.\d+\.\d+$/.test(o.version)) version = o.version;
    Object.assign(db.set, o.settings.find(x => x.id === 'app'));
    const good = readStyle(db.set) || {}; STYLE.forEach(k => { if (!(k in good)) db.set[k] = DEFAULTS[k]; });
    o.checklists.forEach(c => { try { db.checklists.push(E.normalize(c)); } catch (e) { broken++; } });
    (o.configs || []).forEach(c => { try { db.configs.push(E.normalize(c)); } catch (e) { broken++; } });
    // Si parte da vuoto. Dall'anteprima online va tolto anche l'esempio della prima versione.
    if (online) db.checklists.filter(c => c.id === 'esempio').forEach(c => { db.checklists = db.checklists.filter(x => x !== c); drop(c); });
    if (!db.set.started) { db.set.started = true; if (!db.checklists.length) { const c = { id: E.uid(), name: 'Nuova checklist', created: new Date().toISOString(), points: [], calcs: [] }; db.checklists.push(c); save(c); db.set.last = c.id; } saveSet(); }
    cur = db.checklists.find(c => c.id === db.set.last) || null; render();
    if (!db.set.guide) guide();
    if (broken) toast(broken + ' file rovinati, non riesco ad aprirli. Sono in ' + db.dir, null, 15000);
    if (online) return;
    if (db.set.seen !== version) { if (db.set.seen && !broken) toast('Programma aggiornato alla versione ' + version); db.set.seen = version; saveSet(); }
    new EventSource('/api/alive?t=' + encodeURIComponent(token));
    setTimeout(() => askUpdate(), 8000); upT = setInterval(() => askUpdate(), 60000);
  }
  const started = start(); started.catch(e => $('#app').replaceChildren(h('p', { class: 'alarm' }, 'Non riesco a leggere i dati: ' + e.message)));
  // Se l'anteprima viene ripubblicata mentre è aperta, conserva il calcolo in modifica.
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ draft, open }));
  if (hot && hot.ready) hot.ready(d => started.then(() => { if (cur && d && (d.draft || d.open)) { draft = d.draft; open = d.open; render(); } }));
})();
