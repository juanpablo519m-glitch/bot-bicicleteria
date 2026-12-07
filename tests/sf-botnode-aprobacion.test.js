'use strict';
// lib/aprobacion.js: lo que dejaba escapar la mutacion (Stryker, 07/12/2026). Cada prueba mira conducta: que devuelve, que escribe en la planilla de mentira
// y que NO toca (el stock solo cambia con la aprobacion de un admin). Planilla de mentira (tests/simulador.js); todo inventado, ninguna clave.
// Correr desde bot-node:  node tests/correr.js sf-botnode-aprobacion
const { sim, assert, axios, cache, bici, acc, mov, persona, stockDe, conAxios, conConsola } = require('./ayudas');
const A = require('../lib/aprobacion');
const { retenerVenta } = require('../lib/stock-movimientos');

const QUIEN = { id: '9', nombre: 'Admin Nueve' };
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const m1 = () => cache.movimientos.find(m => m.id_movimiento === 'M1');
const base = (movimiento = {}, stock = 5) => sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: stock })],
  MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1', numero_serie: 'A01', id_producto: 'A01', cantidad: 2, ...movimiento })], HISTORIAL: [] });
/** Una bici B01 (con el stock que se pida) y el movimiento M1 sobre ella. */
const conBici = (movimiento, stock) => sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [bici({ numero_serie: 'B01', stock_actual: stock })],
  MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1', numero_serie: 'B01', id_producto: 'B01', cantidad: 1, ...movimiento })], HISTORIAL: [] });
const aprobar = () => A.aprobarMovimiento(m1(), QUIEN);
const rechazar = () => A.rechazarMovimiento(m1(), QUIEN, 'no va');
const fallaPut = cuando => { const original = axios.put; return { put: (u, b, o) => (cuando(u, b) ? Promise.reject(rechazo()) : original(u, b, o)) }; };
const esMarca = estado => (u, b) => enHoja(u, 'MOVIMIENTOS_PENDIENTES') && JSON.stringify(b).includes(`"${estado}"`);
/** El PUT a la celda T (stock_antes) de la pestana de movimientos. */
const esCeldaT = u => enHoja(u, 'MOVIMIENTOS_PENDIENTES') && /!T\d+/.test(decodeURIComponent(u));

