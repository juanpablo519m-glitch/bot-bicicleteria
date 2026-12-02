'use strict';
// LA OPERACION ANOTADA, parte 9 (ronda 14 de la auditoria del stock, 25/11/2026; revisor nuevo r13, sondas H1-H4, R2, B1 y C1 -sus sondas pasan a ser estas
// pruebas-; decision de raiz del director: "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA". La nota por HORA nunca es prueba, tampoco al retomar):
//  1. la retomada toma "ya bajo" SOLO con stockProbado (la nota del bot confirmada por Google, o la de una lectura que vio su id); sin prueba, A VERIFICAR.
//  2. una retomada que FALLA no suelta el producto (solo si quedo resuelta o nunca intento bajar).
//  3. "Bajar" que bajo el stock sin poder anotarlo: un reinicio no lo pierde; Revisar no vuelve a ofrecer Bajar.
//  4. "🔒 Cerrar" no toca la operacion de quien sigue en USUARIOS, y muestra la venta de ESA operacion.  5. la pregunta dice de quien, tambien ya cerrada.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-9
const { sim, assert, cache, persona, acc, sesion, stockDe, sesionDe, como, conConsola, conAxios, axios, processUpdate } = require('./ayudas');
const { HEADERS, refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { ventaRetenida, ventasRetenidas, olvidarRetenidas } = require('../lib/venta-retenidas');
const { ADMIN_ID } = require('../lib/config');

const T = '20-11-2026 10:00:00', T0 = '20-11-2026 09:00:00', VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: 'OP-ddddddddddd1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const base = (usuarios, extra = {}, stock = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA, ...stock })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const conColumna = async () => { sim.hojas.STOCK[0][HEADERS.STOCK.length] = 'id_operacion'; await refreshCache(); };
const ponerStock = (campo, valor) => { sim.hojas.STOCK[1][HEADERS.STOCK.indexOf(campo) >= 0 ? HEADERS.STOCK.indexOf(campo) : HEADERS.STOCK.length] = valor; };
async function reinicio(envolver = f => f()) {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => envolver(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 })));
  await sim.esperarRed();
}
const enPlanilla = u => JSON.parse((sim.filas('SESIONES').find(s => String(s.telegram_id) === String(u.telegram_id)) || {}).datos || '{}').op;
const textos = id => sim.mensajesA(id).map(m => m.text);
const falla = (re, conCuerpo = false) => { const put = axios.put; return { put: (url, b, ...r) => (re.test(decodeURIComponent(url) + (conCuerpo ? JSON.stringify(b) : '')) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }; };
/** Termino en "Venta a verificar": el producto retenido y a los admins se les aviso. */
const aVerificar = ad => { assert.ok(ventaRetenida('A01'), 'el producto queda retenido'); assert.ok(textos(ad.telegram_id).some(t => /^⚠️ <b>Venta a verificar<\/b>/.test(t)), 'a los admins: Venta a verificar'); };

sim.correr([
  ['H1/H2. la retomada que reconoce su marca POR LA HORA (sin la columna, o con el id vacio) no la da por bajada: Venta a verificar, retenida, sin bajar', async () => {
    for (const columna of [false, true]) {
      const u = persona('operador'), ad = persona('administrador');
      await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] }, { ultima_actualizacion: T });
      if (columna) await conColumna();
      await reinicio();
      aVerificar(ad);
      assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion)], [5, ['Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)']], `columna=${columna}`);
    }
  }],

  ['H3/H4. un stockHecho SIN prueba (anotado por la hora, o el "Sí, ya está" viejo de dos candidatos) y el id de OTRA en la fila: no baja de nuevo; Venta a verificar', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stockHecho: { p: P, antes: 5, queda: 4 } }) })] }, { stock_actual: 4 });
    await conColumna(); ponerStock('id_operacion', 'OP-otra0000000');
    await reinicio();
    aVerificar(ad);
    assert.strictEqual(stockDe('A01'), 4, 'H3: no baja otra vez');
    const u2 = persona('operador');
    await base([u2, ad], { SESIONES: [sesion(u2, 'VRAP_CONF', { ...VR, op: opDe({ ambigua: 'STOCK', preguntada: true }) })] }, { stock_actual: 4 });
    await conColumna(); ponerStock('id_operacion', 'OP-otra0000000');
    await reinicio();
    await conConsola(() => A.toca(`opdec_${u2.telegram_id}_STOCK_si`));
    assert.ok(textos(ad.telegram_id).some(t => /^✅ Anotado: ya estaba\. Termino la venta rápida\. Su stock lo decidís con 🔄 Revisar venta: te muestro el número de ahora\.$/.test(t)));
    aVerificar(ad);
    assert.deepStrictEqual([stockDe('A01'), enPlanilla(u2) && enPlanilla(u2).stockHecho], [4, undefined], 'H4: no baja otra vez ni anota un "ya bajo" sin prueba');
  }],

  ['con la columna y SU id en la fila: eso SI es prueba; la retomada la termina sin preguntar ("ya habia bajado") y el producto queda libre', async () => {
    const u = persona('operador'), ad = persona('administrador'), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] }, { stock_actual: 4 });
    await conColumna(); ponerStock('id_operacion', opDe().id);
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(u).estado, ventaRetenida('A01')], [4, ['Bell Casco Sport'], '', undefined]);
    assert.match(U.texto(), /^✅ <b>Terminé la venta que quedó a medias<\/b>/);
    assert.ok(!textos(ad.telegram_id).some(t => /Venta a verificar/.test(t)), 'a los admins no se les pregunta nada');
  }],

  ['la decision de un admin ("Ya estaba") que no se pudo anotar en su operacion: (ronda 16, (c)) no vive en la memoria; la retomada no la pierde porque no toco nada, y la vez siguiente se pregunta de nuevo', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] }, { stock_actual: 4 });
    await reinicio(f => conAxios(falla(/VENTAS_ACCESORIOS/), f));
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/SESIONES.*verificada/, true), () => A.toca(A.botones().find(x => x.startsWith('vdec_y_')))));
    assert.deepStrictEqual([enPlanilla(u).verificada, Boolean(ventaRetenida('A01')), stockDe('A01')], [undefined, true, 4], 'sin anotar: sigue retenida y el stock sin tocar');
    await U.toca('op_terminar');   // (la retomada: sigue a verificar y la vuelve a retener)
    assert.ok(ventaRetenida('A01'));
    await A.toca('vver_A01');
    assert.deepStrictEqual(A.botones().map(x => x.slice(0, 7)), ['vdec_b_', 'vdec_y_', 'vdec_c_', 'main_me'], 'pregunta de nuevo, con el numero');
    await A.toca(A.botones().find(x => x.startsWith('vdec_y_')));
    assert.match(A.texto(), /^✅ Anotado: ya estaba bajado; no toqué <b>A01<\/b> \(sigue en 4\)\./);
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(u).estado, ventaRetenida('A01')], [4, ['Bell Casco Sport (stock verificado por admin: ya había bajado)'], '', undefined], 'anotada, su operacion terminada y el producto libre');
  }],

  ['R2. la retomada del arranque que no pudo leer STOCK NO suelta el producto: otro no lo vende en el medio', async () => {
    const u = persona('operador'), u2 = persona('operador'), ad = persona('administrador'), U2 = como(u2);
    await base([u, u2, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto' })] });
    const get = axios.get, sinStock = { get: (url, ...r) => (/STOCK!/.test(decodeURIComponent(url)) && state.cacheReady ? Promise.reject(new Error('simulado')) : get(url, ...r)) };
    await reinicio(f => conAxios(sinStock, f));
    assert.deepStrictEqual([sesionDe(u).estado, Boolean(ventaRetenida('A01'))], ['VRAP_CONF', true], 'sigue abierta y retenida');
    await U2.toca('vrap_ok_A01');
    assert.match(U2.texto(), /no se vende/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [5, 0]);
  }],

  ['B1. "Bajar" bajo el stock y Google no confirmo la nota de hecho: el reinicio no lo pierde (la operacion sigue abierta con la decision); Revisar muestra el pedido con el numero de antes (ronda 16: "anotarlo" o "No bajó: bajar ahora")', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await reinicio(f => conAxios(falla(/VENTAS_ACCESORIOS/), f));
    await A.toca('vver_A01');
    const b = A.botones().find(x => x.startsWith('vdec_b_'));
    await conConsola(() => conAxios(falla(/SESIONES.*hecho.{1,3}true/, true), () => A.toca(b)));
    assert.deepStrictEqual([stockDe('A01'), enPlanilla(u).verificada.hecho], [4, false]);
    await reinicio();
    assert.deepStrictEqual([Boolean(enPlanilla(u)), enPlanilla(u).verificada.r, enPlanilla(u).verificada.hecho, ventas().length, Boolean(ventaRetenida('A01'))], [true, 'bajo', false, 0, true], 'la retomada no la cierra ni le borra la decision');
    assert.match(U.texto(), /^⏸️ Tu venta espera que un admin termine de anotar su stock/);
    await A.toca('vver_A01');
    // (ronda 16, (c): el pedido -aca, de su operacion: no tiene renglon- con el numero de antes; "anotarlo" y tambien "No bajó: bajar ahora")
    assert.match(A.texto(), new RegExp(`^⬇️ ${ad.nombre} ya tocó Bajar en esta venta cuando STOCK decía 5: no sé si quedó escrito\\.\\n`));
    assert.match(A.texto(), /📦 STOCK dice AHORA <b>4<\/b>/);
    assert.deepStrictEqual(A.botones().map(x => x.slice(0, 7)), ['vdec_a_', 'vdec_b_', 'vdec_c_', 'main_me'], '(posible (4) del revisor r15: tambien "bajar ahora")');
    await A.toca(A.botones()[0]);
    assert.ok(textos(ad.telegram_id).some(t => t.startsWith('✅ Anotado: bajé <b>A01</b> de 5 a 4 ')), 'anotarlo dice de 5 a 4 (el stock ya estaba en 4: no "de 4 a 3")');
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(u).estado, ventaRetenida('A01')], [4, ['Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)'], '', undefined]);
    // (si el stock NO se escribio -comprobado-: (ronda 16) el pedido QUEDA -con el numero que vio- y Revisar ofrece "No bajó: bajar ahora")
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await reinicio(f => conAxios(falla(/VENTAS_ACCESORIOS/), f));
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/values\/STOCK!/), () => A.toca(A.botones().find(x => x.startsWith('vdec_b_')))));
    assert.deepStrictEqual([stockDe('A01'), enPlanilla(u).verificada.hecho, enPlanilla(u).verificada.n, enPlanilla(u).dudosa], [5, false, 5, true]);
    await A.toca('vver_A01');
    await A.toca(A.botones().find(x => x.startsWith('vdec_b_')));
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01')], [4, undefined]);
  }],

  ['C1. "🔒 Cerrar" (viejo) de alguien que SIGUE en USUARIOS: no se toca; se dice que la termina el', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined }) })] });
    state.cacheReady = true; state.sesionesCargadas = true; await refreshCache();
    for (const cb of [`opcer_${u.telegram_id}`, `opcerc_${u.telegram_id}_OP-ddddddddddd1`]) {
      await A.toca(cb);
      assert.strictEqual(A.texto(), `ℹ️ ${u.nombre} sigue activo en el bot: su operación (la venta rápida) la termina él con ✅ Terminar. No la toco.`);
      assert.deepStrictEqual(A.botones(), ['main_menu']);
    }
    assert.deepStrictEqual([sesionDe(u).estado, Boolean(enPlanilla(u))], ['VRAP_CONF', true]);
    // (el admin de la configuracion: no esta en USUARIOS pero sigue registrado; se lo nombra por su operacion)
    const jefe = { telegram_id: ADMIN_ID };
    await base([u, ad], { SESIONES: [sesion(jefe, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined }) })] });
    state.cacheReady = true; state.sesionesCargadas = true; await refreshCache();
    await A.toca(`opcer_${ADMIN_ID}`);
    assert.strictEqual(A.texto(), 'ℹ️ Rafa sigue activo en el bot: su operación (la venta rápida) la termina él con ✅ Terminar. No la toco.');
    await base([u, ad], { SESIONES: [sesion(jefe, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined, quien: '' }) })] });
    state.cacheReady = true; state.sesionesCargadas = true; await refreshCache();
    await A.toca(`opcer_${ADMIN_ID}`);
    assert.strictEqual(A.texto(), `ℹ️ usuario ${ADMIN_ID} sigue activo en el bot: su operación (la venta rápida) la termina él con ✅ Terminar. No la toco.`);
  }],

  ['4/5. "Cerrar" muestra la venta de ESA operacion (no la primera retenida del producto) y la pregunta dice de quien, tambien con la operacion ya cerrada', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    const otra = { fecha: T0, nombre: 'Beto', descripcion: 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', precio: '15000', forma_pago: 'Efectivo', operador: 'Carla', factura_realizada: '' };
    await base([ad], { VENTAS_ACCESORIOS: [otra], SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await reinicio();
    assert.strictEqual(ventasRetenidas('A01').length, 2);
    await A.toca('vver_A01');
    assert.match(A.texto(), /🧾 La venta: 1 u\. de Carla, del 20-11-2026 09:00:00\./, 'la cerrada (solo su renglon) dice de quien');
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.match(A.texto(), /🧾 La venta: 1 u\. de Rafa, del 20-11-2026 10:00:00\./, 'Cerrar muestra la de ESA operacion');
    await A.toca(A.botones()[0]);
    assert.deepStrictEqual([stockDe('A01'), sesionDe(ido).estado, ventasRetenidas('A01').map(v => v.fecha)], [4, '', [T0]], 'se decidio la de Rafa; la de Carla sigue');
  }],
]);
