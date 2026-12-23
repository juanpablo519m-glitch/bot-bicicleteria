'use strict';
// ORDENAR STOCK NO CAMBIA NI UNA CELDA (23/12/2026). Antes se leia todo y se volvia a escribir "como si lo tipeara una persona" (USER_ENTERED): Google pasaba a fecha un
// "2026-04-03" escrito como texto (en la planilla de verdad ya habia tres filas con 46115 en vez de su fecha), la serie "1E5" quedaba 100000 y el apodo de una serie repetida
// (lib/serie-repetida.js, que mira la fecha de ingreso) cambiaba: sus botones y movimientos de antes contestaban "no la encuentro". Ahora Google MUEVE las filas enteras.
const { sim, assert, persona, bici, acc, como } = require('./ayudas');
const axios = require('axios');
const { cache, sortStock, refreshCache } = require('../lib/sheets');

const DIA = 86400000, serial = (a, m, d, h = 0, mi = 0, s = 0) => (Date.UTC(a, m - 1, d, h, mi, s) - Date.UTC(1899, 11, 30)) / DIA;
/** Lo que Google guarda de un texto escrito con USER_ENTERED en una planilla es_AR (lo que hace falta aca; con ' adelante queda como texto). */
function comoGoogle(v) {
  if (typeof v !== 'string') return v;
  const iso = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v), hora = /^(\d\d)-(\d\d)-(\d{4}) (\d\d):(\d\d):(\d\d)$/.exec(v);
  if (iso) return serial(...iso.slice(1).map(Number));
  if (hora) { const [d, m, a, h, mi, s] = hora.slice(1).map(Number); return serial(a, m, d, h, mi, s); }
  return /^\d+(?:E\d+)?$/i.test(v) ? Number(v) : v;
}
const put = axios.put;
axios.put = (url, body, o) => put(url, /USER_ENTERED/.test(url) ? { ...body, values: body.values.map(f => f.map(comoGoogle)) } : body, o);

const foto = () => sim.hojas.STOCK.slice(1).filter(f => f.some(v => v !== '' && v != null)).map(f => JSON.stringify(f)).sort();
/** Ordena y devuelve los movimientos de fila que se le pidieron a Google. */
const movidas = async () => {
  sim.llamadas.length = 0;
  await sortStock();
  await sim.esperarRed();
  return sim.llamadas.flatMap(l => (l.body && l.body.requests) || []).map(r => r.moveDimension).filter(Boolean);
};
const STOCK = () => [
  bici({ marca: 'Zeta', modelo: 'Uno', numero_serie: 'B01', fecha_ingreso: '2026-04-03', ultima_actualizacion: '05-04-2026 16:57:48' }),
  bici({ marca: 'Alfa', modelo: 'Dos', numero_serie: 'B01', fecha_ingreso: '2026-04-10', ultima_actualizacion: '2026-04-03' }),
  bici({ marca: 'Alfa', modelo: '4.5', numero_serie: '1E5', fecha_ingreso: '03-04-2026 10:20:30', rodado: '27.5', talle: '17' }),
  acc({ marca: 'Beta', modelo: 'Luz', numero_serie: '00123', stock_actual: 3, precio_max: 1234.5, codigo_proveedor: '6182', fecha_ingreso: 46115 }),
  acc({ marca: 'Beta', modelo: 'Timbre', numero_serie: 'A02', descripcion: '', ficha_tecnica: '=1+1', color: '+54 9 11 5555-0000', stock_actual: '2' }),
];
const armar = async () => {
  const ad = persona('administrador');
  await sim.planilla({ USUARIOS: [ad], STOCK: STOCK() });
  sim.hojas.STOCK[1][21] = 'nota suelta de la primera';   // (lo que se anota a la derecha de la ultima columna del bot)
  return ad;
};

