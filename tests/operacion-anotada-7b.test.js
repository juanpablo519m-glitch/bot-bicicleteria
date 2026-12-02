'use strict';
// LA OPERACION ANOTADA, parte 7b (ronda 12 de la auditoria del stock, 25/11/2026: "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA"). Los bordes de
// tests/operacion-anotada-7.test.js: quien puede cerrar la de otro, lo que dice "Revisar" de una operacion a verificar, las decisiones de una version anterior,
// lo que ya hizo "Revisar venta" sin poder anotarlo (sobrevive a la retomada) y el admin que vende y queda con dos renglones iguales.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-7b
const { sim, assert, cache, persona, acc, sesion, stockDe, sesionDe, como, conConsola, conAxios, axios, processUpdate, revisaYDecide } = require('./ayudas');
const { refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { ventaRetenida, olvidarRetenidas } = require('../lib/venta-retenidas');

const T = '20-11-2026 10:00:00', VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: 'OP-bbbbbbbbbbb1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const renglon = (descripcion, operador = 'Rafa') => ({ fecha: T, nombre: 'Ana', descripcion, precio: '15000', forma_pago: 'Efectivo', operador, factura_realizada: '' });
async function reinicio() {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}
/** Las escrituras (PUT) a lo que cumpla `re` fallan (las demas van al simulador). */
const falla = re => { const put = axios.put; return { put: (url, b, ...r) => (re.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }; };
const enPlanilla = u => JSON.parse((sim.filas('SESIONES').find(s => String(s.telegram_id) === String(u.telegram_id)) || {}).datos || '{}').op;

sim.correr([
  ['un operador no cierra la operacion de otro (🔒 Cerrar es de los admins) y "🔎 Revisar" de una operacion a verificar dice que la decide un admin con el numero', async () => {
    const ido = persona('operador'), u = persona('operador'), ad = persona('administrador'), U = como(u);
    await base([u, ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined }) }), sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ id: 'OP-bbbbbbbbbbb2', dudosa: true }) })] });
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));
    assert.strictEqual(sesionDe(u).estado, 'VRAP_CONF', 'precondicion: la suya sigue abierta y a verificar');
    await U.toca('op_revisar');
    assert.match(U.texto(), /\n📦 Su stock quedó A VERIFICAR: lo decide un admin con 🔄 Revisar venta, mirando el número de ahora \(no se descuenta dos veces\)\.\n/);
    await U.toca(`opcer_${ido.telegram_id}`);   // (lo suyo primero: la termina)
    await U.toca(`opcer_${ido.telegram_id}`);
    assert.strictEqual(U.texto(), 'Sin permiso.');
    assert.strictEqual(sesionDe(ido).estado, 'VRAP_CONF', 'la del otro sigue');
  }],

  ['las decisiones de una version anterior: "cambio" queda «revisar a mano»; la decidida sin op.stock (con sus datos) no retiene su renglon marcado; la decidida con su renglon ya escrito sin marca se cierra sin tocarlo', async () => {
    const u = persona('operador'), ad = persona('administrador');
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true, verificada: { r: 'cambio', por: 'Juan' } }) })] });
    await reinicio();
    assert.deepStrictEqual([ventas().map(f => f.descripcion), sesionDe(u).estado, stockDe('A01')], [['Bell Casco Sport (stock verificado por admin: revisar a mano)'], '', 5]);
    // (decidida con verificada.p y sin op.stock; su renglon marcado -sin la columna- es de ella: no retiene, y al terminarla pasa a «verificado»)
    await base([u, ad], { VENTAS_ACCESORIOS: [renglon('Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', u.nombre)], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined, dudosa: true, verificada: { r: 'ya-bajo', por: 'Juan', hecho: true, p: P, antes: 5, queda: 4 } }) })] });
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));
    assert.deepStrictEqual([ventaRetenida('A01'), sesionDe(u).estado], [undefined, 'VRAP_CONF'], 'no la retiene; sigue abierta (su renglon no se pudo cambiar)');
    await como(u).toca('op_terminar');
    assert.deepStrictEqual([ventas().map(f => f.descripcion), sesionDe(u).estado, stockDe('A01')], [['Bell Casco Sport (stock verificado por admin: ya había bajado)'], '', 5]);
    // (decidida y su renglon ya estaba, sin marca: no se escribe otro ni se toca)
    await base([u, ad], { VENTAS_ACCESORIOS: [renglon('Bell Casco Sport', u.nombre)], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ verificada: { r: 'bajo', por: 'Juan', hecho: true, p: P, antes: 5, queda: 4 } }) })] });
    await reinicio();
    assert.deepStrictEqual([ventas().map(f => f.descripcion), sesionDe(u).estado], [['Bell Casco Sport'], '']);
  }],

  ['(3) "Revisar venta" bajo el stock y no pudo anotarlo en su operacion; la retomada no le borra lo hecho ni la cierra (ronda 14): la vez siguiente (ronda 16) muestra su pedido y "anotarlo" no baja de nuevo', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));
    let notas = 0;
    const put = axios.put, segunda = { put: (url, b, ...r) => (/SESIONES/.test(decodeURIComponent(url)) && JSON.stringify(b).includes('verificada') && ++notas === 2 ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) };
    await conConsola(() => conAxios(segunda, () => revisaYDecide(A, 'A01', 'b')));
    assert.deepStrictEqual([stockDe('A01'), enPlanilla(u).verificada.hecho, Boolean(ventaRetenida('A01'))], [4, false, true]);
    // (ronda 14, sonda B1 del revisor r13: la retomada no cierra como dudosa una decision pendiente -se perdia en un reinicio-: la operacion sigue abierta con su
    // "Bajar" anotado, no escribe su renglon y espera que el admin termine de anotarlo)
    await U.toca('op_terminar');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado, enPlanilla(u).verificada.hecho, Boolean(ventaRetenida('A01'))], [4, 0, 'VRAP_CONF', false, true]);
    assert.strictEqual(U.texto(), '⏸️ Tu venta espera que un admin termine de anotar su stock (ya tocó ⬇️ Bajar). Queda como operación sin terminar: NO la cargues de nuevo.');
    // (ronda 16, (c): lo hecho no vive en la memoria: Revisar lee el pedido de su operacion y el admin, con el numero a la vista, lo anota)
    await A.toca('vver_A01');
    await A.toca(A.botones().find(x => x.startsWith('vdec_a_')));
    assert.match(A.texto(), /^✅ Anotado: bajé <b>A01<\/b> de 5 a 4/);
    await U.toca('op_terminar');
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(u).estado, ventaRetenida('A01')], [4, ['Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)'], '', undefined]);
  }],

  ['el admin que vende y queda con DOS renglones iguales en VENTAS: la pregunta le llega a el, con sus botones', async () => {
    const ad = persona('administrador'), A = como(ad);
    const abierta = { ...VR, op: opDe({ stockHecho: { p: P, antes: 5, queda: 4 } }) };
    await base([ad], { VENTAS_ACCESORIOS: [renglon('Bell Casco Sport', ad.nombre), renglon('Bell Casco Sport', ad.nombre)], SESIONES: [sesion(ad, 'VRAP_CONF', abierta)] });
    await A.toca('op_terminar');
    const pregunta = sim.mensajesA(ad.telegram_id).find(m => /^⏸️ Quedó esperando/.test(m.text));
    assert.match(pregunta.text, / Decime vos:$/);
    assert.deepStrictEqual(sim.botonesDe(pregunta), [`opdec_${ad.telegram_id}_VENTAS_ACCESORIOS_si`, `opdec_${ad.telegram_id}_VENTAS_ACCESORIOS_no`, 'main_menu']);
  }],
]);
