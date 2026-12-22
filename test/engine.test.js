const test = require('node:test'), assert = require('node:assert');
const E = require('../web/engine.js'), { exampleChecklist } = require('./example.js');
const f = (s, vars, ref) => E.run(E.parse(s), { vars, ref });

test('numeri italiani', () => {
  assert.equal(E.parseNum('1.234,5'), 1234.5); assert.equal(E.parseNum('12,5'), 12.5); assert.equal(E.parseNum('12.5'), 12.5);
  assert.equal(E.parseNum('0.125'), 0.125); assert.equal(E.parseNum('1.234.567'), 1234567); assert.equal(E.parseNum('-3'), -3);
  assert.equal(E.parseNum(''), null); for (const x of ['1.500', 'abc', '1,2,3', '1e5']) assert.ok(Number.isNaN(E.parseNum(x)), x);
});
test('formule', () => {
  const ok = [['1+2*3', 7], ['(1+2)*3', 9], ['2^3^2', 64], ['-2^2', 4], ['10-2-3', 5], ['50%*10', 5], ['0,1+0,2=0,3', true], ['SOMMA(1;2;3)', 6], ['MEDIA(2;4)', 3],
    ['MIN(3;1;2)', 1], ['MAX(3;1;2)', 3], ['ARROTONDA(1,005;2)', 1.01], ['ARROTONDA(-2,5;0)', -3], ['ARROTONDA(2,4)', 2], ['SE(1>2;"a";"b")', 'b'], ['E(VERO;1<2)', true], ['O(FALSO;NO)', false],
    ['NON(VERO)', false], ['"ab"&1,5', 'ab1,5'], ['"Ok"="ok"', true], ['RESTO(7;3)', 1], ['SCARTO(95;100)', 5], ['CONTIENE("Lotto 12";"lotto")', true], ['=5≥5', true], ['RADQ(9)', 3], ['5<>4', true]];
  for (const [s, v] of ok) assert.deepEqual(f(s), v, s);
  for (const s of ['', '1+', '(1', 'PIPPO(1)', '1/0', 'SOMMA(1,2', 'X', '[manca]', 'SE(1)', '"a"*2', '1 2', 'RADQ(-1)', 'OGGI()=1', 'SI=1', '1.500*2', 'SOMMA(1;,)', '5!=120', '(-1)!', '2,5!', '171!', 'LN(0)', 'LOG(5;1)', 'TAN(90)', 'ASEN(2)', '2π', '√', 'DEVST(1)', 'RADICE(-4;2)']) assert.throws(() => f(s), E.FErr, s);
});
test('valori vuoti', () => {
  const nul = () => null;
  assert.equal(f('{a}+1', {}, nul), null); assert.equal(f('SOMMA({a};2)', {}, nul), 2); assert.equal(f('VUOTO({a})', {}, nul), true);
  assert.equal(f('E({a};FALSO)', {}, nul), false); assert.equal(f('E({a};VERO)', {}, nul), null); assert.equal(f('SE({a}>1;1;2)', {}, nul), null);
});
test('date', () => {
  const d = { a: E.dayFromISO('2026-03-30'), b: E.dayFromISO('2026-03-01') }, r = i => d[i];
  assert.equal(f('{a}-{b}', {}, r), 29); assert.equal(E.fmtVal(f('{b}+31', {}, r)), '01/04/2026'); assert.equal(f('{a}>{b}', {}, r), true);
  assert.equal(E.fmtVal(f('MAX({a};{b})', {}, r)), '30/03/2026'); assert.equal(E.dayFromISO('2026-02-31'), null);
});
const go = ch => { const c = exampleChecklist(); if (ch) ch(c, c.points.flatMap(p => p.fields).reduce((o, f) => (o[f.id] = f, o), {}), c.calcs); return E.evaluate(c); };
test('nomi: rinomina, omonimi, andata e ritorno', () => {
  const c = exampleChecklist(); let ix = E.index(c);
  assert.equal(E.toDisplay(c.calcs[0].formula, ix), '[Quantità utilizzata] + [Giacenza] + [Scarti]');
  c.points[1].fields[0].name = 'Peso'; c.points[2].fields[0].name = 'Peso'; ix = E.index(c);
  assert.equal(E.toDisplay('{qric}', ix), '[Materia prima ricevuta > Peso]');
  c.points[2].fields[1].name = 'peso'; ix = E.index(c); // omonimi nello stesso punto
  for (const id of ['qric', 'quti', 'qgia', 'temp', 'k1']) assert.equal(E.fromDisplay(E.toDisplay(`{${id}}+1`, ix), ix), `{${id}}+1`);
  assert.equal(E.fromDisplay('"[Scarti]"&[ scarti ]', ix), '"[Scarti]"&{qsca}');
  assert.match(E.check(E.fromDisplay('[Peso]', ix), ix), /ripetuto/);
  assert.ok(E.check('{zzz}', ix)); assert.ok(E.check('Pippo', ix)); assert.match(E.check('{k1}', ix, 'k1'), /sé stesso/); assert.equal(E.check('{k1}+1', ix, 'k2'), null);
});
test('esempio', () => {
  const r = go(); assert.equal(r.calcs.k1.value, 955); assert.equal(r.calcs.k1.s, 'neg'); assert.equal(r.calcs.k1.lo, 980); assert.equal(r.calcs.k1.hi, 1020); assert.equal(r.calcs.k1.diff, -45);
  assert.equal(r.calcs.k2.s, 'pos'); assert.equal(r.calcs.k3.s, 'pos'); assert.equal(r.calcs.k4.s, 'wait'); assert.equal(r.calcs.k4.why, 'Scrivi ancora: Ora di fine, Ora di inizio'); assert.equal(r.final, 'neg');
  assert.equal(go((c, f) => { f.qgia.value = '285'; f.tini.value = '09:00'; f.tfin.value = '10:30'; }).final, 'pos');
});
test('limiti di tolleranza', () => {
  const s = (v, x) => go((c, f, k) => { f.temp.value = v; Object.assign(k[1], x); }).calcs.k2.s;
  const t = { expected: '10', tolMinus: '0,1', tolPlus: '0,3', tolUnit: 'abs' };
  assert.equal(s('9,9', t), 'pos'); assert.equal(s('9,89', t), 'neg'); assert.equal(s('10,3', t), 'pos'); assert.equal(s('10,31', t), 'neg');
  assert.equal(s('10', { expected: '10', tolMinus: '', tolPlus: '' }), 'pos'); assert.equal(s('10,01', { expected: '10', tolMinus: '', tolPlus: '' }), 'neg');
  const p = { expected: '-200', tolMinus: '5', tolPlus: '5', tolUnit: '%' }; assert.equal(s('-190', p), 'pos'); assert.equal(s('-210', p), 'pos'); assert.equal(s('-211', p), 'neg');
  assert.equal(s('0,3', { formula: '0,1+0,2', expected: '0,3', tolMinus: '0', tolPlus: '0' }), 'pos');
  assert.equal(s('0', { expected: '0', tolMinus: '0', tolPlus: '0' }), 'pos');
});
test('errori non diventano mai un esito', () => {
  const s = ch => go(ch).calcs.k2;
  for (const ch of [(c, f) => { f.temp.value = 'boh'; }, (c, f) => { f.temp.value = '1.500'; }, (c, f, k) => { k[1].expected = ''; }, (c, f, k) => { k[1].tolPlus = 'x'; }, (c, f, k) => { k[1].tolMinus = '-1'; },
    (c, f, k) => { k[1].formula = '{temp}/0'; }, (c, f, k) => { k[1].formula = ''; }, (c, f, k) => { k[1].formula = '{k2}'; }, (c, f, k) => { k[1].formula = '{via}'; }, (c, f, k) => { k[1].expected = '"a"'; }, (c, f) => { f.temp.value = ''; }]) {
    const o = s(ch); assert.equal(o.s, 'wait', ch.toString()); assert.ok(o.why, ch.toString());
  }
});
test('calcoli su altri calcoli, date, arrotondamento, testo', () => {
  let r = go((c, f, k) => { k[1].formula = '{k1} / {qric} * 100'; k[1].expected = '100'; k[1].tolMinus = '5'; }); assert.equal(r.calcs.k2.value, 95.5); assert.equal(r.calcs.k2.s, 'pos');
  r = go((c, f, k) => { Object.assign(f.temp, { type: 'date', value: '2026-03-30' }); Object.assign(f.qric, { type: 'date', value: '2026-04-02' }); k[1].expected = '{qric}'; k[1].tolMinus = '3'; }); assert.equal(r.calcs.k2.s, 'pos'); assert.equal(E.fmtVal(r.calcs.k2.lo), '30/03/2026');
  r = go((c, f, k) => { f.temp.value = '3,996'; k[1].decimals = '2'; k[1].expected = '4'; k[1].tolMinus = '0'; }); assert.equal(r.calcs.k2.s, 'pos');
  assert.equal(go((c, f) => { f.letic.value = 'L2452'; }).calcs.k3.s, 'neg');
  assert.equal(go((c, f, k) => { k[2].formula = '{ldoc}'; k[2].expected = '"l2451"'; }).calcs.k3.s, 'pos');
});
test('copia e importazione', () => {
  const a = exampleChecklist(), b = E.reid(a); assert.notEqual(b.id, a.id); assert.ok(!JSON.stringify(b).includes('{qric}'));
  assert.equal(E.evaluate(b).final, 'neg'); assert.equal(Object.values(E.evaluate(b).calcs)[0].value, 955); assert.equal(b.name, a.name);
  assert.deepEqual(E.normalize(JSON.parse(JSON.stringify(a))), a); assert.throws(() => E.normalize({ a: 1 }), E.FErr); assert.throws(() => E.normalize(null), E.FErr);
});
const { exampleLots } = require('./example.js');
const lots = ch => { const c = exampleLots(), f = {}; c.points.forEach(p => p.fields.forEach(x => { f[x.id] = x; })); if (ch) ch(f, c.calcs, c); return E.evaluate(c).calcs; };
test('controllo lotti: presenza, valori, lotti in più', () => {
  let r = lots(); assert.equal(r.m1.s, 'pos'); assert.equal(r.m2.s, 'neg'); assert.equal(r.m2.good, 2); assert.deepEqual(r.m2.rows.map(x => x.ok), [true, false, true]); assert.equal(r.m3.value, 998); assert.equal(r.m3.s, 'pos');
  r = lots(f => { f.lcar.rows[1].vals[0] = '340'; }); assert.equal(r.m1.s, 'neg'); assert.equal(r.m1.rows[1].cells[0].found, true); assert.equal(r.m1.rows[1].cells[0].ok, false);
  r = lots(f => { f.lcar.rows[0].key = ' l2451 '; }); assert.equal(r.m1.s, 'pos');
  r = lots(f => { f.lcar.rows.push({ id: 'n', key: 'L9', vals: ['1'] }); }); assert.equal(r.m1.s, 'neg'); assert.equal(r.m1.extra[0].label, 'L9');
  r = lots((f, k) => { f.lcar.rows.push({ id: 'n', key: 'L9', vals: ['1'] }); k[0].strict = false; }); assert.equal(r.m1.s, 'pos');
  r = lots(f => { f.lcar.rows[0].vals[0] = '150'; f.lcar.rows.push({ id: 'n', key: 'L2451', vals: ['250'] }); }); assert.equal(r.m1.s, 'pos', 'stesso lotto su due righe');
  r = lots((f, k) => { k[1].targets.push({ field: 'lcar', col: '' }); k[1].need = 'any'; }); assert.equal(r.m2.s, 'pos');
  r = lots((f, k) => { k[1].targets.push({ field: 'lcar', col: '' }); }); assert.equal(r.m2.s, 'neg');
  r = lots((f, k) => { Object.assign(f.lpro, { type: 'text', value: 'L2451; L2452, L2453' }); }); assert.equal(r.m2.s, 'pos', 'casella di testo');
  r = lots((f, k) => { Object.assign(f.nddt, { value: 'L2452' }); k[1].source = 'nddt'; }); assert.equal(r.m2.s, 'neg', 'lotto singolo');
});
test('controllo lotti: dati incompleti o errati restano in attesa', () => {
  for (const ch of [f => { f.lpro.rows.forEach(r => { r.key = ''; r.vals = ['']; }); }, f => { f.lddt.rows = []; }, f => { f.lpro.rows[0].key = ''; }, (f, k) => { k[1].targets = []; }, (f, k) => { k[1].source = 'via'; }, (f, k) => { k[1].targets[0].field = 'via'; }]) {
    const o = lots(ch).m2; assert.equal(o.s, 'wait', ch.toString()); assert.ok(o.why);
  }
  for (const ch of [f => { f.lcar.rows[0].vals[0] = ''; }, f => { f.lcar.rows[0].vals[0] = 'x'; }, f => { f.lddt.rows[0].vals[0] = '1.500'; }, (f, k) => { k[0].tolPlus = 'x'; }, (f, k) => { k[0].sourceCol = 'via'; }]) { const o = lots(ch).m1; assert.equal(o.s, 'wait', ch.toString()); assert.ok(o.why); }
  assert.match(lots(f => { f.lcar.rows[0].vals[0] = ''; }).m3.why, /Manca "Quantità" per L2451/);
});
test('elenchi nelle formule, nomi, copia, importazione', () => {
  const c = exampleLots(), ix = E.index(c);
  assert.equal(E.toDisplay('{lcarc0}', ix), '[Lotti caricati > Quantità]'); assert.equal(E.fromDisplay('SOMMA([Registro di carico > Lotti caricati > Quantità])', ix), 'SOMMA({lcarc0})');
  c.points.forEach(p => { p.fields.forEach(f => { if (f.type === 'list') f.name = 'Lotti'; }); }); const i2 = E.index(c);
  for (const id of ['lddtc0', 'lcarc0', 'lproc0', 'lcar']) assert.equal(E.fromDisplay(E.toDisplay(`{${id}}`, i2), i2), `{${id}}`);
  const v = (s, x) => lots((f, k) => { k[2].formula = s; k[2].expected = x || '0'; }).m3;
  assert.equal(v('CONTA({lddt})').value, 3); assert.equal(v('VALORE({lcarc0}; "l2452")').value, 348); assert.equal(v('CONTIENE({lddt}; "L2453")').value, true); assert.equal(v('CONTIENE({lddt}; "L24")').value, false); assert.equal(v('MAX({lddtc0})').value, 400);
  for (const s of ['{lddtc0} + 1', '{lddt} = "a"', '{m1} + 1', 'VALORE({lddtc0}; "zz")', 'VALORE(1; 2)']) { const o = v(s); assert.equal(o.s, 'wait', s); assert.ok(o.err, s); }
  assert.match(E.check('{m1}', ix), /ricerca/);
  const a = exampleLots(), b = E.reid(a), r = Object.values(E.evaluate(b).calcs); assert.deepEqual(r.map(x => x.s), ['pos', 'neg', 'pos']); assert.ok(!JSON.stringify(b).includes('lddt"')); assert.deepEqual(E.normalize(JSON.parse(JSON.stringify(a))), a);
});
test('numero della settimana (ISO)', () => {
  const w = s => { const x = E.weekOf(E.dayFromISO(s)); return x.w + '/' + x.y; };
  for (const [d, x] of [['2026-12-22', '52/2026'], ['2027-01-01', '53/2026'], ['2027-01-03', '53/2026'], ['2027-01-04', '1/2027'], ['2024-12-30', '1/2025'], ['2023-01-01', '52/2022'], ['2026-01-01', '1/2026'], ['1969-12-29', '1/1970'], ['1965-06-15', '24/1965']]) assert.equal(w(d), x, d);
  const r = i => E.dayFromISO(i === 'a' ? '2026-12-21' : '2026-12-27'); assert.equal(f('SETTIMANA({a}) = SETTIMANA({b})', {}, r), true); assert.throws(() => f('SETTIMANA(5)'), E.FErr);
});