sim.correr([
  ['ninguna celda cambia, ni de valor ni de tipo, y lo anotado a la derecha sigue al lado de su producto', async () => {
    await armar();
    const antes = foto();
    assert.ok((await movidas()).length);
    assert.deepStrictEqual(foto(), antes);
    assert.deepStrictEqual(sim.filas('STOCK').map(f => f.marca), ['Alfa', 'Alfa', 'Beta', 'Beta', 'Zeta']);
    assert.ok(!sim.llamadas.some(l => l.metodo === 'put' && /STOCK/.test(l.url) && !/VISTA/.test(l.url)), 'no reescribe valores');
  }],

  ['el apodo de una serie repetida es el mismo antes y despues, y sus botones de antes abren esa bici', async () => {
    const ad = await armar(), q = como(ad);
    const apodos = () => cache.stock.filter(p => p.serie_planilla).map(p => `${p.marca} ${p.numero_serie}`).sort();
    const antes = apodos();
    assert.strictEqual(antes.length, 2);
    await sortStock();
    await refreshCache();
    assert.deepStrictEqual(apodos(), antes);
    await q.toca(`prod_${antes[1].split(' ')[1]}`);
    assert.match(q.texto(), /Zeta/);
    assert.doesNotMatch(q.texto(), /No encuentro/);
  }],

  ['un producto nuevo al final es UN movimiento de fila; ya ordenado, no se le pide nada a Google', async () => {
    await armar();
    await sortStock();
    assert.deepStrictEqual(await movidas(), []);
    const nueva = sim.hojas.STOCK[1].slice();
    nueva[3] = 'B77'; nueva[21] = '';
    sim.hojas.STOCK.push(nueva);
    const [m, ...mas] = await movidas();
    assert.deepStrictEqual([mas, m.source.dimension, m.source.startIndex, m.source.endIndex, m.destinationIndex], [[], 'ROWS', 6, 7, 2]);
    assert.strictEqual(sim.hojas.STOCK[2][3], 'B77');
  }],

  ['las bandas de colores quedan en las filas de siempre, en el mismo pedido que mueve; las de otra hoja no se tocan', async () => {
    await armar();
    const banda = (bandedRangeId, startRowIndex, endRowIndex, hoja = 'STOCK') => ({ bandedRangeId, range: { sheetId: Object.keys(sim.hojas).indexOf(hoja), startRowIndex, endRowIndex, startColumnIndex: 0, endColumnIndex: 20 } });
    sim.bandas.STOCK = [banda(77, 1, 4), banda(78, 4, 500)];
    sim.bandas.USUARIOS = [banda(79, 1, 9, 'USUARIOS')];
    const antes = JSON.stringify(sim.bandas);
    assert.ok((await movidas()).length);
    const pedidos = sim.llamadas.filter(l => l.body && (l.body.requests || []).some(r => r.moveDimension || r.updateBanding));
    assert.strictEqual(JSON.stringify(sim.bandas), antes);
    assert.strictEqual(pedidos.length, 1, 'todo o nada: un solo pedido');
    assert.deepStrictEqual(pedidos[0].body.requests.filter(r => r.updateBanding).map(r => r.updateBanding.bandedRange.bandedRangeId), [77, 78]);
    assert.deepStrictEqual(await movidas(), []);
    assert.ok(!sim.llamadas.some(l => /bandedRanges/.test(l.url)), 'ya ordenado no pregunta por las bandas');
  }],

  ['dos bandas pegadas vuelven a su lugar aunque Google las diga en otro orden, o una arranque en la primera fila de la hoja (sin su numero)', async () => {
    const banda = (bandedRangeId, startRowIndex, endRowIndex, desdeCol = 0) => ({ bandedRangeId,
      range: { sheetId: Object.keys(sim.hojas).indexOf('STOCK'), ...(startRowIndex && { startRowIndex }), endRowIndex, startColumnIndex: desdeCol, endColumnIndex: desdeCol + 10 } });
    for (const primera of [1, 0]) {
      await armar();
      sim.bandas.STOCK = [banda(79, 5, 500), banda(78, 3, 5), banda(77, primera, 3), banda(76, 2, 9, 10)];
      const antes = JSON.stringify(sim.bandas), filas = foto();
      assert.ok((await movidas()).length);
      const pedido = sim.llamadas.find(l => l.body && l.body.requests).body.requests;
      assert.deepStrictEqual(pedido.filter(r => r.updateBanding).map(r => r.updateBanding.bandedRange.bandedRangeId), [77, 76, 78, 79]);
      assert.strictEqual(JSON.stringify(sim.bandas), antes);
      assert.deepStrictEqual(foto(), filas);
      assert.deepStrictEqual(sim.filas('STOCK').map(f => f.marca), ['Alfa', 'Alfa', 'Beta', 'Beta', 'Zeta']);
    }
  }],

  ['la fila de los titulos no se mueve nunca: un total escrito ahi, con la columna entera (F:F), queda igual', async () => {
    await armar();
    sim.hojas.STOCK[0][23] = '=SUM(F:F)';
    const titulos = JSON.stringify(sim.hojas.STOCK[0]), van = await movidas();
    assert.ok(van.length);
    for (const m of van) assert.ok(m.source.startIndex > m.destinationIndex && m.destinationIndex >= 1, JSON.stringify(m));
    assert.strictEqual(JSON.stringify(sim.hojas.STOCK[0]), titulos);
  }],

  ['una fila vacia del medio baja al final, sin llevarse ni pisar nada', async () => {
    await armar();
    sim.hojas.STOCK.splice(2, 0, []);
    const antes = foto();
    await sortStock();
    assert.deepStrictEqual(foto(), antes);
    assert.deepStrictEqual(sim.hojas.STOCK[6].filter(v => v !== ''), []);
  }],
]);
