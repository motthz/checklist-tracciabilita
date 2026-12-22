/* Checklist di esempio creata al primo avvio. Valori e soglie sono solo indicativi. */
(function (root) {
  const F = (id, name, type, value, unit) => ({ id, name, type, unit: unit || '', value: value || '', options: [] });
  root.exampleChecklist = () => ({
    id: 'esempio', name: 'Tracciabilità di un lotto (esempio)', created: '', updated: '',
    points: [
      { id: 'p1', title: 'Identificazione del lotto', done: true, fields: [F('ldoc', 'Lotto sul documento', 'text', 'L2451'), F('letic', 'Lotto in etichetta', 'text', 'L2451')] },
      { id: 'p2', title: 'Materia prima ricevuta', done: true, fields: [F('qric', 'Quantità ricevuta', 'number', '1000', 'kg'), F('temp', 'Temperatura', 'number', '3,5', '°C')] },
      { id: 'p3', title: 'Utilizzo del lotto', done: false, fields: [F('quti', 'Quantità utilizzata', 'number', '700', 'kg'), F('qgia', 'Giacenza', 'number', '240', 'kg'), F('qsca', 'Scarti', 'number', '15', 'kg')] },
      { id: 'p4', title: 'Prova di rintracciabilità', done: false, fields: [F('tini', 'Ora di inizio', 'time'), F('tfin', 'Ora di fine', 'time')] }
    ],
    calcs: [
      { id: 'k1', name: 'Bilancio di massa', formula: '{quti} + {qgia} + {qsca}', unit: 'kg', decimals: '', expected: '{qric}', tolMinus: '2', tolPlus: '2', tolUnit: '%' },
      { id: 'k2', name: 'Temperatura al ricevimento', formula: '{temp}', unit: '°C', decimals: '', expected: '2', tolMinus: '2', tolPlus: '2', tolUnit: 'abs' },
      { id: 'k3', name: 'Lotto corrispondente', formula: '{ldoc} = {letic}', unit: '', decimals: '', expected: '', tolMinus: '', tolPlus: '', tolUnit: 'abs' },
      { id: 'k4', name: 'Durata della prova', formula: '{tfin} - {tini}', unit: 'min', decimals: '', expected: '120', tolMinus: '120', tolPlus: '120', tolUnit: 'abs' }
    ]
  });
  const L = (id, name, cols, rows) => ({ id, name, type: 'list', unit: '', value: '', options: [], keyLabel: 'Lotto',
    columns: cols.map(([n, unit], i) => ({ id: id + 'c' + i, name: n, type: 'number', unit })), rows: rows.map(([key, ...vals], i) => ({ id: id + 'r' + i, key, vals })) });
  root.exampleLots = () => ({
    id: 'esempio2', name: 'Controllo lotti tra documenti (esempio)', created: '', updated: '',
    points: [
      { id: 'q1', title: 'Documento di trasporto', done: true, fields: [F('nddt', 'Numero DDT', 'text', '1287'), L('lddt', 'Lotti nel DDT', [['Quantità', 'kg']], [['L2451', '400'], ['L2452', '350'], ['L2453', '250']])] },
      { id: 'q2', title: 'Registro di carico', done: true, fields: [L('lcar', 'Lotti caricati', [['Quantità', 'kg']], [['L2451', '400'], ['L2452', '348'], ['L2453', '250']])] },
      { id: 'q3', title: 'Scheda di produzione', done: false, fields: [L('lpro', 'Lotti usati', [['Quantità usata', 'kg']], [['L2451', '380'], ['L2453', '240']])] }
    ],
    calcs: [
      { id: 'm1', kind: 'match', name: 'Lotti del DDT nel registro di carico', source: 'lddt', sourceCol: 'lddtc0', targets: [{ field: 'lcar', col: 'lcarc0' }], need: 'all', strict: true, tolMinus: '1', tolPlus: '1', tolUnit: '%' },
      { id: 'm2', kind: 'match', name: 'Lotti del DDT in produzione', source: 'lddt', sourceCol: '', targets: [{ field: 'lpro', col: '' }], need: 'all', strict: false, tolMinus: '', tolPlus: '', tolUnit: 'abs' },
      { id: 'm3', name: 'Totale caricato', formula: 'SOMMA({lcarc0})', unit: 'kg', decimals: '', expected: 'SOMMA({lddtc0})', tolMinus: '1', tolPlus: '1', tolUnit: '%' }
    ]
  });
  if (typeof module !== 'undefined') module.exports = root;
})(typeof window !== 'undefined' ? window : {});
