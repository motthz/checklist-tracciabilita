/* Motore di calcolo: formule, regole ed esiti. Nessuna dipendenza dall'interfaccia. */
(function (root) {
  'use strict';

  class FErr extends Error {}
  class Day { constructor(n) { this.n = n; } }
  // Valori di un elenco: items[i] è riferito al lotto keys[i]
  class List { constructor(items, keys, name) { this.items = items; this.keys = keys; this.name = name; } toString() { return this.items.map(x => fmtVal(x)).join('; '); } }
  const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();

  const uid = () => 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---------- Numeri e date ----------
  // Restituisce un numero, null se vuoto, NaN se non valido o ambiguo.
  function parseNum(raw) {
    let s = String(raw == null ? '' : raw).replace(/[\s\u00a0']/g, '');
    if (s === '') return null;
    if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(s) && !/^[+-]?0\./.test(s)) {
      if ((s.match(/\./g) || []).length === 1) return NaN; // "1.500": mille e cinque o uno e mezzo?
      return Number(s.replace(/\./g, ''));
    }
    if (/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
    if (/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return Number(s.replace(',', '.'));
    return NaN;
  }
  const isAmbiguous = raw => /^[+-]?[1-9]\d{0,2}\.\d{3}$/.test(String(raw).trim());

  const ambiguous = raw => { const t = String(raw).trim(); return 'Scrivi ' + t.replace('.', '') + ' oppure ' + t.replace('.', ','); };

  function dayFromISO(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return null;
    const t = Date.UTC(+m[1], m[2] - 1, +m[3]);
    const d = new Date(t);
    if (d.getUTCMonth() !== m[2] - 1 || m[1] < 1000) return null;
    return new Day(Math.round(t / 864e5));
  }
  function isoFromDay(d) { return new Date(d.n * 864e5).toISOString().slice(0, 10); }
  function todayISO() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  // Settimana ISO 8601, quella dei calendari italiani: da lunedì, la prima contiene il 4 gennaio.
  function weekOf(d) {
    const thu = d.n + 3 - (((d.n + 3) % 7) + 7) % 7; // giovedì della stessa settimana (il giorno 0 era un giovedì)
    const y = new Date(thu * 864e5).getUTCFullYear();
    return { w: 1 + Math.floor((thu - Date.UTC(y, 0, 1) / 864e5) / 7), y };
  }
  function round(x, n) {
    const p = Math.pow(10, n), y = Number((Math.abs(x) * p).toPrecision(15));
    return Math.sign(x) * Math.round(y) / p;
  }
  // Toglie il rumore binario (0,30000000000000004) senza perdere i numeri molto piccoli.
  const tidy = x => Number(x.toPrecision(12));
  function fmtNum(x, dec) {
    if (dec == null && x && (Math.abs(x) < 1e-5 || Math.abs(x) >= 1e15)) {
      const [m, e] = x.toExponential(6).split('e');
      return Number(m).toLocaleString('it-IT', { maximumFractionDigits: 6 }) + ' × 10^' + Number(e);
    }
    const o = dec == null ? { maximumFractionDigits: 6 } : { minimumFractionDigits: Math.max(0, dec), maximumFractionDigits: Math.max(0, dec) };
    return (Object.is(x, -0) ? 0 : x).toLocaleString('it-IT', Object.assign({ useGrouping: 'always' }, o));
  }
  function fmtVal(v, dec, unit) {
    if (v == null) return '';
    if (v instanceof List) return String(v);
    let s;
    if (v instanceof Day) { const i = isoFromDay(v); return i.slice(8) + '/' + i.slice(5, 7) + '/' + i.slice(0, 4); }
    if (typeof v === 'boolean') return v ? 'Sì' : 'No';
    if (typeof v === 'number') s = fmtNum(v, dec); else s = String(v);
    return unit ? s + ' ' + unit : s;
  }

  // ---------- Analisi delle formule ----------
  function tokenize(src) {
    const out = []; let i = 0;
    while (i < src.length) {
      const r = src.slice(i); let m;
      if ((m = /^\s+/.exec(r))) { i += m[0].length; continue; }
      if ((m = /^"([^"]*)"/.exec(r))) out.push({ t: 'str', v: m[1] });
      else if ((m = /^\{([a-z0-9]+)\}/.exec(r))) out.push({ t: 'ref', v: m[1] });
      else if ((m = /^\[([^\]]*)\]/.exec(r))) throw new FErr('Non trovo la casella "' + m[1] + '", oppure il nome è ripetuto');
      else if ((m = /^[1-9]\d{0,2}\.\d{3}(?!\d)/.exec(r))) throw new FErr(ambiguous(m[0]));
      else if ((m = /^(\d+([.,]\d+)?|[.,]\d+)([eE][+-]?\d+)?/.exec(r))) out.push({ t: 'num', v: Number(m[0].replace(',', '.')) });
      else if (r.startsWith('!=')) throw new FErr('Per "diverso" scrivi ≠; per il fattoriale lascia uno spazio dopo !');
      else if ((m = /^[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ_0-9]*/.exec(r))) out.push({ t: 'id', v: m[0].toUpperCase() });
      else if ((m = /^(<>|<=|>=|[-+*\/^&=<>%();≤≥≠×÷−·!²³√π])/.exec(r))) {
        const map = { '−': '-', '·': '*', '≠': '<>', '≤': '<=', '≥': '>=', '×': '*', '÷': '/' };
        out.push({ t: 'op', v: map[m[0]] || m[0] });
      } else if (r[0] === ',') throw new FErr('Tra un valore e l\'altro usa il punto e virgola (;)');
      else throw new FErr('Non capisco "' + r[0] + '"');
      i += m[0].length;
    }
    return out;
  }

  const CONST = { VERO: true, FALSO: false, SI: true, 'SÌ': true, NO: false, PI: Math.PI, PIGRECO: Math.PI, E: Math.E };
  const cache = new Map();

  function parse(src) {
    if (cache.has(src)) { const c = cache.get(src); if (c instanceof FErr) throw c; return c; }
    let res;
    try { res = parse0(src); } catch (e) { cache.set(src, e); throw e; }
    if (cache.size > 2000) cache.clear();
    cache.set(src, res);
    return res;
  }
  function parse0(src) {
    const tk = tokenize(String(src).trim().replace(/^=/, '')); let p = 0;
    if (!tk.length) throw new FErr('Il conto è vuoto');
    const isOp = v => tk[p] && tk[p].t === 'op' && tk[p].v === v;
    const eat = v => { if (!isOp(v)) throw new FErr(tk[p] ? 'Manca "' + v + '"' : 'Il conto non è finito: manca "' + v + '"'); p++; };
    const bin = (next, ops) => () => {
      let a = next();
      while (tk[p] && tk[p].t === 'op' && ops.includes(tk[p].v)) { const o = tk[p++].v; a = { k: 'bin', o, a, b: next() }; }
      return a;
    };
    function atom() {
      const t = tk[p++];
      if (!t) throw new FErr('Il conto non è finito');
      if (t.t === 'num' || t.t === 'str') return { k: 'lit', v: t.v };
      if (t.t === 'ref') return { k: 'ref', v: t.v };
      if (t.t === 'id') {
        if (isOp('(')) {
          if (!FN[t.v]) throw new FErr('Non conosco la funzione ' + t.v);
          p++; const args = [];
          if (!isOp(')')) { args.push(expr()); while (isOp(';')) { p++; args.push(expr()); } }
          eat(')');
          const [, min, max] = FN[t.v];
          if (args.length < min) throw new FErr(args.length ? t.v + ': manca un valore, separalo con ;' : t.v + ': scrivi i valori tra le parentesi');
          if (args.length > max) throw new FErr(t.v + ': ci sono troppi valori');
          return { k: 'fn', f: t.v, args };
        }
        if (t.v in CONST) return { k: 'lit', v: CONST[t.v] };
        return { k: 'var', v: t.v };
      }
      if (t.v === 'π') return { k: 'lit', v: Math.PI };
      if (t.v === '√') return { k: 'fn', f: 'RADQ', args: [post()] };
      if (t.v === '(') { const e = expr(); eat(')'); return e; }
      throw new FErr('Questo è nel posto sbagliato: ' + t.v);
    }
    function post() { let a = atom(); for (;;) {
        if (isOp('%')) a = { k: 'pct', a };
        else if (isOp('!')) a = { k: 'fn', f: 'FATTORIALE', args: [a] };
        else if (isOp('²') || isOp('³')) a = { k: 'bin', o: '^', a, b: { k: 'lit', v: isOp('²') ? 2 : 3 } };
        else return a;
        p++;
      } }
    function unary() {
      if (isOp('-')) { p++; return { k: 'neg', a: unary() }; }
      if (isOp('+')) { p++; return unary(); }
      return post();
    }
    // Come in Excel: -2^2 = 4 e la potenza associa a sinistra.
    const pow = bin(unary, ['^']), mul = bin(pow, ['*', '/']), add = bin(mul, ['+', '-']), cat = bin(add, ['&']);
    const expr = bin(cat, ['=', '<>', '<', '<=', '>', '>=']);
    const e = expr();
    if (p < tk.length) throw new FErr('Questo è nel posto sbagliato: ' + tk[p].v);
    return e;
  }

  function num(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v instanceof Day) return v.n;
    if (v instanceof List) throw new FErr('"' + v.name + '" è una lista: usa SOMMA, MEDIA, MIN, MAX, CONTA o VALORE');
    const n = parseNum(v);
    if (n == null || Number.isNaN(n)) throw new FErr('"' + v + '" non è un numero');
    return n;
  }
  function bool(v) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    throw new FErr('Qui serve un confronto, per esempio [A] > 10');
  }
  // Confronto tollerante agli arrotondamenti binari (0,1 + 0,2 = 0,3)
  function cmp(a, b) {
    if (typeof a === 'string' && typeof b === 'string') return a.trim().localeCompare(b.trim(), 'it', { sensitivity: 'accent' });
    if (a instanceof Day !== b instanceof Day) throw new FErr('Una data si confronta solo con un\'altra data');
    if (typeof a === 'boolean' !== (typeof b === 'boolean')) throw new FErr('Un Sì/No si confronta solo con un altro Sì/No');
    const x = num(a), y = num(b), d = x - y;
    return Math.abs(d) <= Math.max(1e-12, 1e-10 * Math.max(Math.abs(x), Math.abs(y))) ? 0 : d;
  }
  const test = { '=': c => c === 0, '<>': c => c !== 0, '<': c => c < 0, '<=': c => c <= 0, '>': c => c > 0, '>=': c => c >= 0 };
  function fin(x) { if (!Number.isFinite(x)) throw new FErr('Questo conto non si può fare'); return x; }
  const strict = f => (a, ev) => { const v = a.map(ev); return v.includes(null) ? null : f(...v); };
  const flat = (a, ev) => a.map(ev).flatMap(x => (x instanceof List ? x.items : [x])).filter(x => x != null);
  const list = f => (a, ev) => { const v = flat(a, ev); return v.length ? f(v.map(num), v) : null; };
  const extreme = s => (_, v) => v.reduce((m, x) => (cmp(x, m) * s > 0 ? x : m));

  const n1 = f => [strict(x => fin(f(num(x)))), 1, 1];
  const whole = (x, max) => { const n = num(x); if (!Number.isInteger(n) || n < 0 || (max && n > max)) throw new FErr('Serve un numero intero' + (max ? ' da 0 a ' + max : ' non negativo')); return n; };
  const fact = n => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
  // Prodotto n·(n-1)···(n-k+1), diviso per k! se comb
  const choose = (n, k, comb) => { if (k > n) return 0; if (comb) k = Math.min(k, n - k); let r = 1; for (let i = 1; i <= k; i++) { r = r * (n - (comb ? k : i) + (comb ? i : 1)); if (comb) r = Math.round(r / i); if (!Number.isFinite(r)) break; } return fin(r); };
  const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
  const ints = f => list(v => { const n = v.map(x => whole(x)); if (n.some(x => x > Number.MAX_SAFE_INTEGER)) throw new FErr('Numero troppo grande'); return n.reduce(f); });
  // Trigonometria: gradi o radianti secondo l'impostazione del calcolo
  const snap = x => Number(x.toFixed(15));
  const trig = f => [(a, ev, env) => { const v = ev(a[0]); return v == null ? null : fin(snap(f(env.rad ? num(v) : num(v) % 360 * Math.PI / 180))); }, 1, 1];
  const arc = f => [(a, ev, env) => { const v = ev(a[0]); return v == null ? null : fin(env.rad ? f(num(v)) : tidy(f(num(v)) * 180 / Math.PI)); }, 1, 1];
  const mean = n => n.reduce((a, b) => a + b, 0) / n.length;
  const variance = sample => n => { if (n.length < 1 + sample) throw new FErr('Servono almeno due valori'); const m = mean(n); return n.reduce((s, x) => s + (x - m) ** 2, 0) / (n.length - sample); };
  const log = (x, b) => { if (x <= 0) throw new FErr('Il logaritmo richiede un numero maggiore di zero'); if (b === 10) return Math.log10(x); if (b === 2) return Math.log2(x); if (b <= 0 || b === 1) throw new FErr('Base del logaritmo non valida'); return Math.log(x) / Math.log(b); };
  const toward = f => strict((x, d) => { const p = Math.pow(10, d == null ? 0 : num(d)), y = Number((Math.abs(num(x)) * p).toPrecision(15)); return Math.sign(num(x)) * f(y) / p; });

  // nome: [funzione, min argomenti, max argomenti]
  const FN = {
    SOMMA: [list(n => n.reduce((a, b) => a + b, 0)), 1, 99],
    MEDIA: [list(n => n.reduce((a, b) => a + b, 0) / n.length), 1, 99],
    MIN: [list(extreme(-1)), 1, 99],
    MAX: [list(extreme(1)), 1, 99],
    CONTA: [(a, ev) => flat(a, ev).length, 1, 99],
    ASS: [strict(x => Math.abs(num(x))), 1, 1],
    ARROTONDA: [strict((x, n) => round(num(x), n == null ? 0 : num(n))), 1, 2],
    INT: [strict(x => Math.floor(num(x))), 1, 1],
    RADQ: [strict(x => fin(Math.sqrt(num(x)))), 1, 1],
    RESTO: [strict((a, b) => { if (num(b) === 0) throw new FErr('Non si può dividere per zero'); return num(a) - num(b) * Math.floor(num(a) / num(b)); }), 2, 2],
    SCARTO: [strict((a, b) => { if (num(b) === 0) throw new FErr('Non si può dividere per zero'); return Math.abs(num(a) - num(b)) / Math.abs(num(b)) * 100; }), 2, 2],
    POTENZA: [strict((x, y) => fin(Math.pow(num(x), num(y)))), 2, 2],
    RADICE: [strict((x, k) => {
      const v = num(x), n = num(k); if (n === 0) throw new FErr('Indice della radice non valido');
      const r = v < 0 && Math.abs(n % 2) === 1 ? -Math.pow(-v, 1 / n) : Math.pow(v, 1 / n), z = Math.round(r);
      return fin(Math.pow(z, n) === v ? z : r);
    }), 2, 2],
    EXP: n1(Math.exp), LN: n1(x => log(x, Math.E)), LOG: [strict((x, b) => fin(log(num(x), b == null ? 10 : num(b)))), 1, 2],
    FATTORIALE: [strict(x => fact(whole(x, 170))), 1, 1],
    COMBINAZIONI: [strict((n, k) => choose(whole(n), whole(k), true)), 2, 2], PERMUTAZIONI: [strict((n, k) => choose(whole(n), whole(k), false)), 2, 2],
    MCD: [ints(gcd), 1, 99], MCM: [ints((a, b) => (a && b ? a / gcd(a, b) * b : 0)), 1, 99],
    SEGNO: n1(Math.sign), INVERSO: [strict(x => { if (num(x) === 0) throw new FErr('Non si può dividere per zero'); return 1 / num(x); }), 1, 1],
    TRONCA: [toward(Math.floor), 1, 2], ARROTDIF: [toward(Math.floor), 1, 2], ARROTECC: [toward(Math.ceil), 1, 2],
    SEN: trig(Math.sin), COS: trig(Math.cos), TAN: trig(x => { if (Math.abs(Math.cos(x)) < 1e-15) throw new FErr('La tangente non esiste per questo angolo'); return Math.tan(x); }),
    ASEN: arc(Math.asin), ACOS: arc(Math.acos), ATAN: arc(Math.atan),
    SENH: n1(Math.sinh), COSH: n1(Math.cosh), TANH: n1(Math.tanh),
    GRADI: n1(x => x * 180 / Math.PI), RADIANTI: n1(x => x * Math.PI / 180),
    PRODOTTO: [list(n => fin(n.reduce((a, b) => a * b, 1))), 1, 99],
    MEDIANA: [list(n => { const s = [...n].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }), 1, 99],
    VAR: [list(variance(1)), 1, 99], VARP: [list(variance(0)), 1, 99],
    DEVST: [list(n => Math.sqrt(variance(1)(n))), 1, 99], DEVSTP: [list(n => Math.sqrt(variance(0)(n))), 1, 99],
    SE: [(a, ev) => { const c = ev(a[0]); if (c == null) return null; return bool(c) ? ev(a[1]) : a[2] ? ev(a[2]) : false; }, 2, 3],
    E: [(a, ev) => { const v = a.map(ev); if (v.some(x => x != null && !bool(x))) return false; return v.includes(null) ? null : true; }, 1, 99],
    O: [(a, ev) => { const v = a.map(ev); if (v.some(x => x != null && bool(x))) return true; return v.includes(null) ? null : false; }, 1, 99],
    NON: [strict(x => !bool(x)), 1, 1],
    VUOTO: [(a, ev) => ev(a[0]) == null, 1, 1],
    CONTIENE: [strict((t, s) => t instanceof List ? t.items.some(x => norm(fmtVal(x)) === norm(fmtVal(s))) : String(t).toLowerCase().includes(String(s).toLowerCase())), 2, 2],
    LUNGHEZZA: [strict(t => String(t).length), 1, 1],
    VALORE: [strict((l, k) => {
      if (!(l instanceof List)) throw new FErr('VALORE funziona solo con una lista');
      const v = l.items.filter((x, i) => norm(l.keys[i]) === norm(fmtVal(k)));
      if (!v.length) throw new FErr('"' + fmtVal(k) + '" non c\'è nella lista "' + l.name + '"');
      return v.length === 1 ? v[0] : v.reduce((a, b) => num(a) + num(b), 0);
    }), 2, 2],
    SETTIMANA: [strict(d => { if (!(d instanceof Day)) throw new FErr('SETTIMANA funziona solo con una data'); return weekOf(d).w; }), 1, 1],
    OGGI: [() => dayFromISO(todayISO()), 0, 0]
  };

  // Nomi inglesi o abbreviati accettati come equivalenti
  Object.entries({ SIN: 'SEN', ASIN: 'ASEN', SINH: 'SENH', TG: 'TAN', SQRT: 'RADQ', ABS: 'ASS', SUM: 'SOMMA', LOG10: 'LOG', MOD: 'RESTO' }).forEach(([a, b]) => { FN[a] = a === 'LOG10' ? [FN.LOG[0], 1, 1] : FN[b]; });
  const usesAngles = src => /(^|[^A-ZÀ-Ý_])(SEN|SIN|COS|TAN|TG|ASEN|ASIN|ACOS|ATAN)\s*\(/i.test(String(src || '').replace(/"[^"]*"|\{[^}]*\}/g, ''));

  function run(ast, env) {
    const ev = n => {
      switch (n.k) {
        case 'lit': return n.v;
        case 'ref': return env.ref(n.v);
        case 'var': if (env.vars && n.v in env.vars) return env.vars[n.v]; throw new FErr('Non capisco "' + n.v + '"');
        case 'pct': { const v = ev(n.a); return v == null ? null : num(v) / 100; }
        case 'neg': { const v = ev(n.a); return v == null ? null : -num(v); }
        case 'fn': return FN[n.f][0](n.args, ev, env);
        case 'bin': {
          const a = ev(n.a), b = ev(n.b);
          if (a == null || b == null) return null;
          if (test[n.o]) return test[n.o](cmp(a, b));
          if (n.o === '&') return fmtVal(a) + fmtVal(b);
          const x = num(a), y = num(b), da = a instanceof Day, db = b instanceof Day;
          if (n.o === '+') return da !== db ? new Day(Math.round(x + y)) : fin(x + y);
          if (n.o === '-') return da && !db ? new Day(Math.round(x - y)) : fin(x - y);
          if (n.o === '*') return fin(x * y);
          if (n.o === '/') { if (y === 0) throw new FErr('Non si può dividere per zero'); return fin(x / y); }
          return fin(Math.pow(x, y));
        }
      }
    };
    return ev(ast);
  }
  function refsOf(src) { return [...String(src || '').replace(/"[^"]*"/g, '').matchAll(/\{([a-z0-9]+)\}/g)].map(m => m[1]); }

  // ---------- Caselle e nomi ----------
  // Una checklist: { points: [{ id, title, done, fields: [{ id, name, type, unit, value }] }], calcs: [...] }
  // general: { id, fields } sono i dati validi per tutta la checklist, fuori dai punti.
  // Una casella di tipo "list" ha in più: keyLabel, columns: [{ id, name, type, unit }], rows: [{ id, key, vals: [un testo per colonna] }]
  // Un calcolo di tipo "match" cerca i lotti di `source` nelle caselle `targets: [{ field, col }]`.
  const CALCS = 'Calcoli', GENERAL = 'Dati generali';
  // Dati generali e punti insieme: tutto ciò che contiene caselle
  const holders = c => (c.general ? [Object.assign({ title: GENERAL }, c.general)] : []).concat(c.points.map((p, i) => Object.assign({}, p, { title: p.title.trim() || 'Punto ' + (i + 1) })));
  function index(c) {
    const all = [];
    holders(c).forEach(p => p.fields.forEach(f => {
      const group = p.title;
      all.push({ id: f.id, name: f.name, f, kind: 'field', group, path: [group, f.name] });
      (f.type === 'list' ? f.columns : []).forEach((k, n) => all.push({ id: k.id, name: k.name, f: k, kind: 'col', n, list: f, group: group + ' › ' + (f.name || 'Elenco'), path: [group, f.name, k.name] }));
    }));
    c.calcs.forEach(f => all.push({ id: f.id, name: f.name, f, kind: f.kind === 'match' ? 'match' : 'calc', group: CALCS, path: [CALCS, f.name] }));
    return { all, by: new Map(all.map(x => [x.id, x])) };
  }
  const clean = s => String(s || '').replace(/[\[\]>"]/g, '').replace(/\s+/g, ' ').trim();
  const key = s => clean(s).toLowerCase();
  function resolve(label, ix) {
    const only = a => (a.length === 1 ? a[0].id : null);
    // "Nome", "Punto > Nome" oppure "Punto > Elenco > Valore"
    const s = label.split('>').map(key);
    if (!s[s.length - 1]) return null;
    return only(ix.all.filter(x => s.length <= x.path.length && s.every((t, i) => t === key(x.path[x.path.length - s.length + i]))));
  }
  function labelFor(id, ix) {
    const x = ix.by.get(id);
    if (!x) return '[casella eliminata]';
    for (let n = 1; n <= x.path.length; n++) { const l = x.path.slice(-n).map(clean).join(' > '); if (resolve(l, ix) === id) return '[' + l + ']'; }
    return '{' + id + '}'; // stesso nome nello stesso punto
  }
  function toDisplay(src, ix) {
    return String(src || '').replace(/"[^"]*"|\{([a-z0-9]+)\}/g, (m, id) => (id ? labelFor(id, ix) : m));
  }
  function fromDisplay(txt, ix) {
    return String(txt || '').replace(/"[^"]*"|\[([^\]]*)\]/g, (m, l) => {
      if (l === undefined) return m;
      const id = resolve(l, ix); return id ? '{' + id + '}' : m;
    });
  }

  // ---------- Valutazione ----------
  function fieldValue(f) {
    const raw = f.value;
    if (raw == null || String(raw).trim() === '') return null;
    switch (f.type) {
      case 'number': {
        const n = parseNum(raw);
        if (Number.isNaN(n)) throw new FErr(isAmbiguous(raw) ? ambiguous(raw) : 'Qui va un numero');
        return n;
      }
      case 'bool': return raw === 'si';
      case 'date': { const d = dayFromISO(raw); if (!d) throw new FErr('Questa data non esiste'); return d; }
      case 'time': { const m = /^(\d{1,2}):(\d{2})/.exec(raw); if (!m) throw new FErr('Questa ora non esiste'); return +m[1] * 60 + +m[2]; }
      default: return String(raw);
    }
  }
  // Lotti scritti in una casella: righe di un elenco, oppure un testo (anche più lotti separati da ; o ,)
  function keysOf(f) {
    return f.type === 'list' ? f.rows.map((r, i) => ({ key: r.key.trim(), i })).filter(x => x.key)
      : String(f.value || '').split(/[;,\n]/).map(s => ({ key: s.trim(), i: -1 })).filter(x => x.key);
  }
  const canMatch = f => ['list', 'text', 'number', 'choice'].includes(f.type);
  const cell = (k, raw) => fieldValue({ type: k.type, value: raw });
  function listValue(f, n) {
    const rows = keysOf(f), k = f.columns[n];
    if (!rows.length) return null;
    if (!k) return new List(rows.map(r => r.key), rows.map(r => r.key), f.name);
    return new List(rows.map(r => {
      let v; try { v = cell(k, f.rows[r.i].vals[n]); } catch (e) { throw e instanceof FErr ? new FErr('"' + k.name + '" di ' + r.key + ': ' + e.message) : e; }
      // Un valore mancante non va ignorato: la somma sembrerebbe completa.
      if (v == null) throw new FErr('Manca "' + k.name + '" per ' + r.key);
      return v;
    }), rows.map(r => r.key), k.name);
  }
  // Errori di digitazione di un elenco, per cella: { "idRiga/n": messaggio } con n = -1 per il lotto
  function listErrors(f) {
    const o = {};
    f.rows.forEach(r => {
      if (!r.key.trim() && r.vals.some(has)) o[r.id + '/-1'] = 'In una riga manca il lotto';
      f.columns.forEach((k, n) => { try { cell(k, r.vals[n]); } catch (e) { if (!(e instanceof FErr)) throw e; o[r.id + '/' + n] = (k.name || 'Valore') + (r.key.trim() ? ' di ' + r.key.trim() : '') + ': ' + e.message; } });
    });
    return o;
  }

  // Cerca ogni lotto dell'elenco di partenza nei documenti scelti ed eventualmente confronta un valore.
  function match(k, ix) {
    const o = { s: 'wait', why: '', uses: [] }, stop = (why, err) => { o.why = why; if (err) o.err = why; return o; };
    const src = ix.by.get(k.source), tg = k.targets.map(t => ({ x: ix.by.get(t.field), col: t.col ? ix.by.get(t.col) : null, gone: !!t.col && !ix.by.has(t.col) }));
    if (!src || tg.some(t => !t.x || t.gone) || (k.sourceCol && !ix.by.has(k.sourceCol))) return stop('Una casella usata qui non c\'è più. Premi Modifica e scegline un\'altra', true);
    if (!tg.length) return stop('Scegli almeno un documento dove cercare', true);
    const all = [src].concat(tg.map(t => t.x)), broken = all.find(x => x.f.type === 'list' && Object.keys(listErrors(x.f)).some(e => e.endsWith('/-1')));
    if (broken) return stop('"' + broken.name + '": in una riga manca il lotto', true);
    const group = f => { const m = new Map(); keysOf(f).forEach(r => { const n = norm(r.key); if (!m.has(n)) m.set(n, { label: r.key, rows: [] }); m.get(n).rows.push(r.i); }); return m; };
    const S = group(src.f), T = tg.map(t => group(t.x.f)), empty = all.filter((x, i) => !(i ? T[i - 1] : S).size);
    if (empty.length) { o.missing = empty.map(x => x.name); return stop('Scrivi ancora: ' + [...new Set(o.missing)].join(', ')); }
    const tol = [k.tolMinus, k.tolPlus].map(t => (has(t) ? parseNum(t) : 0));
    const sc = k.sourceCol ? ix.by.get(k.sourceCol) : null;
    if (sc && tol.some(t => Number.isNaN(t) || t < 0)) return stop('Nella tolleranza va un numero, da zero in su', true);
    const read = (col, g) => {
      const v = g.rows.map(i => { let q; try { q = cell(col.f, col.list.rows[i].vals[col.n]); } catch (e) { throw e instanceof FErr ? new FErr('"' + col.name + '" di ' + g.label + ': ' + e.message) : e; } if (q == null) throw new FErr('Manca "' + col.name + '" per ' + g.label + ' in "' + col.list.name + '"'); return q; });
      // Lo stesso lotto su più righe: le quantità si sommano, gli altri valori devono coincidere.
      if (v.every(q => typeof q === 'number')) return v.reduce((a, b) => a + b, 0);
      return v.every(q => cmp(q, v[0]) === 0) ? v[0] : v.map(q => fmtVal(q)).join(' / ');
    };
    try {
      o.rows = [...S].map(([n, g]) => {
        const base = sc ? read(sc, g) : null;
        const cells = tg.map((t, i) => {
          const hit = T[i].get(n); if (!hit) return { found: false, ok: false };
          if (!sc || !t.col) return { found: true, ok: true };
          const v = read(t.col, hit); let ok;
          if (typeof base === 'number' && typeof v === 'number') {
            const [m, p] = k.tolUnit === '%' ? tol.map(x => Math.abs(base) * x / 100) : tol;
            ok = cmp(v, base - m) >= 0 && cmp(v, base + p) <= 0;
          } else ok = typeof base === typeof v && cmp(v, base) === 0;
          return { found: true, ok, v };
        });
        return { label: g.label, base, cells, ok: k.need === 'any' ? cells.some(c => c.ok) : cells.every(c => c.ok) };
      });
    } catch (e) { if (!(e instanceof FErr)) throw e; delete o.rows; return stop(e.message, true); }
    o.extra = tg.flatMap((t, i) => [...T[i]].filter(([n]) => !S.has(n)).map(([, g]) => ({ label: g.label, doc: t.x })));
    o.docs = tg.map(t => t.x); o.good = o.rows.filter(r => r.ok).length;
    o.s = o.good === o.rows.length && !(k.strict && o.extra.length) ? 'pos' : 'neg';
    return o;
  }
  const has = v => v != null && String(v).trim() !== '';

  function evaluate(c) {
    const ix = index(c), memo = new Map(), busy = new Set();
    function get(id) {
      if (memo.has(id)) { const m = memo.get(id); if (m.err) throw new FErr(m.err); return m.v; }
      const x = ix.by.get(id);
      if (!x) throw new FErr('Una casella usata nel conto non c\'è più');
      if (busy.has(id)) throw new FErr('"' + x.name + '" usa sé stesso: così il conto non finisce mai');
      busy.add(id);
      let m;
      try {
        let v;
        if (x.kind === 'match') throw new FErr('La ricerca dei lotti non si può usare in un conto');
        if (x.kind === 'calc') {
          v = run(parse(x.f.formula || ''), { ref: get, rad: x.f.angle === 'rad' });
          if (typeof v === 'number' && has(x.f.decimals)) v = round(v, +x.f.decimals);
        } else if (x.kind === 'col') v = listValue(x.list, x.n);
        else if (x.f.type === 'list') v = listValue(x.f);
        else {
          try { v = fieldValue(x.f); } catch (e) { throw e instanceof FErr ? new FErr('"' + x.name + '": ' + e.message) : e; }
        }
        m = { v };
      } catch (e) { if (!(e instanceof FErr)) throw e; m = { err: e.message }; }
      busy.delete(id); memo.set(id, m);
      if (m.err) throw new FErr(m.err);
      return m.v;
    }
    const safe = fn => { try { return { v: fn() }; } catch (e) { if (!(e instanceof FErr)) throw e; return { err: e.message }; } };
    // Caselle da cui dipende una formula, anche attraverso altri calcoli
    function leaves(src, seen = new Set()) {
      return refsOf(src).flatMap(id => {
        if (seen.has(id)) return []; seen.add(id);
        const x = ix.by.get(id);
        return !x ? [] : x.kind === 'calc' ? leaves(x.f.formula, seen) : [x];
      });
    }
    const fields = {}; // errori di digitazione
    const cells = {};
    ix.all.forEach(x => { if (x.kind === 'field' && x.f.type === 'list') { const e = listErrors(x.f), first = Object.values(e)[0]; Object.assign(cells, e); if (first) fields[x.id] = first; } else if (x.kind === 'field') { const s = safe(() => fieldValue(x.f)); if (s.err) fields[x.id] = s.err; } });

    const calcs = {}; let pos = 0, neg = 0;
    for (const k of c.calcs) {
      if (k.kind === 'match') { const m = calcs[k.id] = match(k, ix); if (m.s === 'pos') pos++; else if (m.s === 'neg') neg++; continue; }
      const o = { s: 'wait', why: '' };
      const r = safe(() => get(k.id));
      o.value = r.v;
      o.uses = [...new Set(refsOf(k.formula).concat(refsOf(k.expected)))].map(id => ix.by.get(id)).filter(Boolean)
        .map(x => Object.assign({ x }, safe(() => get(x.id))));
      if (r.err) o.err = r.err;
      else {
        const e = has(k.expected) ? safe(() => run(parse(k.expected), { ref: get, rad: k.angle === 'rad' })) : { v: typeof r.v === 'boolean' ? true : undefined };
        if (e.err) o.err = 'Risultato atteso: ' + e.err;
        else if (e.v === undefined && r.v != null) o.err = 'Scrivi quanto deve fare (risultato atteso)';
        else {
          o.expected = e.v;
          const tol = [k.tolMinus, k.tolPlus].map(t => (has(t) ? parseNum(t) : 0));
          if (tol.some(t => Number.isNaN(t) || t < 0)) o.err = 'Nella tolleranza va un numero, da zero in su';
          else if (e.v != null) {
            const measurable = v => typeof v === 'number' || v instanceof Day;
            const cmpd = safe(() => {
              if (measurable(e.v)) {
                const base = num(e.v), [m, p] = k.tolUnit === '%' ? tol.map(t => Math.abs(base) * t / 100) : tol;
                const back = n => (e.v instanceof Day ? new Day(n) : n);
                o.lo = back(base - m); o.hi = back(base + p);
                if (r.v == null) return null;
                o.diff = num(r.v) - base;
                return cmp(r.v, o.lo) >= 0 && cmp(r.v, o.hi) <= 0;
              }
              return r.v == null ? null : cmp(r.v, e.v) === 0;
            });
            if (cmpd.err) o.err = cmpd.err;
            else if (cmpd.v != null) o.s = cmpd.v ? 'pos' : 'neg';
          }
        }
      }
      if (o.s === 'wait') {
        const empty = [...new Set(leaves(k.formula).concat(leaves(k.expected)).filter(x => { const s = safe(() => get(x.id)); return !s.err && s.v == null; }).map(x => x.name))];
        o.missing = empty;
        o.why = o.err || (empty.length ? 'Scrivi ancora: ' + empty.join(', ') : 'Non ci sono abbastanza dati');
      }
      if (o.s === 'pos') pos++; else if (o.s === 'neg') neg++;
      calcs[k.id] = o;
    }
    const wait = c.calcs.length - pos - neg;
    return { fields, cells, calcs, pos, neg, wait, done: c.points.filter(p => p.done).length, final: neg ? 'neg' : wait || !pos ? 'wait' : 'pos' };
  }

  // Controllo statico di una formula: null se va bene, altrimenti il messaggio.
  function check(src, ix, selfId) {
    try {
      const walk = n => {
        if (n.k === 'ref' && !ix.by.has(n.v)) throw new FErr('Una casella usata nel conto non c\'è più');
        if (n.k === 'ref' && ix.by.get(n.v).kind === 'match') throw new FErr('La ricerca dei lotti non si può usare in un conto');
        if (n.k === 'var') throw new FErr('"' + n.v + '": non lo capisco. Scrivi le caselle tra [parentesi quadre] e i testi tra "virgolette"');
        [n.a, n.b].forEach(x => x && walk(x)); (n.args || []).forEach(walk);
      };
      walk(parse(src));
      const loops = (s, seen) => refsOf(s).some(id => { if (id === selfId) return true; if (seen.has(id)) return false; seen.add(id); const x = ix.by.get(id); return x && x.kind === 'calc' && loops(x.f.formula, seen); });
      if (selfId && loops(src, new Set())) throw new FErr('Questo calcolo usa sé stesso: così il conto non finisce mai');
      return null;
    } catch (e) { if (e instanceof FErr) return e.message; throw e; }
  }

  // Copia con nuovi identificativi, mantenendo i riferimenti interni
  function reid(obj) {
    const map = new Map();
    const scan = o => { if (o && typeof o === 'object') { if (typeof o.id === 'string') map.set(o.id, uid()); Object.values(o).forEach(scan); } };
    scan(obj);
    return JSON.parse(JSON.stringify(obj), function (k, v) {
      if (typeof v !== 'string') return v;
      if (k === 'id') return map.get(v);
      if (['source', 'sourceCol', 'field', 'col'].includes(k)) return map.get(v) || v;
      return k === 'formula' || k === 'expected' ? v.replace(/\{([a-z0-9]+)\}/g, (m, i) => (map.has(i) ? '{' + map.get(i) + '}' : m)) : v;
    });
  }

  // Riporta un file importato a una struttura sicura; lancia un errore se non è una checklist.
  function normalize(o) {
    if (!o || !Array.isArray(o.points) || !Array.isArray(o.calcs)) throw new FErr('Il file non contiene una checklist');
    const s = (v, d) => (v == null ? d || '' : String(v)), id = v => (/^[a-z0-9]{1,40}$/.test(v) ? v : uid());
    const type = (t, l) => (l.includes(t) ? t : 'text');
    const field = f => {
      const n = { id: id(f.id), name: s(f.name), type: type(f.type, ['number', 'text', 'date', 'time', 'bool', 'choice', 'list']),
        unit: s(f.unit), value: s(f.value), options: Array.isArray(f.options) ? f.options.map(String) : [] };
      if (n.type === 'list') {
        n.keyLabel = s(f.keyLabel, 'Lotto');
        n.columns = (f.columns || []).map(k => ({ id: id(k.id), name: s(k.name), type: type(k.type, ['number', 'text', 'date']), unit: s(k.unit) }));
        n.rows = (f.rows || []).map(r => ({ id: id(r.id), key: s(r.key), vals: n.columns.map((_, i) => s((r.vals || [])[i])) }));
      }
      return n;
    };
    // Informazioni libere su un punto: righe "nome, valore" e note
    const info = i => {
      if (!i || typeof i !== 'object') return {};
      const rows = (Array.isArray(i.rows) ? i.rows : []).filter(Boolean).map(r => ({ name: s(r.name), value: s(r.value) })).filter(r => r.name || r.value), note = s(i.note);
      return rows.length || note ? { info: { rows, note } } : {};
    };
    const calc = k => {
      const tol = { tolMinus: s(k.tolMinus), tolPlus: s(k.tolPlus), tolUnit: k.tolUnit === '%' ? '%' : 'abs' };
      if (k.kind === 'match') return Object.assign({ id: id(k.id), kind: 'match', name: s(k.name), source: s(k.source), sourceCol: s(k.sourceCol),
        targets: (k.targets || []).map(t => ({ field: s(t.field), col: s(t.col) })), need: k.need === 'any' ? 'any' : 'all', strict: !!k.strict }, tol);
      return Object.assign({ id: id(k.id), name: s(k.name), formula: s(k.formula), unit: s(k.unit), decimals: s(k.decimals), expected: s(k.expected) }, k.angle === 'rad' ? { angle: 'rad' } : {}, tol);
    };
    const general = o.general && Array.isArray(o.general.fields) && o.general.fields.length ? { general: { id: id(o.general.id), fields: o.general.fields.map(field) } } : {};
    return Object.assign({
      id: id(o.id), name: s(o.name, 'Checklist'), created: s(o.created), updated: s(o.updated),
      points: o.points.map(p => Object.assign({ id: id(p.id), title: s(p.title), done: !!p.done, fields: (p.fields || []).map(field) }, p.closed ? { closed: true } : {}, info(p.info))),
      calcs: o.calcs.map(calc)
    }, general);
  }

  const api = { uid, parseNum, dayFromISO, todayISO, weekOf, tidy, usesAngles, fmtNum, fmtVal, round, parse, run, check, index, refsOf, labelFor, toDisplay, fromDisplay, evaluate, holders, GENERAL, reid, normalize, keysOf, canMatch, FN, List, Day, FErr };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(this);
