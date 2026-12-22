'use strict';
// lib/sheets.js y MOVIMIENTOS_PENDIENTES COMO ES LA PLANILLA REAL (leida por el director el 24/11/2026, solo lectura): A..Q como siempre, R y S REPITEN
// motivo_rechazo y notas_aprobador (la fila 3 tiene un motivo escrito en R), T libre. Ronda 3 del stock (con la revision r3):
//  - las escrituras normales siguen A..S; stock_antes va APARTE en T (escribirAparte) y se LEE SIEMPRE por su posicion, con cualquier titulo en T1;
//  - una pestana sin columna T: escribirAparte dice 'sin-columna' y nada mas se rompe;
//  - con un titulo REPETIDO el bot escribe SOLO la primera columna (P, Q) y lee la primera; la repetida (R, S) se lee de respaldo solo si la primera esta vacia.
// Planilla de mentira armada con los encabezados de la real; todo inventado. Correr desde bot-node:  node tests/correr.js sheets-columna-nueva
const { sim, assert, axios, cache, persona, acc, mov, como, conAxios, conConsola } = require('./ayudas');
const S = require('../lib/sheets');

// Los 19 titulos de la planilla real (A..S) y como queda una fila (un arreglo: la columna exacta)
const REALES = ['id_movimiento', 'tipo', 'estado', 'id_producto', 'numero_serie', 'cantidad', 'descripcion_movimiento', 'referencia_doc', 'hash_duplicado', 'telegram_id_operador', 'nombre_operador',
  'telegram_id_aprobador', 'nombre_aprobador', 'fecha_creacion', 'fecha_aprobacion', 'motivo_rechazo', 'notas_aprobador', 'motivo_rechazo', 'notas_aprobador'];
const col = l => l.charCodeAt(0) - 65;
const fila = (cambios) => { const r = Array(20).fill(''); for (const [l, v] of Object.entries(cambios)) r[col(l)] = v; return r; };
const real = async (filas, extra = {}) => { await sim.planilla({ MOVIMIENTOS_PENDIENTES: filas, ...extra }); };
const celda = (n, l) => sim.hojas.MOVIMIENTOS_PENDIENTES[n - 1][col(l)];
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });

sim.correr([
  ['el contrato: los titulos del bot son los 19 de la planilla real (R y S repetidas); stock_antes va por su posicion, en T', () => {
    assert.deepStrictEqual(S.HEADERS.MOVIMIENTOS_PENDIENTES, REALES);
    assert.deepStrictEqual(S.POR_POSICION, { MOVIMIENTOS_PENDIENTES: { stock_antes: col('T') } });
    assert.ok(S.faltaLaColumna({ response: { status: 400, data: { error: { message: "Range ('MOVIMIENTOS_PENDIENTES'!T2) exceeds grid limits. Max rows: 1000, max columns: 19" } } } }));
    for (const e of [rechazo(), { response: { status: 400, data: {} } }, { response: { status: 500, data: { error: { message: 'Internal' } } } }, null, undefined]) assert.strictEqual(S.faltaLaColumna(e), false);
  }],

  ['leer con titulos REPETIDOS: manda P/Q; si estan vacias, lo de R/S (no se pierde "Mal cargado error mio"); stock_antes SIEMPRE de T, diga lo que diga T1', async () => {
    await real([
      fila({ A: 'M1', C: 'rechazado', P: 'falta factura', Q: 'nota P', R: 'otra cosa en R', S: 'nota S' }),
      fila({ A: 'M2', C: 'rechazado', R: 'Mal cargado error mio', S: 'nota solo en S' }),
      fila({ A: 'M3', C: 'aprobando', T: 5 })]);
    const [m1, m2, m3] = await S.loadSheet('MOVIMIENTOS_PENDIENTES');
    assert.deepStrictEqual([m1.motivo_rechazo, m1.notas_aprobador, m1.stock_antes], ['falta factura', 'nota P', '']);
    assert.deepStrictEqual([m2.motivo_rechazo, m2.notas_aprobador], ['Mal cargado error mio', 'nota solo en S']);
    assert.deepStrictEqual([m3.motivo_rechazo, m3.stock_antes, m3.estado], ['', '5', 'aprobando']);
    assert.deepStrictEqual(Object.keys(m1), ['_rowNum', ...new Set(REALES), 'stock_antes'], 'una sola propiedad por titulo');
    assert.strictEqual(cache.movimientos[1].motivo_rechazo, 'Mal cargado error mio', 'el cache igual');
    for (const titulo of ['stock_antes', 'otra_cosa', '']) {
      sim.hojas.MOVIMIENTOS_PENDIENTES[0][col('T')] = titulo;
      assert.strictEqual((await S.loadSheet('MOVIMIENTOS_PENDIENTES'))[2].stock_antes, '5', `con "${titulo}" en T1`);
    }
  }],

  ['escribir: las normales A..S (un rechazo escribe el motivo SOLO en P; R queda como estaba); stock_antes APARTE en T; un alta no toca R ni S', async () => {
    const a = persona('administrador'), A = como(a);
    await real([fila({ A: 'M1', B: 'salida', C: 'pendiente', D: 'A01', E: 'A01', F: 2, R: 'Mal cargado error mio' }), fila({ A: 'M2', B: 'entrada', C: 'pendiente', D: 'A01', E: 'A01', F: 2 })],
      { USUARIOS: [a], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [] });
    await A.toca('rej_M1'); await A.dice('no corresponde'); await A.toca('rejok');
    assert.match(A.texto(), /Movimiento <b>M1<\/b> rechazado\./);
    assert.deepStrictEqual([celda(2, 'C'), celda(2, 'P'), celda(2, 'R')], ['rechazado', 'no corresponde', 'Mal cargado error mio']);
    assert.strictEqual(sim.filas('HISTORIAL')[0].motivo_rechazo, 'no corresponde');
    sim.llamadas.length = 0;
    await A.toca('apr_M2');
    assert.match(A.texto(), /aprobado\.\nStock actualizado\./);
    assert.deepStrictEqual([celda(3, 'C'), String(celda(3, 'T')), celda(3, 'P'), celda(3, 'Q'), celda(3, 'R'), celda(3, 'S')], ['aprobado', '5', '', '', '', '']);
    const rangos = sim.llamadas.filter(l => l.metodo === 'put' && /MOVIMIENTOS_PENDIENTES/.test(decodeURIComponent(l.url))).map(l => decodeURIComponent(l.url).split('/values/')[1].split('?')[0]);
    assert.deepStrictEqual(rangos, ['MOVIMIENTOS_PENDIENTES!T3', 'MOVIMIENTOS_PENDIENTES!A3:S3', 'MOVIMIENTOS_PENDIENTES!A3:S3'], 'T aparte; "aprobando" y "aprobado" A..S');
    // un alta de movimiento: A..S, sin tocar R ni S (null: Google no las toca)
    sim.llamadas.length = 0;
    await S.appendRow('MOVIMIENTOS_PENDIENTES', mov({ id_movimiento: 'M9', motivo_rechazo: '', notas_aprobador: '' }), { esperar: true });
    const escritas = sim.llamadas.filter(l => l.metodo === 'put' && /MOVIMIENTOS_PENDIENTES/.test(decodeURIComponent(l.url))).map(l => l.body.values[0]);
    assert.deepStrictEqual(escritas.map(v => [v.length, v[col('P')], v[col('R')], v[col('S')]]), [[19, '', null, null]]);
    assert.strictEqual(sim.filas('MOVIMIENTOS_PENDIENTES')[2].id_movimiento, 'M9');
  }],

  ['escribirAparte: sale (y queda en el cache); la pestana sin columna T -> "sin-columna" (lo demas sigue: un alta y un rechazo andan); la fila que ya no esta, o Google caido -> "no"', async () => {
    const a = persona('administrador'), A = como(a);
    await real([fila({ A: 'M1', C: 'pendiente', E: 'A01' })], { USUARIOS: [a], STOCK: [acc({ numero_serie: 'A01' })], HISTORIAL: [] });
    assert.strictEqual(await S.escribirAparte('MOVIMIENTOS_PENDIENTES', 'id_movimiento', 'M1', 'stock_antes', '7'), 'ok');
    assert.deepStrictEqual([celda(2, 'T'), cache.movimientos[0].stock_antes], ['7', '7']);
    cache.movimientos.length = 0;   // no esta en el cache: se busca en la planilla
    assert.strictEqual(await S.escribirAparte('MOVIMIENTOS_PENDIENTES', 'id_movimiento', 'M1', 'stock_antes', '8'), 'ok');
    assert.strictEqual(celda(2, 'T'), '8');
    await conConsola(async () => { assert.strictEqual(await S.escribirAparte('MOVIMIENTOS_PENDIENTES', 'id_movimiento', 'NO-ESTA', 'stock_antes', '1'), 'no'); });
    await conConsola(() => conAxios({ put: () => Promise.reject(rechazo()) }, async () => { assert.strictEqual(await S.escribirAparte('MOVIMIENTOS_PENDIENTES', 'id_movimiento', 'M1', 'stock_antes', '1'), 'no'); }));
    await real([fila({ A: 'M1', B: 'salida', C: 'pendiente', D: 'A01', E: 'A01', F: 1 })], { USUARIOS: [a], STOCK: [acc({ numero_serie: 'A01' })], HISTORIAL: [] });
    sim.columnasMax.MOVIMIENTOS_PENDIENTES = 19;
    await conConsola(async () => { assert.strictEqual(await S.escribirAparte('MOVIMIENTOS_PENDIENTES', 'id_movimiento', 'M1', 'stock_antes', '1'), 'sin-columna'); });
    await conConsola(() => A.toca('apr_M1'));
    assert.match(A.texto(), /Falta la columna T en MOVIMIENTOS_PENDIENTES/);
    assert.strictEqual(celda(2, 'C'), 'pendiente');
    assert.strictEqual(await S.appendRow('MOVIMIENTOS_PENDIENTES', mov({ id_movimiento: 'M2' }), { esperar: true }), true, 'el alta (A..S) anda');
    await A.toca('rej_M1'); await A.dice('no va'); await A.toca('rejok');
    assert.deepStrictEqual([celda(2, 'C'), celda(2, 'P')], ['rechazado', 'no va'], 'el rechazo anda');
  }],

  ['appendRow esperando que NO sale: el cache no se queda con una fila que la planilla no tiene (sin esperar, como siempre)', async () => {
    await real([fila({ A: 'M1', C: 'pendiente' })]);
    await conConsola(() => conAxios({ put: () => Promise.reject(rechazo()) }, async () => {
      assert.strictEqual(await S.appendRow('MOVIMIENTOS_PENDIENTES', mov({ id_movimiento: 'M2' }), { esperar: true }), false);
      assert.deepStrictEqual(cache.movimientos.map(m => m.id_movimiento), ['M1']);
      await S.appendRow('HISTORIAL', { id_movimiento: 'H' }, { esperar: true });   // (una hoja sin cache)
      await S.appendRow('MOVIMIENTOS_PENDIENTES', mov({ id_movimiento: 'M3' }));
      await sim.esperarRed();
    }));
    assert.deepStrictEqual(cache.movimientos.map(m => m.id_movimiento), ['M1', 'M3']);
  }],

  ['las otras hojas: se leen por sus titulos, como siempre (POR_POSICION es solo de MOVIMIENTOS_PENDIENTES)', async () => {
    await sim.planilla({ STOCK: [] });
    sim.hojas.STOCK = [['marca'], ['Giant', 'X'], ['Bell', 'Y']];
    assert.deepStrictEqual((await S.loadSheet('STOCK')).map(f => Object.keys(f).sort()), [['_rowNum', 'marca'], ['_rowNum', 'marca']]);
  }],
]);
