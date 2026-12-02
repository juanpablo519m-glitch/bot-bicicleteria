'use strict';
// LA OPERACION ANOTADA, parte 3 (ronda 8 de la auditoria del stock, 25/11/2026, decision del director "UNA SOLA MANO Y UN NOMBRE PROPIO"): las sondas S1..S5 y
// S3c del revisor r7, convertidas en pruebas (fallaban antes del arreglo), y lo que el director pidio de la entrada de cada toque:
//  - S1: dos ventas del mismo producto en el MISMO segundo; la de O1 no llega a STOCK (comprobado), la de O2 si: al terminar la de O1, el stock baja una vez
//    por venta (sin la columna id_operacion: la marca de O1 quedo "pisada" cuando O2 leyo la fila; con la columna: por su id).
//  - S2: SESIONES ilegible al arrancar: no se atiende NADA ("Estoy arrancando..."), se avisa a los admins UNA vez y se reintenta; recien leida, se retiene y retoma.
//  - S3 / S3c: una venta DUDOSA retomada al arrancar retiene su producto: nadie la vende de nuevo y "Revisar venta" la ve.
//  - S4: mientras arranca, el bot no atiende (ni la bici a verificar se vende en esa ventana).
//  - S5: al apagar, los toques que ya entraron se terminan antes de salir; los que llegan despues reciben "me estoy reiniciando".
//  - rateLimit contesta "vas muy rapido" (nunca silencio); un toque en la primera carga recibe "Estoy arrancando" (no "No estas registrado").
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-3
const { sim, assert, axios, cache, persona, acc, bici, sesion, stockDe, datosDe, como, conAxios, conConsola, processUpdate, revisaYDecide } = require('./ayudas');
const { HEADERS, state, refreshCache } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar, alApagar } = require('../lib/arranque');
const { ventaRetenida, olvidarRetenidas } = require('../lib/venta-retenidas');
const { olvidarFines } = require('../lib/operacion');
const { ARRANCANDO, RAPIDO, REINICIANDO } = require('../lib/atencion');

const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const SIM = { get: axios.get, put: axios.put };
const esperar = ms => new Promise(r => require('timers').setTimeout(r, ms));
/** La foto de la planilla en este instante (la que ve el bot al arrancar de nuevo). */
const foto = () => { const out = {}; for (const h of Object.keys(HEADERS)) out[h] = JSON.parse(JSON.stringify((sim.hojas[h] || []).slice(1))); return out; };
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000 };
const B = { numero_serie: 'B01', descripcion: 'Raleigh Mojave 2.0', precio: 300000 };
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: '01-01-2026 10:00:00' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], ...extra });
const conBici = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [bici({ ultima_actualizacion: '01-01-2026 10:00:00' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], ...extra });
const stockCol = HEADERS.STOCK.indexOf('stock_actual'), ultCol = HEADERS.STOCK.indexOf('ultima_actualizacion');
/** Espera el comienzo de un segundo (asi dos operaciones que arrancan juntas caen en el MISMO segundo de now()). */
async function alPrincipioDeUnSegundo() { while (new Date().getMilliseconds() > 50) await esperar(5); }
/** Dos ventas rapidas de A01 a la vez, en el mismo segundo; la escritura de STOCK de la primera no sale (comprobado). */
async function dosVentasJuntas(u1, u2) {
  let primera = true;
  const ax = { put: (u, b, o) => { if (enHoja(u, 'STOCK') && primera) { primera = false; return Promise.reject(rechazo()); } return SIM.put(u, b, o); } };
  await alPrincipioDeUnSegundo();
  await conConsola(() => conAxios(ax, () => Promise.all([processUpdate(sim.boton(u1.telegram_id, 'vrap_ok_A01')), processUpdate(sim.boton(u2.telegram_id, 'vrap_ok_A01'))])));
  await sim.esperarRed();
}
/** Una venta rapida de la bici B01 que queda DUDOSA (STOCK no confirma ni se puede releer) y cuyo renglon tampoco queda (ni se puede leer VENTAS_BICICLETAS). */
async function ventaDudosaSinRenglon(O1) {
  let lecturasStock = 0;
  const ax = {
    put: (u, b, o) => (enHoja(u, 'STOCK') || enHoja(u, 'VENTAS_BICICLETAS') ? Promise.reject(rechazo()) : SIM.put(u, b, o)),
    get: (u, o) => { if (enHoja(u, 'STOCK') && ++lecturasStock >= 2) return Promise.reject(rechazo()); if (enHoja(u, 'VENTAS_BICICLETAS')) return Promise.reject(rechazo()); return SIM.get(u, o); },
  };
  await conConsola(() => conAxios(ax, () => O1.toca('vrap_ok_B01')));
}
const marcada = { fecha: '25-11-2026 09:00:00', nombre: 'Ana', descripcion: 'Raleigh Mojave 2.0 (⚠️ verificar stock: B01, 1 de 1 a 0)', precio: '300000', forma_pago: 'Efectivo', factura_realizada: '' };