sim.correr([
  ['stockAnotado lee enteros de VARIAS cifras ("12", " 120 ") y queHacer sin el stock de antes no decide aunque el numero coincida con lo que mueve', () => {
    assert.strictEqual(A.stockAnotado('12'), 12);
    assert.strictEqual(A.stockAnotado(' 120 '), 120);
    assert.strictEqual(A.stockAnotado(40), 40);
    assert.strictEqual(A.stockAnotado('1a'), null);
    // sin el stock de antes, "null + lo que mueve" no es un numero con el que comparar: ni cierra ni aplica
    assert.strictEqual(A.queHacer(null, 2, 2), 'no-toco');
    assert.strictEqual(A.queHacer(null, 0, 0), 'no-toco');
    assert.strictEqual(A.queHacer(null, -2, 0), 'no-toco');
  }],

  ['tomadoPor: la venta a verificar de ESA operacion no la frena, la de otra si; el id se muestra recortado ("VTA-a01", sin espacios)', () => {
    retenerVenta('SFA-1', { ts: 'x', op: 'OP-1', cantidad: 1, antes: 3, queda: 2 });
    assert.strictEqual(A.tomadoPor('SFA-1', undefined, 'OP-1'), undefined, 'la que retiene PARA ella no la frena');
    assert.strictEqual(A.tomadoPor('SFA-1', undefined, 'OP-2').id_movimiento, 'VTA-SFA-1', 'otra operacion si queda frenada');
    assert.strictEqual(A.tomadoPor('SFA-1').id_movimiento, 'VTA-SFA-1', 'sin operacion, frena');
    retenerVenta('sfa-2', { ts: 'x', cantidad: 1, antes: 3, queda: 2 });
    assert.strictEqual(A.tomadoPor('  sfa-2  ').id_movimiento, 'VTA-sfa-2', 'el aviso lleva la serie sin espacios');
  }],

  ['marcar: llego aunque se perdio la respuesta -> "ok" (no un valor vacio que el que llama toma por bueno o por malo segun el caso)', async () => {
    await base();
    const original = axios.put;
    let r;
    await conConsola(() => conAxios({ put: async (u, b, o) => { const x = await original(u, b, o); if (esMarca('aprobando')(u, b)) throw rechazo(); return x; } }, async () => { r = await A.marcar(m1(), { estado: 'aprobando', stock_antes: '5' }); }));
    assert.strictEqual(r, 'ok');
    assert.strictEqual(movs()[0].estado, 'aprobando');
    // y al cerrar: el "aprobado" llego pero se perdio la respuesta -> aprobado de verdad, con su renglon de HISTORIAL (nada de "sin-cerrar")
    await base();
    let x;
    await conConsola(() => conAxios({ put: async (u, b, o) => { const y = await original(u, b, o); if (esMarca('aprobado')(u, b)) throw rechazo(); return y; } }, async () => { x = await aprobar(); }));
    assert.deepStrictEqual([x.r, x.historial, stockDe('A01'), movs()[0].estado, sim.filas('HISTORIAL').length], ['aprobado', true, 7, 'aprobado', 1]);
    // lo mismo al rechazar
    await base();
    await conConsola(() => conAxios({ put: async (u, b, o) => { const y = await original(u, b, o); if (esMarca('rechazado')(u, b)) throw rechazo(); return y; } }, async () => { x = await rechazar(); }));
    assert.deepStrictEqual([x.r, movs()[0].estado, sim.filas('HISTORIAL').length], ['rechazado', 'rechazado', 1]);
  }],

  ['el movimiento se encuentra en la planilla aunque su id tenga espacios de mas (escrito a mano): se aprueba y se rechaza', async () => {
    await base();
    const h = sim.hojas.MOVIMIENTOS_PENDIENTES;
    h[1][h[0].indexOf('id_movimiento')] = ' M1 ';   // el cache todavia dice "M1"
    const r = await aprobar();
    assert.notStrictEqual(r.r, 'no-encontrado');
    assert.strictEqual(r.r, 'aprobado');
    assert.strictEqual(stockDe('A01'), 7);
    await base();
    sim.hojas.MOVIMIENTOS_PENDIENTES[1][sim.hojas.MOVIMIENTOS_PENDIENTES[0].indexOf('id_movimiento')] = '  M1';
    const x = await rechazar();
    assert.strictEqual(x.r, 'rechazado');
    assert.strictEqual(stockDe('A01'), 5);
  }],

  ['la regla "una entrada no le suma otra a una bici" es SOLO de las entradas: una salida de una bici con stock de mas se aprueba', async () => {
    await conBici({ tipo: 'salida' }, 5);   // (datos escritos a mano: una bici con 5)
    const r = await aprobar();
    assert.deepStrictEqual([r.r, r.final, stockDe('B01'), movs()[0].estado], ['aprobado', 4, 4, 'aprobado']);
    await conBici({ tipo: 'entrada' }, 5);
    const e = await aprobar();
    assert.deepStrictEqual([e.r, e.nuevo, stockDe('B01'), movs()[0].estado], ['unidad-unica', 6, 5, 'pendiente'], 'la entrada no toca nada');
  }],

  ['retomar un "aprobando" NO vuelve a anotar la fase 1: ni el stock de antes ni un nuevo "aprobando" (si esa marca fallara, igual se cierra)', async () => {
    await base({ estado: 'aprobando', stock_antes: 5, telegram_id_aprobador: 4, nombre_aprobador: 'Otro admin' }, 5);
    let r, puts = 0;
    const original = axios.put;
    await conConsola(() => conAxios({ put: (u, b, o) => { if (enHoja(u, 'MOVIMIENTOS_PENDIENTES')) puts++; return esMarca('aprobando')(u, b) ? Promise.reject(rechazo()) : original(u, b, o); } }, async () => { r = await aprobar(); }));
    assert.deepStrictEqual([r.r, r.final, stockDe('A01'), movs()[0].estado], ['aprobado', 7, 7, 'aprobado']);
    assert.strictEqual(puts, 1, 'solo la marca "aprobado": ni la celda T ni otro "aprobando"');
    assert.strictEqual(String(movs()[0].stock_antes), '5');
  }],

  ['FASE 1: si la celda T (el stock de antes) no sale, no empieza nada: ni "aprobando" ni el STOCK (aunque la marca saldria)', async () => {
    await base();
    let r;
    await conConsola(() => conAxios(fallaPut(esCeldaT), async () => { r = await aprobar(); }));
    assert.deepStrictEqual([r.r, r.antes, stockDe('A01'), movs()[0].estado, historialN()], ['no-empezo', 5, 5, 'pendiente', 0]);
    assert.strictEqual(m1().estado, 'pendiente');
  }],

  ['un "aprobando" trabado se juzga por la SERIE del movimiento (numero_serie manda sobre id_producto, que puede venir vacio o distinto)', async () => {
    // un "aprobando" que Revisar todavia puede terminar: no se rechaza aunque id_producto este vacio
    await base({ estado: 'aprobando', stock_antes: 5, id_producto: '' });
    assert.strictEqual(await A.trabaDelMovimiento(m1()), null);
    const r = await rechazar();
    assert.deepStrictEqual([r.r, movs()[0].estado], ['a-medio', 'aprobando']);
    // y uno trabado porque ahora es una bici: lo dice por su serie, no por el id_producto
    await conBici({ estado: 'aprobando', stock_antes: 1, id_producto: 'OTRO' }, 1);
    assert.strictEqual(await A.trabaDelMovimiento(m1()), 'cambio-tipo');
    const t = await rechazar();
    assert.deepStrictEqual([t.r, t.traba, stockDe('B01')], ['rechazado', 'cambio-tipo', 1]);
  }],

  ['"cambio-tipo" solo si el stock sigue como antes Y la entrada le sumaria una unidad de mas a una bici: si el stock cambio, o la suma da 1, se revisa', async () => {
    // el stock ya cambio (antes 1, ahora 2): no es "cambio de tipo", Revisar decide con la regla
    await conBici({ estado: 'aprobando', stock_antes: 1 }, 2);
    assert.strictEqual(await A.trabaDelMovimiento(m1()), null);
    assert.strictEqual((await rechazar()).r, 'a-medio');
    // antes 0 + 1 = 1: una bici puede quedar en 1, no esta trabado
    await conBici({ estado: 'aprobando', stock_antes: 0 }, 0);
    assert.strictEqual(await A.trabaDelMovimiento(m1()), null);
    const r = await rechazar();
    assert.deepStrictEqual([r.r, movs()[0].estado], ['a-medio', 'aprobando']);
    // antes 1 + 1 = 2 con el stock igual: ahi si, trabado
    await conBici({ estado: 'aprobando', stock_antes: 1 }, 1);
    assert.strictEqual(await A.trabaDelMovimiento(m1()), 'cambio-tipo');
  }],
]);

function historialN() { return sim.filas('HISTORIAL').length; }
