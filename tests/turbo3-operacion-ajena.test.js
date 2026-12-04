'use strict';
// lib/operacion-ajena.js ("🔒 Cerrar" la operacion de alguien que ya no esta en USUARIOS): LOS MUTANTES QUE SE ESCAPABAN (tema turbo-botnode-3, 04/12/2026; 86,1 % -> la
// meta es 95 %). Planilla y Telegram de mentira; todo inventado. Se prueba lo que el admin ve y lo que queda en la planilla:
//  - los botones con su texto exacto ("🏠 Menú", "✖️ Cerrar sin tocar") y lo que se dice mientras se cierra (la operacion queda "en curso": "el cierre de esta operacion");
//  - la pregunta de "Revisar venta" sale de la venta que YA estaba retenida (no se retiene de nuevo y se pisa) y, si solo estaba retenida la de OTRA operacion del mismo
//    producto, se retiene la de esta;
//  - "Cerrar sin tocar" suelta lo que el arranque le retenia a esa operacion;
//  - el boton "opcerc_<uid>_<id>" se entiende solo entero (ni con algo antes ni con algo despues);
//  - el inactivo que sigue en USUARIOS: con "opcerc" se cierra sin tocar (el texto del inactivo es solo del "opcer"); el activo, que la termina el.
// Vivos EQUIVALENTES (explicados): el 'TRUE' de `{ activo: 'TRUE', ...u }`, en sus dos lugares (renglones 64 y 68). Solo vale cuando la fila de USUARIOS NO trae la
// casilla "activo", y sin casilla el usuario cuenta como activo con o sin ese valor (lib/utils.js estaActivo mira `String(u?.activo ?? '')`: vacio no es "no"), asi que
// poner "" en su lugar da el mismo resultado. (Sacar todo el objeto, en cambio, si cambia lo que se hace con un inactivo: lo prueba el ultimo caso, con "opcerc".)
// Correr desde bot-node:  node tests/correr.js turbo3-operacion-ajena
const { sim, assert, cache, persona, acc, sesion, sesionDe, como, conConsola, conAxios, axios } = require('./ayudas');
const { retenerVenta, ventaRetenida, ventasRetenidas } = require('../lib/venta-retenidas');
const { enCurso } = require('../lib/operacion');
const { atenderCerrar } = require('../lib/operacion-ajena');

