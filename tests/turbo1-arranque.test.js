'use strict';
// Pruebas de lib/arranque.js (el arranque y el apagado del bot), 04/12/2026, "turbo1": llevar la pieza a 95 % o mas de Stryker. Lo que no miraba nadie:
//  - a QUIENES se les avisa (los aprobadores y administradores activos, nadie mas),
//  - lo que queda en el registro cuando una operacion no se puede retomar (y que las otras sigan),
//  - las operaciones de OTRO proceso vivo: ni se retoman ni se sueltan mientras el otro las tenga (el producto sigue retenido), se sueltan cuando el otro
//    termina y se retoman UNA vez cuando deja de latir,
//  - el texto del aviso de "no pude releer" con las dos hojas, y que un renglon marcado de una venta SIN decidir retiene el producto (uno ya decidido no),
//  - el apagado: "terminaron todas" solo si terminaron los toques Y las operaciones en curso (con una sola de las dos pendiente, no).
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js turbo1-arranque
//
// VIVO EQUIVALENTE (1): `abiertas().filter(x => uids.includes(x.uid)).map(...)` de vigilarAjenas (renglon 76): sacar el filtro llena el mapa de ids con las
// operaciones de usuarios que no se vigilan, pero despues solo se pregunta por los ids de los usuarios que SI se vigilan (`quedan` sale de `uids`): el mismo resultado.
const { sim, assert, cache, persona, acc, sesion, como, conConsola, processUpdate } = require('./ayudas');
const { refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar, retomarOperaciones, vigilarAjenas, alApagar, SIN_SESIONES } = require('../lib/arranque');
const { ventaRetenida, ventasRetenidas, retenerDeOperaciones, olvidarRetenidas, MARCA } = require('../lib/venta-retenidas');
const { reservar } = require('../lib/operacion');
const atencion = require('../lib/atencion');
const { horaDe } = require('../lib/marca');
const { PROCESO } = require('../lib/dueno');
const { ADMIN_ID } = require('../lib/config');

const T = '20-11-2026 10:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const STOCK_DE_OP = { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T };
const opDe = (id, extra = {}) => ({ id, estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida de Bell Casco Sport a Ana', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', ...extra });
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], ...extra });
const esperar = ms => new Promise(r => require('timers').setTimeout(r, ms));
/** Un processUpdate que solo anota a quien se le retomo la operacion. */
const anotador = () => { const retomados = []; return { retomados, processUpdate: async u => { retomados.push(u.callback_query.from.id); } }; };
/** La fila de SESIONES de la planilla de ese usuario, con su operacion cambiada (lo que escribe OTRO proceso). null: la cierra. */
function enLaPlanilla(u, cambiar) {
  const fila = sim.hojas.SESIONES.find(r => String(r[0]) === String(u.telegram_id));
  if (!cambiar) { fila[1] = ''; fila[2] = '{}'; return; }
  const d = JSON.parse(fila[2]); d.op = cambiar(d.op); fila[2] = JSON.stringify(d);
}
/** Un reinicio del bot en memoria: sin cache, sin sesiones y sin lo retenido (el arranque tiene que leer todo de nuevo). */
function memoriaEnBlanco() { state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas(); }

