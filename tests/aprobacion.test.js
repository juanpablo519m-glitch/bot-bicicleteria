'use strict';
// lib/aprobacion.js pieza por pieza (ronda 3 de la auditoria del stock, 24/11/2026: NADA SE ANUNCIA HASTA QUE GOOGLE CONFIRMO, Y LA PLANILLA ES LA MEMORIA).
// La aprobacion en DOS FASES guardadas en la planilla ("aprobando" con el stock de antes -> STOCK -> "aprobado" + HISTORIAL), LA REGLA de un "aprobando"
// (stock == antes + lo que mueve: completa; == antes: aplica; otra cosa: no toca) y el rechazo que espera sus escrituras. Cada camino de lo que devuelve.
// Planilla de mentira (tests/simulador.js); todo inventado, ninguna clave. Correr desde bot-node:  node tests/correr.js aprobacion
const { sim, assert, axios, cache, bici, acc, mov, persona, porSerie, stockDe, conAxios, conConsola } = require('./ayudas');
const A = require('../lib/aprobacion');

const QUIEN = { id: '9', nombre: 'Admin Nueve' };
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const historial = () => sim.filas('HISTORIAL');
const m1 = () => cache.movimientos.find(m => m.id_movimiento === 'M1');
/** La planilla con un accesorio A01 (stock 5, o el que se pida) y el movimiento M1 (entrada de 2, o lo que se pida). */
const base = (movimiento = {}, stock = 5, extra = {}) => sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: stock })],
  MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1', numero_serie: 'A01', id_producto: 'A01', cantidad: 2, ...movimiento })], HISTORIAL: [], ...extra });
const aprobar = () => A.aprobarMovimiento(m1(), QUIEN);
const rechazar = (motivo = 'no va') => A.rechazarMovimiento(m1(), QUIEN, motivo);
/** Cambia una celda de la fila de M1 en la planilla de mentira (lo que alguien hizo a mano, u otro admin). */
const enLaPlanilla = (campo, valor) => { const h = sim.hojas.MOVIMIENTOS_PENDIENTES; h[1][h[0].indexOf(campo)] = valor; };
/** Un PUT que falla si `cuando(url, body)` dice que si (y, si se pide, deja la proxima lectura de esa hoja caida). */
const fallaPut = (cuando, { caeLectura } = {}) => { const original = axios.put; return { put: (u, b, o) => { if (!cuando(u, b)) return original(u, b, o); if (caeLectura) sim.fallarLectura.add(caeLectura); return Promise.reject(rechazo()); } }; };
const esMarca = estado => (u, b) => enHoja(u, 'MOVIMIENTOS_PENDIENTES') && JSON.stringify(b).includes(`"${estado}"`);
const deHoja = hoja => u => enHoja(u, hoja);
const contarPuts = (hoja) => { const original = axios.put; const c = { n: 0, put: (u, b, o) => { if (enHoja(u, hoja)) c.n++; return original(u, b, o); } }; return c; };