const T = '20-11-2026 10:00:00', VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const ID = 'OP-ccccccccccc1';
const opDe = (extra = {}) => ({ id: ID, estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const teclado = quien => { const m = sim.ultimo(quien.id); return m && m.reply_markup ? m.reply_markup.inline_keyboard.map(f => f.map(b => `${b.text}|${b.callback_data}`)) : []; };
const MENU = ['🏠 Menú|main_menu'];
/** La venta retenida de esa operacion (lo que el arranque guarda al retener lo que habia abierto). */
const retenida = (extra = {}) => ({ ts: T, fecha: T, op: ID, cantidad: 1, antes: 5, queda: 4, hoja: 'VENTAS_ACCESORIOS', quien: 'Rafa', abierta: true, ...extra });

sim.correr([
  ['"🔒 Cerrar" de una operacion que ya no esta: "ya se cerro" con el boton "🏠 Menú" (su texto exacto)', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad]);
    await A.toca('opcer_999999');
    assert.strictEqual(A.texto(), 'ℹ️ Esa operación ya no está abierta (ya se cerró).');
    assert.deepStrictEqual(teclado(A), [MENU]);
  }],

  ['una operacion que NO toco el stock: la pregunta lleva "✖️ Cerrar sin tocar" (su texto exacto) y el menu', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined }) })] });
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.match(A.texto(), /^🔒 <b>la venta rápida<\/b> de Rafa \(empezó 20-11-2026 10:00:00\) no tocó el stock\./);
    assert.deepStrictEqual(teclado(A), [[`✖️ Cerrar sin tocar|opcerc_${ido.telegram_id}_${ID}`], MENU]);
  }],

  ['"Cerrar sin tocar": mientras cierra, su operacion esta "en curso" con ese texto; al terminar, el aviso con el menu', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined }) })] });
    const visto = [], put = axios.put;
    await conAxios({ put: (u, b, o) => { if (decodeURIComponent(u).includes('/values/SESIONES!')) visto.push((enCurso(ido.telegram_id) || {}).que); return put(u, b, o); } }, () => A.toca(`opcerc_${ido.telegram_id}_${ID}`));
    assert.ok(visto.length > 0, 'escribio la sesion');
    assert.deepStrictEqual([...new Set(visto)], ['el cierre de esta operación (lo está haciendo un admin)']);
    assert.strictEqual(enCurso(ido.telegram_id), null, 'y la suelta al terminar');
    assert.strictEqual(A.texto(), '✅ Cerré la venta rápida de Rafa sin tocar nada de la planilla.');
    assert.deepStrictEqual(teclado(A), [MENU]);
  }],

  ['"Cerrar sin tocar" suelta lo que el arranque le retenia a esa operacion (el producto vuelve a poder venderse)', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe() })] });
    retenerVenta('A01', retenida());
    retenerVenta('A01', retenida({ op: 'OP-otra00000000', fecha: '20-11-2026 10:05:00' }));   // (la de otra operacion queda)
    assert.strictEqual(ventasRetenidas('A01').length, 2);
    await A.toca(`opcerc_${ido.telegram_id}_${ID}`);
    assert.strictEqual(A.texto(), '✅ Cerré la venta rápida de Rafa sin tocar nada de la planilla.');
    assert.deepStrictEqual(ventasRetenidas('A01').map(v => v.op), ['OP-otra00000000'], 'solo se solto la suya');
  }],

  ['Cerrar la venta de un ex empleado cuyo producto YA estaba retenido: se pregunta con lo retenido, no se retiene de nuevo encima', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe() })] });
    retenerVenta('A01', retenida({ antes: 9, queda: 8 }));   // (lo que el arranque retuvo; la operacion dice 5 -> 4)
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.match(A.texto(), /^❓ <b>Venta a verificar<\/b>: <b>Bell Casco Sport<\/b> \(A01\)\n🧾 La venta: 1 u\. de Rafa, del 20-11-2026 10:00:00\. Cuando se vendió, STOCK decía 9 y tenía que quedar en 8\./);
    assert.strictEqual(ventasRetenidas('A01').length, 1);
    assert.strictEqual(ventaRetenida('A01').antes, 9, 'la retenida sigue como estaba');
  }],

  ['Cerrar la venta de un ex empleado cuando solo esta retenida la de OTRA operacion del mismo producto: se retiene la suya y se pregunta por ella', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe() })] });
    retenerVenta('A01', retenida({ op: 'OP-otra00000000', fecha: '20-11-2026 10:05:00', quien: 'Beto', antes: 9, queda: 8 }));
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.match(A.texto(), /^❓ <b>Venta a verificar<\/b>: <b>Bell Casco Sport<\/b> \(A01\)\n🧾 La venta: 1 u\. de Rafa, del 20-11-2026 10:00:00\. Cuando se vendió, STOCK decía 5 y tenía que quedar en 4\./);
    assert.deepStrictEqual(ventasRetenidas('A01').map(v => v.op).sort(), [ID, 'OP-otra00000000'].sort(), 'quedan las dos');
  }],

  ['el boton "opcerc_<uid>_<id>" se entiende solo entero: con algo antes o algo despues (un renglon mas) no cierra nada', async () => {
    const ido = persona('operador'), ad = persona('administrador');
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined }) })] });
    const abierta = () => (JSON.parse(sesionDe(ido).datos).op || {}).id;
    const cerrar = cb => atenderCerrar(cb, 'Admin');
    assert.strictEqual((await cerrar(`x${'opcerc_'}${ido.telegram_id}_${ID}`)).texto, 'ℹ️ Esa operación ya no está abierta (ya se cerró).', 'con algo antes');
    assert.strictEqual(abierta(), ID);
    assert.strictEqual((await cerrar(`opcerc_${ido.telegram_id}_${ID}\nsobra`)).texto, 'ℹ️ Esa operación ya no está abierta (ya se cerró).', 'con algo despues');
    assert.strictEqual(abierta(), ID);
    assert.strictEqual((await cerrar(`opcerc_${ido.telegram_id}_${ID}`)).texto, '✅ Cerré la venta rápida de Rafa sin tocar nada de la planilla.');
    assert.strictEqual(abierta(), undefined);
  }],

  ['el INACTIVO que sigue en USUARIOS: "opcerc" (Cerrar sin tocar) la cierra; "opcer" lo dice primero; el ACTIVO la termina el (no se toca)', async () => {
    const inactivo = persona('operador', { activo: 'FALSE' }), activo = persona('operador'), ad = persona('administrador'), A = como(ad);
    const sinStock = op => sesion(op.u, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined, id: op.id }) });
    await base([ad, inactivo, activo], { SESIONES: [sinStock({ u: inactivo, id: 'OP-inactivo0001' }), sinStock({ u: activo, id: 'OP-activo000001' })] });
    // el inactivo: con el boton "Cerrar sin tocar" se cierra (no se le dice que "esta inactivo": eso es del primer toque)
    await conConsola(() => A.toca(`opcer_${inactivo.telegram_id}`));
    assert.match(A.texto(), new RegExp(`^ℹ️ ${inactivo.nombre} está inactivo: no puede terminar su operación \\(la venta rápida\\)\\.\\n🔒 <b>la venta rápida</b> de Rafa`));
    await A.toca(`opcerc_${inactivo.telegram_id}_OP-inactivo0001`);
    assert.strictEqual(A.texto(), '✅ Cerré la venta rápida de Rafa sin tocar nada de la planilla.');
    assert.strictEqual(sesionDe(inactivo).estado, '');
    // el activo: la termina el
    await A.toca(`opcer_${activo.telegram_id}`);
    assert.strictEqual(A.texto(), `ℹ️ ${activo.nombre} sigue activo en el bot: su operación (la venta rápida) la termina él con ✅ Terminar. No la toco.`);
    assert.deepStrictEqual(teclado(A), [MENU]);
    await A.toca(`opcerc_${activo.telegram_id}_OP-activo000001`);
    assert.strictEqual(A.texto(), `ℹ️ ${activo.nombre} sigue activo en el bot: su operación (la venta rápida) la termina él con ✅ Terminar. No la toco.`);
    assert.strictEqual(sesionDe(activo).estado, 'VRAP_CONF', 'no se toco');
  }],
]);