test('funzioni scientifiche', () => {
  const near = (s, v, env) => { const r = E.run(E.parse(s), env || {}); assert.ok(Math.abs(r - v) <= 1e-12 * Math.max(1, Math.abs(v)), s + ' = ' + r); };
  for (const [s, v] of [['√16', 4], ['√(9)+1', 4], ['3²+2³', 17], ['5!', 120], ['3!²', 36], ['2*π', 2 * Math.PI], ['1,5E-3', .0015], ['2e3', 2000], ['E', Math.E], ['LN(E^2)', 2], ['LOG(1000)', 3], ['LOG(8;2)', 3], ['LOG10(100)', 2], ['EXP(0)', 1], ['RADICE(27;3)', 3], ['RADICE(-8;3)', -2], ['POTENZA(2;10)', 1024],
    ['SEN(30)', .5], ['SEN(180)', 0], ['COS(60)', .5], ['COS(90)', 0], ['TAN(45)', 1], ['ASEN(0,5)', 30], ['ACOS(0)', 90], ['ATAN(1)', 45], ['SIN(390)', .5], ['GRADI(π)', 180], ['RADIANTI(180)', Math.PI], ['SENH(1)', Math.sinh(1)], ['COMBINAZIONI(49;6)', 13983816], ['PERMUTAZIONI(5;2)', 20], ['COMBINAZIONI(3;5)', 0], ['MCD(12;18;30)', 6], ['MCM(4;6;10)', 60],
    ['MEDIANA(5;1;3;2)', 2.5], ['DEVST(2;4;4;4;5;5;7;9)', Math.sqrt(32 / 7)], ['DEVSTP(2;4;4;4;5;5;7;9)', 2], ['VARP(1;3)', 1], ['PRODOTTO(2;3;4)', 24], ['TRONCA(-2,7)', -2], ['ARROTECC(2,001;2)', 2.01], ['ARROTDIF(2,999;2)', 2.99], ['ARROTECC(2,3;1)', 2.3], ['INVERSO(4)', .25], ['5−2·3', -1]]) near(s, v);
  near('SEN(π/2)', 1, { rad: true }); near('ASEN(1)', Math.PI / 2, { rad: true });
  assert.equal(E.run(E.parse('E(VERO; 5! = 120)'), {}), true); assert.equal(E.usesAngles('2*sen(3)'), true); assert.equal(E.usesAngles('"SEN(" & {senx}'), false);
  assert.equal(E.fmtNum(1.5e-9), '1,5 × 10^-9'); assert.equal(E.fmtNum(0.001), '0,001'); assert.equal(E.fmtNum(E.tidy(0.1 + 0.2)), '0,3');
  const r = go((c, x, k) => { x.temp.value = '90'; Object.assign(k[1], { formula: 'SEN({temp})', expected: '1', tolMinus: '0', tolPlus: '0' }); }); assert.equal(r.calcs.k2.s, 'pos');
  const q = go((c, x, k) => { x.temp.value = '90'; Object.assign(k[1], { formula: 'SEN({temp})', expected: '1', tolMinus: '0', tolPlus: '0', angle: 'rad' }); }); assert.equal(q.calcs.k2.s, 'neg');
  const small = go((c, x, k) => { Object.assign(k[1], { formula: '2E-8', expected: '1E-8', tolMinus: '0', tolPlus: '0' }); }); assert.equal(small.calcs.k2.s, 'neg');
});