sim.correr([
  ['las piezas puras: queHacer (LA REGLA), stockAnotado, deltaDe, tipoDe, estadoDe, claveDelMovimiento', () => {
    assert.strictEqual(A.queHacer(5, 2, 7), 'completar');
    assert.strictEqual(A.queHacer(5, 2, 5), 'aplicar');
    assert.strictEqual(A.queHacer(5, 2, 4), 'no-toco');
    assert.strictEqual(A.queHacer(5, -2, 3), 'completar');
    assert.strictEqual(A.queHacer(5, 0, 5), 'completar', 'lo que no mueve el stock ya "quedo"');
    assert.strictEqual(A.queHacer(null, 2, 7), 'no-toco', 'sin el stock de antes no se decide');
    assert.strictEqual(A.queHacer(0, 2, 0), 'aplicar');
    for (const [v, n] of [['5', 5], [' 0 ', 0], [7, 7], ['', null], [undefined, null], [null, null], ['-1', null], ['2.5', null], ['cinco', null]]) assert.strictEqual(A.stockAnotado(v), n, String(v));
    assert.deepStrictEqual([A.deltaDe('entrada', 3), A.deltaDe('salida', 3)], [3, -3]);
    assert.deepStrictEqual([A.tipoDe({ tipo: ' Entrada ' }), A.tipoDe({ tipo: 'SALIDA' }), A.tipoDe({ tipo: 'transferencia' }), A.tipoDe({})], ['entrada', 'salida', 'transferencia', '']);
    assert.deepStrictEqual([A.estadoDe({ estado: ' Pendiente ' }), A.estadoDe({})], ['pendiente', '']);
    assert.deepStrictEqual([A.claveDelMovimiento({ numero_serie: 'A01', id_producto: 'X', id_movimiento: 'M' }), A.claveDelMovimiento({ id_producto: 'X', id_movimiento: 'M' }), A.claveDelMovimiento({ id_movimiento: 'M' })], ['A01', 'X', 'M']);
  }],

  ['aprobar en DOS FASES: "aprobando" con el stock de antes, el STOCK, "aprobado" + HISTORIAL; una salida resta; el tipo escrito a mano se normaliza (Y4)', async () => {
    await base();
    const r = await aprobar();
    assert.deepStrictEqual([r.r, r.serie, r.final, r.historial], ['aprobado', 'A01', 7, true]);
    const f = movs()[0];
    assert.deepStrictEqual([f.estado, String(f.stock_antes), String(f.telegram_id_aprobador), f.nombre_aprobador, f.motivo_rechazo, f.notas_aprobador], ['aprobado', '5', '9', 'Admin Nueve', '', '']);
    assert.ok(f.fecha_aprobacion);
    assert.strictEqual(stockDe('A01'), 7);
    const h = historial();
    assert.deepStrictEqual(h.map(x => [x.id_movimiento, x.tipo, x.estado, x.id_producto, String(x.cantidad), x.referencia_doc, String(x.telegram_id_operador), x.nombre_operador, String(x.telegram_id_aprobador), x.nombre_aprobador, x.fecha_creacion, x.motivo_rechazo]),
      [['M1', 'entrada', 'aprobado', 'A01', '2', 'Factura 1', '3', 'Operador', '9', 'Admin Nueve', '01-10-2026 10:00:00', '']]);
    assert.strictEqual(h[0].fecha_aprobacion, f.fecha_aprobacion);
    await base({ tipo: 'salida', id_producto: '' });
    assert.deepStrictEqual([(await aprobar()).final, stockDe('A01'), historial()[0].id_producto], [3, 3, 'A01'], 'sin id_producto, el HISTORIAL lleva la serie');
    await base({ tipo: ' Entrada ' });   // (Y4, ronda 4: escrito a mano; antes se aprobaba con "Stock actualizado" sin sumar)
    assert.deepStrictEqual([(await aprobar()).final, stockDe('A01'), movs()[0].estado], [7, 7, 'aprobado']);
    await base({ tipo: 'salida', cantidad: 5 });
    assert.strictEqual((await aprobar()).final, 0);
    assert.strictEqual(porSerie().A01.estado_unidad, 'vendido');
  }],

  ['aprobar lee la PLANILLA antes de decidir: un estado cambiado a mano manda; lo que no se puede leer o ya no esta, no toca nada', async () => {
    await base();
    enLaPlanilla('estado', 'rechazado');
    const r = await aprobar();
    assert.deepStrictEqual([r.r, r.mov.estado, m1().estado], ['ya-procesado', 'rechazado', 'rechazado'], 'el cache queda como la planilla');
    assert.strictEqual(stockDe('A01'), 5);
    await base();
    sim.fallarLectura.add('MOVIMIENTOS_PENDIENTES');
    let x; await conConsola(async () => { x = await aprobar(); });
    assert.deepStrictEqual([x.r, x.movId], ['sin-leer', 'M1']);
    await base();
    sim.hojas.MOVIMIENTOS_PENDIENTES.splice(1, 1);
    assert.deepStrictEqual(await aprobar(), { r: 'no-encontrado', movId: 'M1' });
    assert.deepStrictEqual(await A.aprobarMovimiento({ id_movimiento: 'NO-ESTA', numero_serie: 'A01' }, QUIEN), { r: 'no-encontrado', movId: 'NO-ESTA' });
    // el stock: se lee de la planilla (el cache decia otra cosa)
    await base();
    cache.stock[0].stock_actual = '99';
    assert.strictEqual((await aprobar()).final, 7);
    await base();
    sim.fallarLectura.add('STOCK');
    await conConsola(async () => { x = await aprobar(); });
    assert.deepStrictEqual([x.r, stockDe('A01'), movs()[0].estado], ['sin-leer', 5, 'pendiente']);
  }],

  ['aprobar lo que no se puede: sin producto (en el cache o en la planilla), sin serie, cantidad que no es entero, salida de mas, sumarle a una bici; no toca nada', async () => {
    await base({ numero_serie: 'X9', id_producto: 'X9' });
    let r = await aprobar();
    assert.deepStrictEqual([r.r, r.serie, r.estado], ['sin-producto', 'X9', 'pendiente']);
    await base({ numero_serie: '', id_producto: '' });
    r = await aprobar();
    assert.deepStrictEqual([r.r, r.serie], ['sin-producto', '']);
    await base();
    sim.hojas.STOCK.splice(1, 1);   // esta en el cache pero ya no en la planilla
    r = await aprobar();
    assert.deepStrictEqual([r.r, r.serie], ['sin-producto', 'A01']);
    await base({ cantidad: 'tres' });
    assert.strictEqual((await aprobar()).r, 'cantidad-mala');
    await base({ tipo: 'salida', cantidad: 9 });
    r = await aprobar();
    assert.deepStrictEqual([r.r, r.cant, r.antes], ['salida-de-mas', 9, 5]);
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1', cantidad: 1 })], HISTORIAL: [] });
    r = await aprobar();
    assert.deepStrictEqual([r.r, r.serie, r.nuevo], ['unidad-unica', 'B01', 2]);
    assert.deepStrictEqual([movs()[0].estado, historial().length], ['pendiente', 0], 'ni la fase 1');
    // Y4 (ronda 4): un tipo que no es entrada ni salida no se aprueba ni toca nada (antes: "aprobado" con el stock quieto)
    for (const tipo of ['Entradas', 'transferencia', '']) {
      await base({ tipo });
      r = await aprobar();
      assert.deepStrictEqual([r.r, r.tipo, r.estado, stockDe('A01'), movs()[0].estado, historial().length], ['tipo-malo', tipo, 'pendiente', 5, 'pendiente', 0], tipo);
    }
    // el producto esta en la planilla pero el cache todavia no lo tiene (lo agregaron a mano): manda la planilla
    await base();
    cache.stock.length = 0;
    assert.deepStrictEqual([(await aprobar()).r, stockDe('A01'), cache.stock.length], ['aprobado', 7, 1]);
  }],

  ['FASE 1 que falla: el stock de antes (T) no sale, o la pestana no tiene columna T, o "aprobando" no sale (sigue pendiente, el cache vuelve), o ni se puede comprobar (dudoso: el stock NO se toco); llego aunque se perdio la respuesta (sigue)', async () => {
    await base();
    let r; await conConsola(() => conAxios(fallaPut(deHoja('MOVIMIENTOS_PENDIENTES')), async () => { r = await aprobar(); }));
    assert.deepStrictEqual([r.r, r.antes, stockDe('A01'), movs()[0].estado, m1().estado, m1().stock_antes], ['no-empezo', 5, 5, 'pendiente', 'pendiente', ''], 'ni T salio');
    await base();
    sim.columnasMax.MOVIMIENTOS_PENDIENTES = 19;   // la pestana real llega hasta S: sin columna T
    await conConsola(async () => { r = await aprobar(); });
    assert.deepStrictEqual([r.r, r.serie, stockDe('A01'), movs()[0].estado], ['sin-columna-t', 'A01', 5, 'pendiente']);
    await base();
    await conConsola(() => conAxios(fallaPut(esMarca('aprobando')), async () => { r = await aprobar(); }));
    assert.deepStrictEqual([r.r, stockDe('A01'), movs()[0].estado, String(movs()[0].stock_antes), m1().estado], ['no-empezo', 5, 'pendiente', '5', 'pendiente'], 'T quedo anotada, pero sin "aprobando" no cuenta');
    await base();
    await conConsola(() => conAxios(fallaPut(esMarca('aprobando'), { caeLectura: 'MOVIMIENTOS_PENDIENTES' }), async () => { r = await aprobar(); }));
    assert.deepStrictEqual([r.r, r.antes, stockDe('A01')], ['dudoso-marca', 5, 5]);
    await base();
    const original = axios.put;   // la fase 1 llega pero la respuesta se pierde
    await conConsola(() => conAxios({ put: async (u, b, o) => { const x = await original(u, b, o); if (esMarca('aprobando')(u, b)) throw rechazo(); return x; } }, async () => { r = await aprobar(); }));
    assert.deepStrictEqual([r.r, stockDe('A01'), movs()[0].estado], ['aprobado', 7, 'aprobado']);
  }],

  ['FASE 2 que falla: no salio -> QUEDA "aprobando" con su stock de antes (POSIBLE 6, ronda 4: si Google lo aplica tarde, Revisar ve que ya esta y no suma dos veces); ni se puede comprobar -> dudoso', async () => {
    await base();
    let r; await conConsola(() => conAxios(fallaPut(deHoja('STOCK')), async () => { r = await aprobar(); }));
    assert.deepStrictEqual([r.r, r.antes, stockDe('A01'), movs()[0].estado, String(movs()[0].stock_antes), String(movs()[0].telegram_id_aprobador)], ['stock-no', 5, 5, 'aprobando', '5', '9']);
    assert.deepStrictEqual([m1().estado, cache.stock[0].stock_actual], ['aprobando', '5']);
    sim.hojas.STOCK[1][sim.hojas.STOCK[0].indexOf('stock_actual')] = 7;   // Google aplico TARDE la escritura que "fallo"
    r = await aprobar();
    assert.deepStrictEqual([r.r, r.final, stockDe('A01'), movs()[0].estado, historial().length], ['aprobado', 7, 7, 'aprobado', 1], 'decide con T contra el STOCK real: no suma de nuevo');
    await base();
    await conConsola(() => conAxios(fallaPut(deHoja('STOCK')), async () => { r = await aprobar(); }));
    r = await aprobar();   // no llego nunca: Revisar lo aplica
    assert.deepStrictEqual([r.r, stockDe('A01')], ['aprobado', 7]);
    await base();
    await conConsola(() => conAxios(fallaPut(deHoja('STOCK'), { caeLectura: 'STOCK' }), async () => { r = await aprobar(); }));
    assert.deepStrictEqual([r.r, r.antes, r.nuevo, movs()[0].estado], ['dudoso', 5, 7, 'aprobando']);
  }],

  ['FASE 3 que falla: el stock quedo pero no la marca -> "sin-cerrar" y SIN renglon de HISTORIAL (lo escribe quien lo cierre); el HISTORIAL que falla se dice', async () => {
    await base();
    let r; await conConsola(() => conAxios(fallaPut(esMarca('aprobado')), async () => { r = await aprobar(); }));
    assert.deepStrictEqual([r.r, r.final, stockDe('A01'), movs()[0].estado, historial().length, m1().estado], ['sin-cerrar', 7, 7, 'aprobando', 0, 'aprobando']);
    await base();
    await conConsola(() => conAxios(fallaPut(deHoja('HISTORIAL')), async () => { r = await aprobar(); }));
    assert.deepStrictEqual([r.r, r.historial, movs()[0].estado, historial().length], ['aprobado', false, 'aprobado', 0]);
  }],

  ['LA REGLA sobre un "aprobando" (otro admin, o despues de un reinicio): ya quedo -> solo cierra; sigue como antes -> aplica; otra cosa, o sin el stock de antes -> no toca', async () => {
    await base({ estado: 'aprobando', stock_antes: 5 }, 7);
    let c = contarPuts('STOCK'), r;
    await conAxios(c, async () => { r = await aprobar(); });
    assert.deepStrictEqual([r.r, r.final, stockDe('A01'), c.n, movs()[0].estado, historial().length], ['aprobado', 7, 7, 0, 'aprobado', 1], 'no escribe el STOCK de nuevo');
    assert.strictEqual(String(movs()[0].telegram_id_aprobador), '9', 'lo cierra quien lo reviso');
    await base({ estado: 'aprobando', stock_antes: 5 }, 5);
    c = contarPuts('STOCK');
    await conAxios(c, async () => { r = await aprobar(); });
    assert.deepStrictEqual([r.r, r.final, stockDe('A01'), c.n, movs()[0].estado], ['aprobado', 7, 7, 1, 'aprobado']);
    await base({ estado: 'aprobando', stock_antes: 5 }, 4);
    r = await aprobar();
    assert.deepStrictEqual([r.r, r.antes, r.nuevo, r.actual, stockDe('A01'), movs()[0].estado], ['no-toco', 5, 7, 4, 4, 'aprobando']);
    await base({ estado: 'aprobando', stock_antes: '' }, 7);
    r = await aprobar();
    assert.deepStrictEqual([r.r, r.antes, r.nuevo, r.actual], ['no-toco', null, null, 7]);
    // aplica pero la salida ya no alcanza (la cantidad se corrigio a mano): no se aprueba
    await base({ estado: 'aprobando', stock_antes: 1, tipo: 'salida', cantidad: 3 }, 1);
    assert.strictEqual((await aprobar()).r, 'salida-de-mas');
    // el titulo de la columna (T) todavia no esta en la planilla de verdad: igual se lee por su posicion y la regla anda
    await base({ estado: 'aprobando', stock_antes: 5 }, 7);
    sim.hojas.MOVIMIENTOS_PENDIENTES[0].length = 19;   // la planilla real: A..S (R y S repetidas), sin titulo en T
    assert.deepStrictEqual([(await aprobar()).r, stockDe('A01'), historial().length], ['aprobado', 7, 1]);
  }],

  ['marcar: sale; llego aunque se perdio la respuesta; no llego (el cache vuelve a lo que dice la planilla, o a lo de antes si la fila ya no esta); ni se puede comprobar', async () => {
    await base();
    assert.strictEqual(await A.marcar(m1(), { estado: 'aprobando', stock_antes: '5' }), 'ok');
    assert.deepStrictEqual([movs()[0].estado, m1().estado], ['aprobando', 'aprobando']);
    await base();
    await conConsola(async () => {
      await conAxios(fallaPut(deHoja('MOVIMIENTOS_PENDIENTES')), async () => { assert.strictEqual(await A.marcar(m1(), { estado: 'aprobando', stock_antes: '5' }), 'no'); });
    });
    assert.deepStrictEqual([m1().estado, m1().stock_antes], ['pendiente', '']);
    await base();   // llego otra cosa (otro la cambio): no es lo pedido -> "no", con lo que dice la planilla
    await conConsola(() => conAxios({ put: (u, b, o) => { enLaPlanilla('estado', 'rechazado'); return Promise.reject(rechazo()); } }, async () => { assert.strictEqual(await A.marcar(m1(), { estado: 'aprobando', stock_antes: '5' }), 'no'); }));
    assert.strictEqual(m1().estado, 'rechazado');
    await base();   // la fila ya no esta en la planilla
    sim.hojas.MOVIMIENTOS_PENDIENTES.splice(1, 1);
    await conConsola(async () => { assert.strictEqual(await A.marcar(m1(), { estado: 'aprobando', notas_aprobador: 'x' }), 'no'); });
    assert.deepStrictEqual([m1().estado, m1().notas_aprobador], ['pendiente', ''], 'vuelve a lo que tenia');
    await base();
    await conConsola(() => conAxios(fallaPut(deHoja('MOVIMIENTOS_PENDIENTES'), { caeLectura: 'MOVIMIENTOS_PENDIENTES' }), async () => { assert.strictEqual(await A.marcar(m1(), { estado: 'x' }), 'dudoso'); }));
  }],

  ['rechazar ESPERA sus escrituras: rechazado + HISTORIAL (+ saca la fila del producto nuevo); si la marca no sale, o no se comprueba, lo dice; lo que no esta pendiente no se rechaza', async () => {
    await base({ tipo: 'salida' });
    let r = await rechazar('no corresponde');
    assert.deepStrictEqual([r.r, r.historial, r.sacado, movs()[0].estado, movs()[0].motivo_rechazo, String(movs()[0].telegram_id_aprobador), stockDe('A01')], ['rechazado', true, null, 'rechazado', 'no corresponde', '9', 5]);
    assert.deepStrictEqual(historial().map(h => [h.id_movimiento, h.tipo, h.estado, h.id_producto, String(h.cantidad), h.motivo_rechazo, h.nombre_aprobador]), [['M1', 'salida', 'rechazado', 'A01', '2', 'no corresponde', 'Admin Nueve']]);
    // un producto NUEVO (creado con el movimiento, stock 0): se saca su fila
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A05', stock_actual: 0, fecha_ingreso: 'F', ultima_actualizacion: 'F' })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1', numero_serie: 'A05', id_producto: 'A05', fecha_creacion: 'F' })], HISTORIAL: [] });
    r = await rechazar();
    assert.deepStrictEqual([r.r, r.sacado, porSerie().A05], ['rechazado', true, undefined]);
    // ronda 5: lo decide la fila REAL de STOCK; si no se puede leer, no se saca nada (y se dice)
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A05', stock_actual: 0, fecha_ingreso: 'F', ultima_actualizacion: 'F' })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1', numero_serie: 'A05', id_producto: 'A05', fecha_creacion: 'F' })], HISTORIAL: [] });
    sim.fallarLectura.add('STOCK');
    await conConsola(async () => { r = await rechazar(); });
    assert.deepStrictEqual([r.r, r.sacado, porSerie().A05.numero_serie], ['rechazado', false, 'A05']);
    // ...y un stock cargado a mano en la planilla (el cache todavia dice 0) no se vacia
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A05', stock_actual: 0, fecha_ingreso: 'F', ultima_actualizacion: 'F' })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1', numero_serie: 'A05', id_producto: 'A05', fecha_creacion: 'F' })], HISTORIAL: [] });
    sim.hojas.STOCK[1][sim.hojas.STOCK[0].indexOf('stock_actual')] = 3;
    r = await rechazar();
    assert.deepStrictEqual([r.r, r.sacado, stockDe('A05')], ['rechazado', null, 3]);
    // un movimiento escrito a mano sin nada: el HISTORIAL lleva vacios
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [], MOVIMIENTOS_PENDIENTES: [{ id_movimiento: 'M1', estado: 'pendiente' }], HISTORIAL: [] });
    r = await rechazar();
    assert.deepStrictEqual([r.r, r.sacado, historial()[0].tipo, historial()[0].id_producto], ['rechazado', null, '', '']);
    // la marca no sale: no hay HISTORIAL ni se saca nada
    await base();
    await conConsola(() => conAxios(fallaPut(deHoja('MOVIMIENTOS_PENDIENTES')), async () => { r = await rechazar(); }));
    assert.deepStrictEqual([r.r, movs()[0].estado, m1().estado, historial().length], ['rechazo-no', 'pendiente', 'pendiente', 0]);
    await base();
    await conConsola(() => conAxios(fallaPut(deHoja('MOVIMIENTOS_PENDIENTES'), { caeLectura: 'MOVIMIENTOS_PENDIENTES' }), async () => { r = await rechazar(); }));
    assert.deepStrictEqual([r.r, historial().length], ['rechazo-dudoso', 0]);
    await base({ tipo: 'salida' });
    await conConsola(() => conAxios(fallaPut(deHoja('HISTORIAL')), async () => { r = await rechazar(); }));
    assert.deepStrictEqual([r.r, r.historial, movs()[0].estado], ['rechazado', false, 'rechazado']);
    // lo que no se rechaza: un "aprobando" que se puede terminar (se revisa)
    await base({ estado: 'aprobando', stock_antes: 5 });
    assert.strictEqual((await rechazar()).r, 'a-medio');
    assert.strictEqual(await A.trabaDelMovimiento(m1()), null);
    await base({ estado: 'aprobando', stock_antes: 5 });
    sim.fallarLectura.add('STOCK');
    await conConsola(async () => { r = await rechazar(); });
    assert.deepStrictEqual([r.r, movs()[0].estado], ['sin-leer', 'aprobando']);
    await base();
    enLaPlanilla('estado', 'aprobado');
    assert.strictEqual((await rechazar()).r, 'ya-procesado');
    await base();
    sim.fallarLectura.add('MOVIMIENTOS_PENDIENTES');
    await conConsola(async () => { r = await rechazar(); });
    assert.deepStrictEqual(r, { r: 'sin-leer', movId: 'M1' });
    await base();
    sim.hojas.MOVIMIENTOS_PENDIENTES.splice(1, 1);
    assert.deepStrictEqual(await rechazar(), { r: 'no-encontrado', movId: 'M1' });
    assert.deepStrictEqual(await A.rechazarMovimiento({ id_movimiento: 'NO-ESTA' }, QUIEN, 'x'), { r: 'no-encontrado', movId: 'NO-ESTA' });
  }],

  ['POSIBLE 7 (ronda 4): un "aprobando" TRABADO se puede rechazar: su producto ya no esta en STOCK, o ahora es una bici (y su stock no se toco); sin sacar filas', async () => {
    await base({ estado: 'aprobando', stock_antes: 5 });
    sim.hojas.STOCK.splice(1, 1);
    assert.strictEqual(await A.trabaDelMovimiento(m1()), 'sin-producto');
    let r = await rechazar('el producto no existe');
    assert.deepStrictEqual([r.r, r.traba, r.sacado, movs()[0].estado, historial()[0].estado], ['rechazado', 'sin-producto', null, 'rechazado', 'rechazado']);
    await base({ estado: 'aprobando', stock_antes: 5, numero_serie: '', id_producto: '' });
    assert.deepStrictEqual([(await rechazar()).traba], ['sin-producto'], 'sin serie');
    // la cambiaron a bici a mano: aprobar diria "unidad-unica" para siempre
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1', estado: 'aprobando', stock_antes: 1, cantidad: 1 })], HISTORIAL: [] });
    assert.strictEqual((await aprobar()).r, 'unidad-unica');
    r = await rechazar();
    assert.deepStrictEqual([r.r, r.traba, r.sacado, stockDe('B01')], ['rechazado', 'cambio-tipo', null, 1]);
    // una bici cuyo stock YA cambio, o una salida: no es "cambio de tipo" (se revisa)
    for (const [m, stock] of [[{ stock_antes: 0 }, 1], [{ tipo: 'salida' }, 1], [{ stock_antes: 0, cantidad: 'x' }, 0]]) {
      await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [bici({ numero_serie: 'B01', stock_actual: stock })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1', estado: 'aprobando', stock_antes: 1, cantidad: 1, ...m })], HISTORIAL: [] });
      assert.strictEqual((await rechazar()).r, 'a-medio', JSON.stringify(m));
    }
  }],

  ['un producto TOMADO (otro movimiento suyo quedo "aprobando" en la PLANILLA) no aprueba otro hasta resolver ese; tomadoPor mira el cache', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: 6 })], HISTORIAL: [],
      MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M0', estado: 'aprobando', stock_antes: 5, numero_serie: 'A01', id_producto: 'A01', cantidad: 1 }), mov({ id_movimiento: 'M1', tipo: 'salida', numero_serie: 'A01', id_producto: 'A01', cantidad: 1 })] });
    let r = await aprobar();
    assert.deepStrictEqual([r.r, r.serie, r.otro, stockDe('A01'), movs()[1].estado], ['tomado', 'A01', 'M0', 6, 'pendiente']);
    assert.strictEqual(A.tomadoPor('a01').id_movimiento, 'M0');
    assert.strictEqual(A.tomadoPor('A01', 'M0'), undefined, 'el mismo no se toma a si mismo');
    // el cache viejo dice "aprobando" pero la planilla ya no: manda la planilla
    await A.aprobarMovimiento(cache.movimientos[0], QUIEN);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado], [6, 'aprobado'], 'M0 se cerro sin sumar');
    cache.movimientos[0].estado = 'aprobando';
    r = await aprobar();
    assert.deepStrictEqual([r.r, stockDe('A01')], ['aprobado', 5]);
    assert.strictEqual(A.tomadoPor('B99'), undefined);
    // ronda 5: una venta a verificar lo toma igual (no se aprueba otro movimiento de ese producto hasta resolverla)
    await base();
    require('../lib/stock-movimientos').retenerVenta(' A01 ', { ts: 'x', cantidad: 1, antes: 5, queda: 4 });
    assert.strictEqual(A.tomadoPor('a01').id_movimiento, 'VTA-a01');
    r = await aprobar();
    assert.deepStrictEqual([r.r, r.otro, stockDe('A01'), movs()[0].estado], ['tomado', 'VTA-A01', 5, 'pendiente']);
  }],

  ['de a UNO por producto: dos aprobaciones a la vez suman UNA vez; esperarSuFila espera a la que esta corriendo', async () => {
    await base();
    const [a, b] = await Promise.all([aprobar(), aprobar()]);
    assert.deepStrictEqual([a.r, b.r, stockDe('A01'), historial().length], ['aprobado', 'ya-procesado', 7, 1]);
    await base();
    const orden = [];
    const corriendo = aprobar().then(() => orden.push('aprobo'));
    await A.esperarSuFila(m1()).then(() => orden.push('espero'));
    await corriendo;
    assert.deepStrictEqual(orden, ['aprobo', 'espero']);
  }],
]);