sim.correr([
  ['SIN_SESIONES: el aviso del arranque llega a los aprobadores y administradores ACTIVOS (una vez cada uno) y a nadie mas; el admin de la configuracion solo si no hay ninguno', async () => {
    const adm = persona('administrador'), apr = persona('aprobador'), ope = persona('operador'), inactivo = persona('administrador', { activo: 'FALSE' });
    await base([adm, apr, ope, inactivo]);
    memoriaEnBlanco();
    sim.fallarLectura.add('SESIONES');   // (la primera lectura de SESIONES falla: el arranque avisa y reintenta)
    await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
    for (const u of [adm, apr]) assert.deepStrictEqual(sim.mensajesA(u.telegram_id).map(m => m.text), [SIN_SESIONES], `le llego a ${u.rol}`);
    assert.strictEqual(sim.mensajesA(ope.telegram_id).length, 0, 'el operador no');
    assert.strictEqual(sim.mensajesA(inactivo.telegram_id).length, 0, 'el administrador inactivo no');
    assert.strictEqual(sim.mensajesA(ADMIN_ID).length, 0, 'el de la configuracion, solo si no hay otro');
  }],

  ['una operacion que no se puede retomar queda en el registro con su usuario y el motivo, y las demas se retoman igual; a cada una se le avisa antes que la retoma', async () => {
    const u1 = persona('operador'), u2 = persona('operador');
    await base([u1, u2], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: opDe('OP-aaaaaaaaaaa1') }), sesion(u2, 'VRAP_CONF', { ...VR, op: opDe('OP-aaaaaaaaaaa2') })] });
    const llamados = [];
    let r;
    const dicho = await conConsola(async () => {
      r = await arrancar({ refreshCache: () => assert.fail('la planilla ya estaba'), tgSend, processUpdate: async u => { llamados.push(u.callback_query.from.id); if (llamados.length === 1) throw new Error('se rompio'); } });
    });
    assert.deepStrictEqual(llamados, [String(u1.telegram_id), String(u2.telegram_id)], 'la segunda se retoma aunque la primera fallo');
    assert.deepStrictEqual(dicho.error, [`[arranque] no pude retomar la operacion de ${u1.telegram_id}: se rompio`]);
    assert.strictEqual(r.retomadas, 2);
    for (const u of [u1, u2]) assert.deepStrictEqual(sim.mensajesA(u.telegram_id).map(m => m.text), ['🔄 Me reinicié mientras hacía la venta rápida de Bell Casco Sport a Ana. La retomo: miro en la planilla, por su id, lo que quedó y completo solo lo que falta.']);
  }],

  ['retomarOperaciones: las de OTRO proceso vivo no se retoman (se devuelven como ajenas), las de proceso vencido o sin dueno si, y las de este proceso tambien', async () => {
    const viva = persona('operador'), muerta = persona('operador'), libre = persona('operador'), propia = persona('operador');
    await base([viva, muerta, libre, propia], { SESIONES: [
      sesion(viva, 'VRAP_CONF', { ...VR, op: opDe('OP-viva00000001', { dueno: 'P-otro', latido: Date.now() }) }),
      sesion(muerta, 'VRAP_CONF', { ...VR, op: opDe('OP-muerta000001', { dueno: 'P-muerto', latido: Date.now() - 61000 }) }),
      sesion(libre, 'VRAP_CONF', { ...VR, op: opDe('OP-libre0000001') }),
      sesion(propia, 'VRAP_CONF', { ...VR, op: opDe('OP-propia000001', { dueno: PROCESO, latido: Date.now() }) }),
    ] });
    const { retomados, processUpdate: anota } = anotador();
    const { retomadas, ajenas } = await retomarOperaciones(anota, tgSend);
    assert.deepStrictEqual([retomadas, ajenas], [3, [String(viva.telegram_id)]]);
    assert.deepStrictEqual(retomados,[muerta, libre, propia].map(u => String(u.telegram_id)), 'se retoman en orden y la viva ni se toca');
    assert.ok(!retomados.includes(String(viva.telegram_id)), 'a la de otro proceso vivo no se le retoma nada');
    assert.strictEqual(sim.mensajesA(viva.telegram_id).length, 0, 'ni se le avisa');
  }],

  ['vigilarAjenas: mientras el otro proceso la tenga viva, sigue retenida y no se retoma; cuando la termina se suelta (y se sigue con las demas); cuando una deja de latir se retoma UNA vez y la vigilancia termina', async () => {
    const u1 = persona('operador'), u2 = persona('operador');
    const op1 = opDe('OP-ajena0000001', { stock: STOCK_DE_OP, dueno: 'P-otro', latido: Date.now() });
    const op2 = opDe('OP-ajena0000002', { dueno: 'P-otro', latido: Date.now() });
    await base([u1, u2], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: op1 }), sesion(u2, 'VRAP_CONF', { ...VR, op: op2 })] });
    retenerDeOperaciones([op1], horaDe);   // (lo que hizo el arranque con la de u1)
    assert.strictEqual(ventaRetenida('A01').abierta, true, 'precondicion');
    const { retomados, processUpdate: anota } = anotador();
    let fin = false;
    const vigilancia = vigilarAjenas([String(u1.telegram_id), String(u2.telegram_id)], { processUpdate: anota, tgSend, ms: 20 }).then(() => { fin = true; });
    // 1. las dos siguen vivas: varias vueltas y nada cambia
    await esperar(200);
    assert.deepStrictEqual([retomados, Boolean(ventaRetenida('A01') && ventaRetenida('A01').abierta), fin], [[], true, false], 'siguen retenidas y sin retomar');
    // 2. el otro proceso termino la de u1: se suelta su producto; la de u2 sigue viva
    enLaPlanilla(u1, null);
    await esperar(200);
    assert.deepStrictEqual([retomados, ventaRetenida('A01'), fin], [[], undefined, false], 'la de u1 termino: libre; la de u2 sigue sin retomarse y se sigue vigilando');
    // 3. la de u2 deja de latir: se retoma una sola vez y se termina de vigilar
    enLaPlanilla(u2, op => ({ ...op, latido: Date.now() - 61000 }));
    await Promise.race([vigilancia, esperar(1500)]);
    await esperar(100);
    assert.strictEqual(fin, true, 'la vigilancia termina cuando no queda ninguna ajena viva');
    assert.deepStrictEqual(retomados, [String(u2.telegram_id)], 'retomada UNA vez');
  }],

  ['si no se pudo releer VENTAS_ACCESORIOS ni VENTAS_BICICLETAS, a los admins se les dice las dos (unidas con "ni") y que el producto no quedo retenido', async () => {
    const adm = persona('administrador');
    await base([adm]);
    memoriaEnBlanco();
    sim.fallarLectura.add('VENTAS_ACCESORIOS'); sim.fallarLectura.add('VENTAS_BICICLETAS');
    const r = await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
    assert.strictEqual(r.error.length, 2, 'cada lectura que fallo queda en el registro');
    assert.deepStrictEqual(sim.mensajesA(adm.telegram_id).map(m => m.text),
      ['⚠️ Me reinicié y no pude releer VENTAS_ACCESORIOS ni VENTAS_BICICLETAS: si había una venta a verificar ahí, su producto NO quedó retenido. Mirá los renglones marcados «⚠️ verificar stock» antes de vender ese producto.']);
  }],

  ['el renglon marcado de una venta SIN decidir retiene el producto como venta a verificar (ya no "abierta"); el de una que un admin YA decidio no retiene nada', async () => {
    const u = persona('operador');
    const renglon = { fecha: T, nombre: 'Ana', descripcion: `Bell Casco Sport (${MARCA}: A01, 1 de 5 a 4)`, precio: '15000', forma_pago: 'Efectivo', operador: u.nombre, factura_realizada: '' };
    // sin decidir: la retiene el arranque por la operacion Y el renglon marcado: queda UNA, la del renglon (a verificar de verdad)
    await base([u], { VENTAS_ACCESORIOS: [renglon], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe('OP-sindecidir01', { stock: STOCK_DE_OP }) })] });
    memoriaEnBlanco();
    await conConsola(() => arrancar({ refreshCache, processUpdate: async () => {}, tgSend, reintentoMs: 10 }));
    assert.deepStrictEqual(ventasRetenidas('A01').map(v => [v.op, Boolean(v.abierta), v.hoja]), [['OP-sindecidir01', false, 'VENTAS_ACCESORIOS']], 'una sola, y de las de verificar');
    // ya decidida por un admin: ni la operacion ni su renglon retienen el producto
    await base([u], { VENTAS_ACCESORIOS: [renglon], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe('OP-decidida0001', { stock: STOCK_DE_OP, verificada: { r: 'bajo', p: P } }) })] });
    memoriaEnBlanco();
    await conConsola(() => arrancar({ refreshCache, processUpdate: async () => {}, tgSend, reintentoMs: 10 }));
    assert.deepStrictEqual(ventasRetenidas('A01'), [], 'un admin ya la decidio: libre');
  }],

  ['alApagar: "terminaron todas" solo si terminaron los toques Y las operaciones en curso; con una operacion que no termina a tiempo (aunque no haya ningun toque en vuelo) dice que quedaron sin terminar', async () => {
    const u = persona('operador');
    await base([u]);
    const cerrado = [], salidas = [];
    const servidor = { close: cb => { cerrado.push(typeof cb); } };
    // una operacion en curso que NO termina a tiempo
    const soltar = reservar(u.telegram_id, 'la venta rápida');
    let dicho = await conConsola(() => alApagar(servidor, c => salidas.push(c), 40)());
    assert.deepStrictEqual(dicho.log.filter(l => l.startsWith('[apagado]')), ['[apagado] me piden que pare: espero los toques y las operaciones en curso',
      '[apagado] quedaron operaciones sin terminar: estan anotadas y se retoman al arrancar']);
    assert.deepStrictEqual([cerrado, salidas], [['function'], [0]], 'cierra el servidor y sale con 0');
    // la misma, pero que termina a tiempo
    atencion.reiniciar();
    setTimeout(soltar, 30);
    dicho = await conConsola(() => alApagar(servidor, c => salidas.push(c), 1500)());
    assert.deepStrictEqual(dicho.log.filter(l => l.startsWith('[apagado]'))[1], '[apagado] terminaron todas');
    // y un toque en vuelo que no termina a tiempo, sin ninguna operacion en curso
    atencion.reiniciar();
    let terminarToque;
    const colgado = new Promise(r => { terminarToque = r; });
    const atender = atencion.atender(() => colgado);
    state.cacheReady = true; state.sesionesCargadas = true;
    atender(sim.texto(u.telegram_id, 'hola'));
    await esperar(10);
    dicho = await conConsola(() => alApagar(servidor, c => salidas.push(c), 40)());
    assert.deepStrictEqual(dicho.log.filter(l => l.startsWith('[apagado]'))[1], '[apagado] quedaron operaciones sin terminar: estan anotadas y se retoman al arrancar');
    terminarToque();
    atencion.reiniciar();
    assert.ok(como(u));
  }],
]);
