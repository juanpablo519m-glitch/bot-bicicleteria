'use strict';
// LA SESION ILEGIBLE, LOS PARIENTES (09/12/2026, el arreglo en los parientes: lo mismo que "🔒 Cerrar" de lib/operacion-ajena.js). Cuando algo que un admin (o otro usuario) hace
// no se puede anotar en la sesion de OTRA persona porque su fila de SESIONES esta ILEGIBLE (lib/sesiones.js: nada la pisa), lo que le llega tiene que decir el motivo real y
// que hacer ("Dejá vacías «estado» y «datos» de esa fila en la planilla y probá de nuevo"), no el "Google no contestó" de siempre; y no se escribe nada. Los casos:
//  - decidir una pregunta de dos candidatos (lib/operacion-ambigua.js);
//  - "🔄 Revisar venta": lo decidido que no se pudo anotar en su operacion (lib/venta-operacion.js anotarDecision y "Bajar") y la nota a OTRA operacion abierta (marcasDeOperaciones
//    -> 'sin-nota'), tanto lo que lee el admin (lib/venta-avisos.js) como lo que lee quien vende (lib/venta-pasos.js);
//  - con Google que de verdad no contesta, todo sigue diciendo lo de siempre (lo prueban las pruebas de operacion-anotada-*).
// El usuario de cada caso tiene DOS filas: una que se lee con su operacion abierta y otra ilegible. Todo inventado.
// Correr desde bot-node:  node tests/correr.js sesion-ilegible-hermanos
const { sim, assert, cache, persona, acc, mov, sesion, stockDe, como, conConsola, processUpdate, revisaYDecide } = require('./ayudas');
const { refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { olvidarAvisos } = require('../lib/sesion-ilegible');
const { olvidarRetenidas, ventaRetenida } = require('../lib/venta-retenidas');
const { ventaResuelta } = require('../lib/venta-avisos');
const { avisoDeAprobacion, avisoDeRechazo } = require('../lib/aprobacion-avisos');
const { rechazarMovimiento, trabaDelMovimiento } = require('../lib/aprobacion');

const T = '20-11-2026 10:00:00', VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (id, extra = {}) => ({ id, estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const rota = u => ({ telegram_id: u.telegram_id, estado: 'VRAP_CONF', datos: '{"op":{"id":"OP-cortada"', ts: '' });
const OTRO = 'la fila de SESIONES de otro usuario no se puede leer (no es un JSON válido)';
const CAUSA = 'la fila de SESIONES de ese usuario no se puede leer (no es un JSON válido)';
const ARREGLO = 'Dejá vacías «estado» y «datos» de esa fila en la planilla y probá de nuevo';
const enPlanilla = u => sim.filas('SESIONES').filter(f => String(f.telegram_id) === String(u.telegram_id)).map(f => [f.estado, f.datos]);
async function base(usuarios, sesiones) {
  olvidarAvisos();
  await sim.planilla({ USUARIOS: usuarios, SESIONES: sesiones, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [] });
}
async function reinicio() {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas(); olvidarAvisos();
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}

sim.correr([
  ['"Si/No" de una pregunta de dos candidatos sobre la operacion de un usuario con la fila rota: dice el motivo real (no "Google no contestó"), mantiene los botones de la pregunta y no escribe nada', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [sesion(u, 'COMPRAS_CONF', { op: opDe('OP-eeeeeeeeee01', { ambigua: 'COMPRAS', preguntada: true }) }), rota(u)]);
    const antes = JSON.stringify([enPlanilla(u), cache.sesiones.map(s => s.datos)]);
    await conConsola(async () => { await como(adm).toca(`opdec_${u.telegram_id}_COMPRAS_si`); });
    const m = sim.ultimo(adm.telegram_id);
    assert.strictEqual(m.text, `❌ No pude anotar tu respuesta porque ${CAUSA}. ${ARREGLO}.`);
    assert.deepStrictEqual(sim.botonesDe(m), [`opdec_${u.telegram_id}_COMPRAS_si`, `opdec_${u.telegram_id}_COMPRAS_no`, 'main_menu']);
    assert.strictEqual(JSON.stringify([enPlanilla(u), cache.sesiones.map(s => s.datos)]), antes, 'nada escrito');
  }],

  ['"🔄 Revisar venta": lo que decide el admin sobre la operacion de un usuario con la fila rota NO se anota y se dice por que ("Ya estaba bajado" y "Bajar"); sigue retenida y el stock no se toca', async () => {
    const adm = persona('administrador'), A = como(adm), u = persona('operador');
    await base([adm, u], [sesion(u, 'VRAP_CONF', { ...VR, op: opDe('OP-eeeeeeeeee02') }), rota(u)]);
    await reinicio();
    assert.strictEqual(ventaRetenida('A01').abierta, true, 'precondicion: retenida (el arranque la retuvo)');
    const antes = JSON.stringify(enPlanilla(u));
    await conConsola(() => revisaYDecide(A, 'A01', 'y'));
    assert.match(A.texto(), new RegExp(`^⚠️ El stock de <b>A01</b> ya estaba bajado \\(está en 5\\), pero no pude anotarlo porque ${CAUSA.replace(/[()]/g, '\\$&')}: sigue retenida\\. ${ARREGLO}\\. El stock no lo toqué: tocá 🔄 Revisar venta de nuevo en un rato\\.`));
    await conConsola(() => revisaYDecide(A, 'A01', 'b'));
    assert.strictEqual(A.texto(), `❌ No pude anotar tu decisión en su operación porque ${CAUSA}: no toqué el stock. ${ARREGLO} con 🔄 Revisar venta.`);
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01').abierta, JSON.stringify(enPlanilla(u))], [5, true, antes], 'nada cambio');
  }],

  ['la nota a OTRA operacion abierta que no se puede anotar porque su fila esta rota: quien VENDE lo lee ("un admin tiene que arreglarla"), no vende nada, y el admin que revisa lee el motivo y que hacer', async () => {
    const adm = persona('administrador'), A = como(adm), u = persona('operador'), otro = persona('operador'), O = como(otro);
    await base([adm, u, otro], [sesion(u, 'VRAP_CONF', { ...VR, op: opDe('OP-eeeeeeeeee03') }), rota(u)]);
    await reinicio();
    const antes = JSON.stringify(enPlanilla(u));
    await O.toca('vrap_A01'); await O.dice('Beto, Efectivo');
    await conConsola(() => O.toca('vrap_ok_A01'));
    assert.match(O.texto(), /^⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de este producto lo que vi porque la fila de SESIONES de otro usuario no se puede leer \(no es un JSON válido\) \(un admin tiene que arreglarla en la planilla\): para no pisarla, no vendí nada y la venta sigue abierta\. Tocá Confirmar de nuevo en un rato\./);
    assert.deepStrictEqual([stockDe('A01'), sim.filas('VENTAS_ACCESORIOS').length, JSON.stringify(enPlanilla(u))], [5, 0, antes], 'no vendio nada ni escribio nada');
    // el admin que revisa OTRA venta del mismo producto (la de otra operacion, con la fila de ese usuario rota): ve el motivo
    const r = ventaResuelta({ r: 'sin-nota', v: {}, rota: 'la fila de SESIONES de otro usuario no se puede leer (no es un objeto)' }, 'A01');
    assert.strictEqual(r.texto, `⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de <b>A01</b> lo que vi porque la fila de SESIONES de otro usuario no se puede leer (no es un objeto): no decidí nada. ${ARREGLO}.`);
    assert.deepStrictEqual(sim.botonesDe({ reply_markup: { inline_keyboard: r.botones } }), ['vver_A01', 'main_menu']);
    assert.strictEqual(ventaResuelta({ r: 'sin-nota', v: {} }, 'A01').texto, '⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de <b>A01</b> lo que vi (Google no contestó): no decidí nada. Probá de nuevo en un rato.', 'sin motivo: lo de siempre');
  }],

  ['"🔄 Revisar venta" de una venta cuando la nota a la OTRA operacion falla por su fila rota: el admin lee el motivo (no decide nada ni escribe)', async () => {
    const adm = persona('administrador'), A = como(adm), u = persona('operador'), u2 = persona('operador');
    await base([adm, u, u2], [sesion(u, 'VRAP_CONF', { ...VR, op: opDe('OP-eeeeeeeeee04') }), sesion(u2, 'VRAP_CONF', { ...VR, op: opDe('OP-eeeeeeeeee05') }), rota(u2)]);
    await reinicio();
    const antes = JSON.stringify([enPlanilla(u), enPlanilla(u2)]);
    await conConsola(() => A.toca('vver_A01'));
    assert.strictEqual(A.texto(), `⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de <b>A01</b> lo que vi porque la fila de SESIONES de otro usuario no se puede leer (no es un JSON válido): no decidí nada. ${ARREGLO}.`);
    assert.deepStrictEqual([stockDe('A01'), JSON.stringify([enPlanilla(u), enPlanilla(u2)])], [5, antes]);
  }],

  ['APROBAR un movimiento de un producto con la nota a OTRA operacion que falla por su fila rota: el admin lee el motivo real (no "No pude leer la planilla (Google no contestó)"), no se toca nada y sigue pendiente; RECHAZAR uno trabado, igual', async () => {
    const adm = persona('administrador'), A = como(adm), u = persona('operador');
    olvidarAvisos();
    await sim.planilla({ USUARIOS: [adm, u], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe('OP-eeeeeeeeee06') }), rota(u)], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-1', tipo: 'entrada', estado: 'pendiente', id_producto: 'A01', numero_serie: 'A01', cantidad: 2 })], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [] });
    olvidarAvisos();
    const antes = JSON.stringify([enPlanilla(u), sim.filas('MOVIMIENTOS_PENDIENTES').map(m => m.estado)]);
    await conConsola(() => A.toca('apr_MOV-1'));
    assert.strictEqual(A.texto(), `⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de ese producto lo que vi porque ${OTRO}: no toqué nada del movimiento <b>MOV-1</b>. ${ARREGLO}.`);
    assert.deepStrictEqual(sim.botonesDe(sim.ultimo(adm.telegram_id)), sim.botonesDe({ reply_markup: { inline_keyboard: avisoDeAprobacion({ r: 'sin-leer', movId: 'MOV-1' }, { nombre: 'x' }).admin.botones } }), 'los mismos botones de siempre');
    assert.deepStrictEqual([stockDe('A01'), JSON.stringify([enPlanilla(u), sim.filas('MOVIMIENTOS_PENDIENTES').map(m => m.estado)])], [5, antes], 'nada escrito');
    // rechazar uno "aprobando" (trabado por STOCK que no se puede leer): lo mismo
    sim.hojas.MOVIMIENTOS_PENDIENTES[1][2] = 'aprobando';
    await refreshCache();
    const m = cache.movimientos.find(x => x.id_movimiento === 'MOV-1');
    const x = await rechazarMovimiento(m, { id: adm.telegram_id, nombre: adm.nombre }, 'no va');
    assert.deepStrictEqual([x.r, x.movId, x.rota], ['sin-leer', 'MOV-1', OTRO]);
    assert.strictEqual(await trabaDelMovimiento(m), undefined, 'el boton Rechazar tampoco sabe si esta trabado (undefined: como siempre que no se pudo leer)');
    sim.fallarLectura.add('STOCK');
    assert.strictEqual(await trabaDelMovimiento(m), undefined, 'ni con STOCK sin leer');
    assert.strictEqual(avisoDeRechazo(x, { nombre: 'Rafa' }).admin.texto, `⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de ese producto lo que vi porque ${OTRO}: no rechacé el movimiento <b>MOV-1</b>. ${ARREGLO}.`);
    assert.strictEqual(avisoDeRechazo({ r: 'sin-leer', movId: 'MOV-1' }, { nombre: 'Rafa' }).admin.texto, '⚠️ No pude leer la planilla (Google no contestó): no rechacé el movimiento <b>MOV-1</b>. Probá de nuevo en un rato.', 'sin motivo: lo de siempre');
  }],

  ['TRASLADAR un producto cuando la nota a OTRA operacion falla por su fila rota: se dice el motivo real y que no se trasladó nada (los dos caminos); la confirmacion queda como estaba', async () => {
    const adm = persona('administrador'), u = persona('operador'), op = persona('operador'), o = como(op);
    const datos = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', ubic_actual: 'local', destino: 'galpon' };
    for (const [estado, boton, d] of [['MOV_TRANSF_CONF', 'transf_ok', datos], ['TRANSF2_CONF', 't2_ok', { origen: 'local', destino: 'galpon', numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', rodado: '' }]]) {
      await base([adm, u, op], [sesion(u, 'VRAP_CONF', { ...VR, op: opDe('OP-eeeeeeeeee07') }), rota(u), sesion(op, estado, d)]);
      const antes = JSON.stringify(enPlanilla(u));
      await conConsola(() => o.toca(boton));
      assert.strictEqual(o.texto(), `⚠️ No pude trasladar <b>Bell Casco Sport</b> porque ${OTRO}: un admin tiene que arreglarla en la planilla. No toqué nada.`, estado);
      assert.deepStrictEqual(o.ultimo().reply_markup.inline_keyboard, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
      assert.deepStrictEqual([sim.filas('STOCK')[0].ubicacion, JSON.stringify(enPlanilla(u)), sim.filas('HISTORIAL').length], ['local', antes, 0], estado + ': nada trasladado ni escrito');
    }
  }],

  ['la FOTO de un producto cuando la nota a OTRA operacion falla por su fila rota: se dice el motivo real (no "no está en STOCK, o Google no contestó") y no se guarda nada', async () => {
    const adm = persona('administrador'), u = persona('operador'), op = persona('operador'), o = como(op);
    await base([adm, u, op], [sesion(u, 'VRAP_CONF', { ...VR, op: opDe('OP-eeeeeeeeee08') }), rota(u), sesion(op, 'FOTO_WAIT', { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport' })]);
    const antes = JSON.stringify(enPlanilla(u));
    await conConsola(() => o.manda({ photo: [{ file_id: 'CHICA' }, { file_id: 'GRANDE' }] }));
    assert.strictEqual(o.texto(), `❌ No pude guardar la foto de <b>A01</b> porque ${OTRO}: un admin tiene que arreglarla en la planilla. Probá de nuevo cuando esté arreglada.`);
    assert.deepStrictEqual(o.ultimo().reply_markup.inline_keyboard, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
    assert.deepStrictEqual([sim.filas('STOCK')[0].foto_url || '', JSON.stringify(enPlanilla(u))], ['', antes], 'no se guardo nada');
    // y si lo que falla es LEER STOCK (Google), el texto es el de siempre
    await base([adm, op], [sesion(op, 'FOTO_WAIT', { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport' })]);
    sim.fallarLectura.add('STOCK');
    await conConsola(() => o.manda({ photo: [{ file_id: 'CHICA' }, { file_id: 'GRANDE' }] }));
    assert.strictEqual(o.texto(), '❌ No pude guardar la foto de <b>A01</b> (no está en STOCK, o Google no contestó). Probá de nuevo.');
  }],

  ['con Google que no contesta (la fila se lee bien) el texto es el de siempre: el motivo real solo sale cuando la fila esta ilegible', () => {
    const v = { cantidad: 1 };
    assert.strictEqual(ventaResuelta({ r: 'sin-anotar', v, donde: 'operacion' }, 'A01').texto, '❌ No pude anotar tu decisión en su operación (Google no contestó): no toqué el stock. Tocá 🔄 Revisar venta de nuevo en un rato.');
    assert.strictEqual(ventaResuelta({ r: 'sin-anotar', v, donde: 'renglon', rota: 'X' }, 'A01').texto, `❌ No pude anotar tu decisión en su renglón de VENTAS porque X: no toqué el stock. ${ARREGLO} con 🔄 Revisar venta.`);
    assert.match(ventaResuelta({ r: 'ya-bajo', v, actual: 5, anotada: false }, 'A01').texto, /^⚠️ El stock de <b>A01<\/b> ya estaba bajado \(está en 5\), pero no pude anotarlo \(Google no contestó\): sigue retenida\. El stock no lo toqué/);
  }],
]);