test('dati generali: calcoli, nomi, copia e importazione', () => {
  const F = (id, name, type, value) => ({ id, name, type, unit: '', value, options: [] });
  const c = { id: 'c', name: 'x', points: [{ id: 'p', title: 'Pesatura', done: false, fields: [F('a', 'Peso', 'number', '10'), F('d', 'Data', 'date', '2026-12-22')] }],
    general: { id: 'g', fields: [F('b', 'Peso', 'number', '4'), F('e', 'Scadenza', 'date', '2026-12-31')] },
    calcs: [{ id: 'k', name: 'k', formula: '{a} + {b}', expected: '14', tolMinus: '', tolPlus: '', tolUnit: 'abs' }, { id: 'j', name: 'j', formula: '{e} - {d}', expected: '9', tolMinus: '', tolPlus: '', tolUnit: 'abs' }] };
  const r = E.evaluate(c); assert.equal(r.calcs.k.s, 'pos'); assert.equal(r.calcs.j.s, 'pos');
  assert.equal(E.toDisplay('{b}', E.index(c)), '[Dati generali > Peso]'); assert.equal(E.fromDisplay('[Dati generali > Peso]', E.index(c)), '{b}');
  const n = E.normalize(E.reid(E.normalize(c))); assert.equal(E.evaluate(n).final, 'pos'); assert.notEqual(n.general.fields[0].id, 'b');
  assert.ok(!('general' in E.normalize({ points: [], calcs: [], general: { id: 'g', fields: [] } })));
  c.general.fields[0].value = 'abc'; const w = E.evaluate(c); assert.ok(w.fields.b); assert.equal(w.calcs.k.s, 'wait');
});

test('date con anno incompleto e nomi fatti di soli spazi', () => {
  assert.equal(E.dayFromISO('0026-12-22'), null); assert.ok(E.dayFromISO('2026-12-22'));
  assert.equal(E.holders({ points: [{ id: 'p', title: '  ', fields: [] }] })[0].title, 'Punto 1');
});