sim.correr([
  ['S1. DOS VENTAS DEL MISMO PRODUCTO EN EL MISMO SEGUNDO (sin la columna id_operacion): la de O1 no llega a STOCK, la de O2 si; al terminar O1, el stock baja UNA vez por venta', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), O1 = como(u1);
    await base([u1, u2], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, nombre: 'Ana', forma_pago: 'Efectivo' }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto', forma_pago: 'Efectivo' })] });
    await dosVentasJuntas(u1, u2);
    const op1 = datosDe(u1).op;
    assert.ok(op1 && String(sim.hojas.STOCK[1][ultCol]) === op1.ts, 'precondicion: las dos en el mismo segundo');
    assert.strictEqual(op1.stock.pisada, true, 'cuando O2 leyo la fila, la marca de O1 no estaba: desde ahi su hora no prueba nada');
    await O1.toca('op_terminar');
    // (ronda 11, (A) del director: sin la columna, nada prueba que la de O1 no llego -"pisada" tampoco-: no baja sola, queda A VERIFICAR; un admin la decide)
    assert.deepStrictEqual([sim.filas('VENTAS_ACCESORIOS').length, stockDe('A01')], [2, 4], 'dos ventas registradas; la de O1, a verificar (no baja a ciegas)');
    assert.match(O1.texto(), /^⚠️ <b>Venta a verificar/);
  }],

  ['S1 CON la columna id_operacion en STOCK (T1): la marca es el id de la operacion; la de O2 nunca se toma como la de O1', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), O1 = como(u1);
    await base([u1, u2], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, nombre: 'Ana', forma_pago: 'Efectivo' }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto', forma_pago: 'Efectivo' })] });
    sim.hojas.STOCK[0][HEADERS.STOCK.length] = 'id_operacion';
    await refreshCache();
    await dosVentasJuntas(u1, u2);
    const op1 = datosDe(u1).op, fila = sim.filas('STOCK')[0];
    assert.ok(/^OP-[0-9a-f]{12}$/.test(fila.id_operacion) && fila.id_operacion !== op1.id, `la fila tiene el id de O2: ${fila.id_operacion}`);
    // (ronda 9: cuando O2 leyo la fila, la columna estaba pero con el id VACIO -una fila sin id-: desde ahi la hora de O1 no prueba nada, como sin la columna; lo
    // que lo decide es el id, que O2 si escribio)
    assert.strictEqual(op1.stock.pisada, true, 'la fila no tenia id: su hora quedo pisada');
    await O1.toca('op_terminar');
    assert.deepStrictEqual([sim.filas('VENTAS_ACCESORIOS').length, stockDe('A01'), sim.filas('STOCK')[0].id_operacion], [2, 3, op1.id]);
  }],

  ['S2. SESIONES ILEGIBLE AL ARRANCAR: no se atiende nada (Estoy arrancando), se avisa a los admins UNA vez y se reintenta; leida, la venta abierta se retoma sin descontar dos veces', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), ad = persona('administrador'), O1 = como(u1), O2 = como(u2), A = como(ad);
    await base([u1, u2, ad], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, nombre: 'Ana', forma_pago: 'Efectivo' })] });
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : SIM.put(u, b, o)) }, () => O1.toca('vrap_ok_A01')));
    const op1 = datosDe(u1).op;
    assert.ok(op1 && op1.stock && !op1.stockHecho && op1.fase === 'reintentar', 'precondicion: abierta con op.stock');
    sim.hojas.STOCK[1][stockCol] = 4; sim.hojas.STOCK[1][ultCol] = op1.ts;   // Google aplica TARDE la escritura que "no salio"
    await sim.planilla({ ...foto(), USUARIOS: [u1, u2, ad] });
    state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; olvidarRetenidas(); olvidarFines();
    let fallas = 3, r;
    await conConsola(() => conAxios({ get: (u, o) => (enHoja(u, 'SESIONES') && fallas-- > 0 ? Promise.reject(rechazo()) : SIM.get(u, o)) }, async () => {
      const arranque = arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 40 });
      await esperar(15);
      await processUpdate(sim.boton(u2.telegram_id, 'vrap_A01'));
      assert.strictEqual(O2.texto(), ARRANCANDO, 'sin SESIONES no se atiende nada');
      r = await arranque;
    }));
    await sim.esperarRed();
    assert.strictEqual(A.recibidos().filter(m => /no puedo leer SESIONES/.test(m.text)).length, 1, 'a los admins, una sola vez');
    assert.strictEqual(r.retomadas, 1);
    // (ronda 14, sonda H1 del revisor r13: su marca de STOCK se reconoce por la HORA -no es prueba-: retomada, queda A VERIFICAR sin descontarse otra vez, y
    // un admin la decide con el numero a la vista; recien despues se vende de nuevo)
    assert.deepStrictEqual([sim.filas('VENTAS_ACCESORIOS').length, stockDe('A01'), datosDe(u1).op, Boolean(ventaRetenida('A01'))], [1, 4, undefined, true], 'retomada: a verificar, no se descuenta otra vez');
    await revisaYDecide(A, 'A01', 'y');
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01')], [4, undefined], 'el admin vio 4: "ya estaba bajado"');
    await O2.toca('vrap_A01'); await O2.dice('Beto, Efectivo'); await O2.toca('vrap_ok_A01');
    await O1.toca('main_menu');
    assert.deepStrictEqual([sim.filas('VENTAS_ACCESORIOS').length, stockDe('A01')], [2, 3], 'dos ventas -> 5 - 2 = 3');
  }],

  ['S3 y S3c. VENTA DUDOSA cuyo renglon tampoco quedo + REINICIO: al retomarla su producto queda RETENIDO; otro no la vende y "Revisar venta" la resuelve', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), ad = persona('administrador'), O1 = como(u1), O2 = como(u2), A = como(ad);
    await conBici([u1, u2, ad], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...B, nombre: 'Ana', forma_pago: 'Efectivo' }), sesion(u2, 'VRAP_CONF', { ...B, nombre: 'Beto', forma_pago: 'Efectivo' })] });
    await ventaDudosaSinRenglon(O1);
    assert.ok(datosDe(u1).op.dudosa && datosDe(u1).op.fase === 'reintentar', 'precondicion: dudosa y abierta');
    await sim.planilla({ ...foto(), USUARIOS: [u1, u2, ad] });
    assert.ok(!ventaRetenida('B01'), 'precondicion: sin renglon marcado no hay nada que rearmar desde VENTAS');
    const r = await arrancar({ refreshCache: () => {}, processUpdate, tgSend });
    await sim.esperarRed();
    assert.strictEqual(r.retomadas, 1);
    assert.match(sim.filas('VENTAS_BICICLETAS')[0].descripcion, /⚠️ verificar stock: B01, 1 de 1 a 0/);
    assert.ok(ventaRetenida('B01'), 'la venta a verificar RETIENE B01 despues de retomarla');
    await O2.toca('vrap_ok_B01');
    assert.match(O2.texto(), /no se vende/);
    await revisaYDecide(A, 'B01', 'b');   // (ronda 12: sin la prueba del id, Revisar pregunta con el stock de ahora y el admin decide)
    assert.match(A.texto(), /^✅ Anotado: bajé <b>B01<\/b> de 1 a 0/);
    assert.deepStrictEqual([sim.filas('VENTAS_BICICLETAS').length, stockDe('B01')], [1, 0], 'una bici, una venta');
  }],

  ['S4. MIENTRAS ARRANCA NO SE ATIENDE: un toque que llega mientras se rearman las retenidas recibe "Estoy arrancando" y la bici a verificar no se vende', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), O2 = como(u2);
    await conBici([u1, u2], { VENTAS_BICICLETAS: [{ ...marcada, operador: u1.nombre }], SESIONES: [sesion(u2, 'VRAP_CONF', { ...B, nombre: 'Beto', forma_pago: 'Efectivo' })] });
    olvidarRetenidas();   // el proceso nuevo: la memoria vacia; el cache ya cargo y arrancar() esta releyendo VENTAS
    const lento = { get: async (u, o) => { if (enHoja(u, 'VENTAS_ACCESORIOS') || enHoja(u, 'VENTAS_BICICLETAS')) await esperar(150); return SIM.get(u, o); } };
    await conAxios(lento, async () => {
      const arranque = arrancar({ refreshCache: () => {}, processUpdate, tgSend });
      await esperar(20);
      await processUpdate(sim.boton(u2.telegram_id, 'vrap_ok_B01'));
      assert.strictEqual(O2.texto(), ARRANCANDO);
      await arranque;
    });
    await O2.toca('vrap_ok_B01');
    assert.match(O2.texto(), /no se vende/);
    assert.deepStrictEqual([sim.filas('VENTAS_BICICLETAS').length, stockDe('B01')], [1, 1]);
  }],

  ['un toque durante la PRIMERA carga (o con SESIONES sin leer) recibe "Estoy arrancando", no "No estás registrado"; el boton se contesta igual', async () => {
    const u = persona('operador'), U = como(u);
    await base([u]);
    state.cacheReady = false;
    await U.dice('hola');
    assert.strictEqual(U.texto(), ARRANCANDO);
    state.cacheReady = true; state.sesionesCargadas = false;
    sim.llamadas.length = 0;
    await U.toca('main_menu');
    assert.deepStrictEqual([U.texto(), sim.llamadas.filter(l => l.url.endsWith('/answerCallbackQuery')).length], [ARRANCANDO, 1]);
    state.sesionesCargadas = true;
    await U.toca('main_menu');
    assert.notStrictEqual(U.texto(), ARRANCANDO);
  }],

  ['rateLimit: el toque 31 del minuto recibe "vas muy rápido" (nunca silencio) y no se atiende', async () => {
    const u = persona('operador'), U = como(u);
    await base([u]);
    for (let i = 0; i < 30; i++) await processUpdate(sim.texto(u.telegram_id, 'zzz'));
    await sim.esperarRed();
    const antes = U.recibidos().length;
    await conConsola(() => U.dice('zzz'));
    assert.deepStrictEqual([U.recibidos().length - antes, U.texto()], [1, RAPIDO]);
  }],

  ['S5. DEPLOY: un toque que ya entro (Telegram recibio el 200) justo antes del SIGTERM se TERMINA antes de salir; uno que llega despues recibe "me estoy reiniciando"', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), O1 = como(u1), O2 = como(u2);
    await base([u1, u2], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, nombre: 'Ana', forma_pago: 'Efectivo' })] });
    const salidas = [];
    const toque = processUpdate(sim.boton(u1.telegram_id, 'vrap_ok_A01'));   // (esta en el await de tgAnswer)
    const apagado = conConsola(() => alApagar({ close: () => {} }, c => salidas.push({ codigo: c, ventas: sim.filas('VENTAS_ACCESORIOS').length, msgs: O1.recibidos().length }), 2000)());
    await processUpdate(sim.texto(u2.telegram_id, 'hola'));
    await apagado; await toque; await sim.esperarRed();
    assert.deepStrictEqual(salidas, [{ codigo: 0, ventas: 1, msgs: 1 }], 'el toque que ya entro se contesta antes de salir');
    assert.match(O1.texto(), /^✅ <b>Venta rápida registrada/);
    assert.strictEqual(O2.texto(), REINICIANDO);
  }],
]);
