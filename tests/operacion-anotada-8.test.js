'use strict';
// LA OPERACION ANOTADA, parte 8 (ronda 12 de la auditoria del stock, 25/11/2026: las dudas del implementador, decididas por el director con la misma raiz
// "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA"):
//  (1) "🔒 Cerrar" la venta de un ex empleado NO la termina sola ni baja stock: le muestra al admin LA MISMA pregunta de "Revisar venta" (producto, venta, stock
//      leido recien, Bajar / Ya estaba bajado / Cerrar sin tocar, con huella). Una operacion que no toca el stock se cierra con "Cerrar sin tocar" (no se escribe
//      nada) y el aviso lo dice. Solo la que ya tiene su stock resuelto (lo decidio un admin, o esta probado) se termina, sin tocar el stock.
//  (2) La nota "el stock bajo" que sale de reconocer la marca POR LA HORA no es prueba: vale solo el id_operacion en la fila, o la nota que escribio el propio bot
//      al bajar el stock, confirmada por Google. Lo demas va a la pregunta.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-8
const { sim, assert, cache, persona, acc, sesion, stockDe, sesionDe, como, conConsola, conAxios, axios, processUpdate, revisaYDecide } = require('./ayudas');
const { HEADERS, refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { ventaRetenida, olvidarRetenidas } = require('../lib/venta-retenidas');
const { reservar } = require('../lib/operacion');

const T = '20-11-2026 10:00:00', VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: 'OP-ccccccccccc1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const ponerStock = (campo, valor) => { sim.hojas.STOCK[1][HEADERS.STOCK.indexOf(campo) >= 0 ? HEADERS.STOCK.indexOf(campo) : HEADERS.STOCK.length] = valor; };
async function reinicio() {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}
const enPlanilla = u => JSON.parse((sim.filas('SESIONES').find(s => String(s.telegram_id) === String(u.telegram_id)) || {}).datos || '{}').op;
const falla = re => { const put = axios.put; return { put: (url, b, ...r) => (re.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }; };
const aviso = id => sim.mensajesA(id).map(m => m.text).filter(t => /ya no está en USUARIOS/.test(t)).slice(-1)[0];
const QUE = '⚠️ Me reinicié y la venta rápida de Rafa quedó sin terminar, pero ya no está en USUARIOS: no se la retomo ni le escribo.';

sim.correr([
  ['(1) 🔒 Cerrar la venta de un ex empleado con el stock a decidir: le muestra la MISMA pregunta de Revisar (no la termina ni baja); el admin decide y recien ahi se cierra', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await reinicio();
    assert.strictEqual(aviso(ad.telegram_id), `${QUE} <b>A01</b> queda retenido hasta que un admin decida su stock: tocá 🔄 Revisar venta o 🔒 Cerrar y te muestro el número de ahora (decidís vos).`);
    assert.deepStrictEqual(A.botones(), ['vver_A01', `opcer_${ido.telegram_id}`, 'main_menu']);
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.match(A.texto(), /^❓ <b>Venta a verificar<\/b>: <b>Bell Casco Sport<\/b> \(A01\)\n🧾 La venta: 1 u\. de Rafa, del 20-11-2026 10:00:00\. .*\n📦 STOCK dice AHORA <b>5<\/b> \(lo acabo de leer\)\.\n/);
    assert.deepStrictEqual(A.botones().map(b => b.slice(0, 7)), ['vdec_b_', 'vdec_y_', 'vdec_c_', 'main_me']);
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(ido).estado], [5, 0, 'VRAP_CONF'], 'mostrar no toca nada');
    await A.toca(A.botones()[0]);
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => [f.descripcion, f.operador]), sesionDe(ido).estado, ventaRetenida('A01')], [4, [['Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', 'Rafa']], '', undefined]);
    // (si no quedo retenida -una version anterior la solto-, Cerrar la vuelve a retener para preguntar)
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await reinicio();
    olvidarRetenidas();
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.match(A.texto(), /^❓ <b>Venta a verificar<\/b>/);
    assert.ok(ventaRetenida('A01'));
  }],

  ['(1) una operacion que NO toco el stock: el aviso lo dice; Cerrar la muestra y "Cerrar sin tocar" la cierra sin escribir nada (ni vender)', async () => {
    const ido = persona('operador'), ad = persona('administrador'), op = persona('operador'), A = como(ad);
    await base([ad, op], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined }) })] });
    await reinicio();
    assert.strictEqual(aviso(ad.telegram_id), `${QUE} No tocó el stock. Con 🔒 Cerrar te la muestro y la cerrás sin tocar nada.`);
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.strictEqual(A.texto(), '🔒 <b>la venta rápida</b> de Rafa (empezó 20-11-2026 10:00:00) no tocó el stock. Si la cierro, no escribo nada en la planilla: lo que haya quedado escrito queda como está (revisalo a mano si hace falta).');
    assert.deepStrictEqual(A.botones(), [`opcerc_${ido.telegram_id}_OP-ccccccccccc1`, 'main_menu']);
    await como(op).toca(`opcerc_${ido.telegram_id}_OP-ccccccccccc1`);
    assert.strictEqual(como(op).texto(), 'Sin permiso.');
    await conConsola(() => conAxios(falla(/SESIONES/), () => A.toca(`opcerc_${ido.telegram_id}_OP-ccccccccccc1`)));
    assert.strictEqual(A.texto(), '❌ No pude cerrarla (Google no contestó): tocá 🔒 Cerrar de nuevo en un rato.');
    assert.deepStrictEqual(A.botones(), [`opcer_${ido.telegram_id}`, 'main_menu']);
    const soltar = reservar(ido.telegram_id, 'otra cosa');
    await A.toca(`opcerc_${ido.telegram_id}_OP-ccccccccccc1`);
    assert.strictEqual(A.texto(), '⏳ Esa operación se está haciendo ahora mismo: probá de nuevo en un momento.');
    soltar();
    await A.toca(`opcerc_${ido.telegram_id}_OP-otra00000000`);
    assert.strictEqual(A.texto(), 'ℹ️ Esa operación ya no está abierta (ya se cerró).');
    await A.toca(`opcerc_${ido.telegram_id}_OP-ccccccccccc1`);
    assert.strictEqual(A.texto(), '✅ Cerré la venta rápida de Rafa sin tocar nada de la planilla.');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(ido).estado, enPlanilla(ido)], [5, 0, '', undefined]);
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.strictEqual(A.texto(), 'ℹ️ Esa operación ya no está abierta (ya se cerró).');
    // (una de antes de anotar su nombre: se la nombra por su id de Telegram)
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined, quien: undefined }) })] });
    await reinicio();
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.match(A.texto(), new RegExp(`^🔒 <b>la venta rápida</b> de usuario ${ido.telegram_id} \\(empezó `));
  }],

  ['(1) la de un ex empleado con el stock YA resuelto (lo decidio un admin, o el bot anoto que bajo, confirmado por Google): Cerrar la termina sin tocar el stock', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    for (const [extra, razon, renglon] of [
      [{ dudosa: true, verificada: { r: 'ya-bajo', por: 'Juan', hecho: true, p: P, antes: 5, queda: 4 } }, 'lo decidió un admin', 'Bell Casco Sport (stock verificado por admin: ya había bajado)'],
      [{ stockHecho: { p: P, antes: 5, queda: 4, por: 'google' } }, 'ya bajó: lo prueba su id o lo anotó el bot al bajarlo', 'Bell Casco Sport']]) {
      await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe(extra) })] });
      ponerStock('stock_actual', 4);
      await reinicio();
      assert.strictEqual(aviso(ad.telegram_id), `${QUE} Su stock ya está resuelto (${razon}): falta terminarla. Tocá 🔒 Cerrar y la termino anotando lo que falta, sin tocar el stock.`);
      assert.deepStrictEqual([A.botones(), ventaRetenida('A01')], [[`opcer_${ido.telegram_id}`, 'main_menu'], undefined]);
      await A.toca(`opcer_${ido.telegram_id}`);
      assert.ok(sim.mensajesA(ad.telegram_id).some(m => m.text === `🔒 Su stock ya está resuelto (${razon}): termino la venta rápida de Rafa anotando lo que falta, sin tocar el stock.`));
      assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(ido).estado], [4, [renglon], '']);
    }
  }],

  ['(2) "el stock bajo" anotado por reconocer la marca POR LA HORA no es prueba: el ex empleado queda retenido y Cerrar / Revisar PREGUNTA con el numero', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ stockHecho: { p: P, antes: 5, queda: 4 } }) })] });
    ponerStock('stock_actual', 4);
    await reinicio();
    assert.match(aviso(ad.telegram_id), /queda retenido hasta que un admin decida su stock/);
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.match(A.texto(), /^❓ <b>Venta a verificar<\/b>.*\n.*\n📦 STOCK dice AHORA <b>4<\/b>/);
    // (la de alguien que esta: su marca -por la hora- en la fila; otra lectura le anota stockHecho sin prueba; Revisar pregunta igual)
    const u = persona('operador'), U = como(u);
    await base([u, ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe() })] });
    ponerStock('stock_actual', 4); ponerStock('ultima_actualizacion', T);
    await reinicio();
    await U.toca('vrap_A01'); await U.dice('Beto, Efectivo'); await U.toca('vrap_ok_A01');   // (lee la fila: le anota a la de Rafa que bajo, por la hora)
    assert.deepStrictEqual([Boolean(enPlanilla(ido).stockHecho), enPlanilla(ido).stockHecho.por], [true, undefined]);
    assert.match(await revisaYDecide(A, 'A01', 'y'), /^❓ <b>Venta a verificar<\/b>/, 'no es prueba: pregunta');
  }],

  ['(2) lo que SI es prueba: la nota que escribe el bot al bajar el stock (Google la confirmo) y la que anota otra lectura que vio SU id en la fila', async () => {
    const u = persona('operador'), ido = persona('operador'), otro = persona('operador'), ad = persona('administrador'), U = como(u), O = como(otro), A = como(ad);
    await base([u, ad]);
    await U.toca('vrap_A01'); await U.dice('Ana, Efectivo');
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => U.toca('vrap_ok_A01')));   // (bajo; el renglon no quedo: sigue abierta)
    assert.deepStrictEqual([stockDe('A01'), enPlanilla(u).stockHecho.por], [4, 'google']);
    // (con la columna: la de un ex empleado tiene su id en la fila; otra venta lee la fila -le anota que bajo, por el id- y queda frenada; alguien cambia el id a mano)
    await base([otro, ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe() })] });
    sim.hojas.STOCK[0][HEADERS.STOCK.length] = 'id_operacion'; await refreshCache();
    ponerStock('stock_actual', 4); ponerStock('id_operacion', 'OP-ccccccccccc1');
    await reinicio();
    assert.ok(ventaRetenida('A01'), 'precondicion: retenida');
    await O.toca('vrap_A01'); await O.dice('Beto, Efectivo'); await O.toca('vrap_ok_A01');
    assert.deepStrictEqual([enPlanilla(ido).stockHecho.por, stockDe('A01')], ['id', 4]);
    ponerStock('id_operacion', 'OP-amano0000000');
    await A.toca('vver_A01');
    assert.match(sim.mensajesA(ad.telegram_id).map(m => m.text).find(t => /^✅ Verificado/.test(t)), /^✅ Verificado: su operación ya tenía anotado que el stock de <b>A01<\/b> bajó \(STOCK dice 4\)/);
  }],
]);
