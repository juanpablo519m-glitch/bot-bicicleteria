'use strict';
// LA OPERACION ANOTADA, parte 5 (ronda 10 de la auditoria del stock, 25/11/2026; revisor nuevo r9, sondas R1, R1b, Q1, Q2 y S1; decision del director:
// "LO QUE GOOGLE NO CONFIRMO NO ESTA HECHO, Y UNA VENTA RETOMADA NUNCA BAJA STOCK SIN PRUEBA"):
//  - una escritura de la sesion que Google no confirma no queda en el cache (la operacion sigue ABIERTA y se le avisa); quien lee la fila de STOCK la sigue viendo.
//  - retomar una venta que ya intento bajar el stock: baja SOLO si se prueba que no bajo (el stock sigue en "antes", o otra lectura vio que su marca no estaba);
//    si no, queda A VERIFICAR para un admin (nunca baja a ciegas).
//  - el arranque espera tambien a USUARIOS; retomar es del sistema (un usuario inactivo no la traba); "Revisar venta" resuelve siempre.
//  - un producto puede tener VARIAS retenidas (la dudosa no la pisa ni la suelta otra operacion).
//  - cada escritura de una operacion parte de la sesion como esta AHORA (una foto vieja no le borra lo que otro anoto).
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-5
const { sim, assert, cache, persona, acc, sesion, stockDe, datosDe, sesionDe, como, conConsola, conAxios, axios, processUpdate, revisaYDecide } = require('./ayudas');
const { HEADERS, refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { ventaRetenida, ventasRetenidas, olvidarRetenidas } = require('../lib/venta-retenidas');
const { productoReal } = require('../lib/stock-movimientos');
const { PROCESO, soltarLasMias } = require('../lib/dueno');
const { guardarSesion } = require('../lib/sesiones');
const { horaParaEscribir } = require('../lib/marca');
const { now } = require('../lib/utils');
const { ADMIN_ID } = require('../lib/config');

const T = '20-11-2026 10:00:00';
const VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: 'OP-aaaaaaaaaaa1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
/** Un reinicio de verdad: memoria en blanco y el arranque con el refreshCache real. fallar: hojas cuya proxima lectura falla. */
async function reinicio(fallar = []) {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  for (const h of fallar) sim.fallarLectura.add(h);
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}
/** SESIONES no confirma (ni escribe) el stockHecho ni el cierre (estado vacio). */
const sesionesQueFallan = () => {
  const put = axios.put;
  return { put: (url, body, ...r) => (/SESIONES/.test(decodeURIComponent(url)) && (JSON.stringify(body).includes('stockHecho') || body.values[0][1] === '') ? Promise.reject(new Error('simulado: Google no contesto')) : put(url, body, ...r)) };
};
const enPlanilla = u => JSON.parse(sim.filas('SESIONES').find(s => String(s.telegram_id) === String(u.telegram_id)).datos || '{}').op;

sim.correr([
  // ── 1. LO QUE GOOGLE NO CONFIRMO NO ESTA HECHO ─────────────────────────────────────────────────────────────────────────────────────────────
  ...[false, true].map(columna => [`R1${columna ? 'b (con la columna id_operacion)' : ''}. la venta bajo el stock pero Google no confirmo ni su stockHecho ni el cierre: sigue ABIERTA (se le avisa); otra venta del mismo producto le anota que ya bajo; tras un reinicio no baja de nuevo`, async () => {
    const u = persona('operador'), otro = persona('operador'), U = como(u), O = como(otro);
    await base([u, otro]);
    if (columna) { for (const h of ['STOCK', 'VENTAS_ACCESORIOS']) sim.hojas[h][0][HEADERS[h].length] = 'id_operacion'; await refreshCache(); }
    await U.toca('vrap_A01'); await U.dice('Ana, Efectivo');
    await conConsola(() => conAxios(sesionesQueFallan(), () => U.toca('vrap_ok_A01')));
    assert.match(U.recibidos().slice(-2)[0].text, /^✅ <b>Venta rápida registrada/);
    assert.match(U.texto(), /^⚠️ Google no confirmó que cerré la venta rápida/, 'se le avisa');
    assert.deepStrictEqual([stockDe('A01'), Boolean(datosDe(u).op), Boolean(datosDe(u).op.stockHecho)], [4, true, false], 'el cache dice lo que dice la planilla: abierta, sin stockHecho');
    await O.toca('vrap_A01'); await O.dice('Beto, Efectivo'); await O.toca('vrap_ok_A01');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, Boolean(enPlanilla(u).stockHecho)], [3, 2, true], 'la venta de Beto leyo la marca de Ana y se la anoto');
    await reinicio();
    // (ronda 14, sonda H2 del revisor r13: sin la columna, la venta de Beto reconocio la marca de Ana por la HORA -no es prueba-: retomada, queda A VERIFICAR
    // -retenida, sin bajar de nuevo- y la decide un admin; con la columna la vio por SU id: prueba, terminada y libre)
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado, Boolean(ventaRetenida('A01'))], [3, 2, '', !columna], 'dos ventas, el stock baja dos');
  }]),

  ['UNA VENTA RETOMADA NUNCA BAJA SIN PRUEBA: con su intento anotado, sin su marca y el stock que ya no es el de antes (nadie le aviso) -> A VERIFICAR; un admin la resuelve', async () => {
    const u = persona('operador'), ad = persona('administrador'), otro = persona('operador'), A = como(ad), O = como(otro);
    await base([u, ad, otro], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    sim.hojas.STOCK[1][HEADERS.STOCK.indexOf('stock_actual')] = 3;   // (otra cosa lo cambio sin que nadie le avisara: no se sabe si la de Ana bajo)
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado], [3, 1, ''], 'no bajo: anoto la venta marcada');
    assert.match(ventas()[0].descripcion, /\(⚠️ verificar stock: A01, 1 de 5 a 4\)$/);
    assert.deepStrictEqual([Boolean(ventaRetenida('A01').abierta), ventaRetenida('A01').op], [false, 'OP-aaaaaaaaaaa1'], 'a verificar');
    await O.toca('vrap_A01'); await O.dice('Beto, Efectivo'); await O.toca('vrap_ok_A01');
    assert.match(O.texto(), /no se vende/);
    // (ronda 12: Revisar no decide; le muestra el 3 al admin, que la cierra sin tocar)
    assert.match(await revisaYDecide(A, 'A01', 'c'), /📦 STOCK dice AHORA <b>3<\/b>/, 'el admin la ve con el numero de ahora');
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01')], [3, undefined]);
  }],

  // (ronda 11, (A) del director, sondas V1/W1 del revisor r10: "el stock sigue en antes" y "pisada" YA NO SON PRUEBA -un +1 aprobado en el medio iguala el
  // stock-: sin la columna id_operacion, la retomada queda A VERIFICAR; la unica prueba es el id de OTRA operacion en la fila -operacion-anotada-6-)
  ['ya no son prueba de que NO bajo: el stock en "antes" (5) ni "pisada" -> A VERIFICAR (no baja sola)', async () => {
    const u = persona('operador');
    await base([u], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, ventas()[0].descripcion, Boolean(ventaRetenida('A01'))], [5, 1, 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', true]);
    await base([u], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stock: { ...opDe().stock, pisada: true } }) })] });
    sim.hojas.STOCK[1][HEADERS.STOCK.indexOf('stock_actual')] = 4;   // (la otra venta que leyo la fila sin su marca)
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, Boolean(ventaRetenida('A01'))], [4, 1, true]);
  }],

  // ── 2. NADIE LA TRABA ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['Q1. USUARIOS no se pudo leer al arrancar: el arranque ESPERA (como con SESIONES) y despues la retoma; el producto queda libre', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await reinicio(['USUARIOS']);
    // (ronda 11, (A): retomada -no trabada-; sin la columna nada prueba que no bajo, asi que queda A VERIFICAR para un admin -no "abierta" para siempre-)
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado, ventaRetenida('A01').abierta], [5, 1, '', undefined]);
    assert.ok(!sim.mensajesA(u.telegram_id).some(m => /No estás registrado/.test(m.text)));
    assert.strictEqual(sim.mensajesA(ADMIN_ID).filter(m => /no puedo leer SESIONES o USUARIOS/.test(m.text)).length, 1, 'al admin de la configuracion (sin USUARIOS no sabe quienes son los otros), una vez');
    assert.ok(A);
  }],

  ['Q2. el de la operacion quedo INACTIVO: retomarla es del sistema (no pasa por el filtro de usuario); el producto queda libre', async () => {
    const u = persona('operador', { activo: 'FALSE' }), U = como(u);
    await base([u], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado, ventaRetenida('A01').abierta], [5, 1, '', undefined], 'retomada; a verificar (ronda 11, (A))');
    await U.toca('main_menu');
    assert.strictEqual(U.texto(), 'Tu cuenta está inactiva.', 'el, tocando, sigue sin entrar');
  }],

  ['"Revisar venta" resuelve SIEMPRE, tambien lo retenido para una operacion abierta que nadie retoma (el usuario ya no esta en USUARIOS): la baja con SU marca y (ronda 11, (B)) la cierra; si un dia vuelve, no hay nada que retomar', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await reinicio();
    assert.strictEqual(ventaRetenida('A01').abierta, true, 'precondicion: retenida y sin retomar');
    await revisaYDecide(A, 'A01', 'b');   // (ronda 12: pregunta con el stock de ahora y el admin decide)
    assert.match(A.recibidos().map(m => m.text).find(t => /Anotado/.test(t)), /^✅ Anotado: bajé <b>A01<\/b> de 5 a 4/);
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01'), ventas().length, sesionDe(u).estado], [4, undefined, 1, '']);
    sim.hojas.USUARIOS.push([u.telegram_id, u.nombre, u.rol, 'TRUE', '']);   // (vuelve a estar)
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado], [4, 1, ''], 'nada que retomar: no baja dos veces');
  }],

  ['"Revisar venta" de una operacion abierta: si no puede anotarle la decision (Google no contesta SESIONES) no toca nada y sigue retenida; si su operacion ya no esta, se decide igual', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await reinicio();
    const put = axios.put;
    await conConsola(() => conAxios({ put: (url, b, o) => (/SESIONES/.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado: Google no contesto')) : put(url, b, o)) }, () => revisaYDecide(A, 'A01', 'b')));
    assert.match(A.texto(), /^❌ No pude anotar tu decisión en su operación \(Google no contestó\): no toqué el stock\./);
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01').abierta, datosDe(u).op.dudosa], [5, true, undefined], 'nada cambio');
    // (lo retenido para una operacion que ya no esta en SESIONES)
    await base([ad]);
    require('../lib/venta-retenidas').retenerVenta('A01', { op: 'OP-ninguna0000', ts: T, fecha: T, cantidad: 1, antes: 5, queda: 4, hoja: 'VENTAS_ACCESORIOS', abierta: true });
    // (ronda 16, (a) del director: sin renglon ni operacion no hay donde anotar un "Bajar" antes de tocar el stock: no se ofrece; se decide igual sin tocarlo)
    await A.toca('vver_A01');
    assert.deepStrictEqual(A.botones().map(x => x.slice(0, 7)), ['vdec_y_', 'vdec_c_', 'main_me']);
    // (r17, duda 2: lo que elija no queda escrito en ningun lado, y se dice)
    assert.match(A.texto(), /\n\(No encuentro su renglón en VENTAS ni su operación: lo que elijas no queda escrito en ningún lado y no ofrezco Bajar\. Si hace falta, corregilo a mano\.\)$/);
    await revisaYDecide(A, 'A01', 'c');
    assert.match(A.texto(), /^✅ La cerré sin tocar el stock de <b>A01<\/b> \(sigue en 5\)/);
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01')], [5, undefined]);
  }],

  // ── 3. VARIAS RETENIDAS POR PRODUCTO ───────────────────────────────────────────────────────────────────────────────────────────────────────
  ['S1. una venta DUDOSA y otra abierta del mismo producto al arrancar: la dudosa sigue retenida (la otra no la pisa ni la suelta); Revisar la resuelve', async () => {
    const u0 = persona('operador'), u2 = persona('operador'), ad = persona('administrador'), A = como(ad);
    const op = (id, ts, x) => opDe({ id, ts, desde: ts, stock: { ...opDe().stock, marca: ts }, ...x });
    await base([u0, u2, ad], { SESIONES: [sesion(u0, 'VRAP_CONF', { ...VR, op: op('OP-000000000000', T, { dudosa: true }) }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto', op: op('OP-222222222222', '20-11-2026 10:05:00') })] });
    await reinicio();
    assert.deepStrictEqual([ventaRetenida('A01') && ventaRetenida('A01').op, Boolean(ventaRetenida('A01').abierta)], ['OP-000000000000', false], 'la dudosa sigue retenida');
    // (ronda 11, (A): la de Beto ya habia intentado bajar el stock y, sin la columna, nada prueba que no llego: tambien queda A VERIFICAR -no baja sola-)
    assert.deepStrictEqual([stockDe('A01'), sesionDe(u2).estado, ventasRetenidas('A01').map(v => [v.op, Boolean(v.abierta)])], [5, '', [['OP-000000000000', false], ['OP-222222222222', false]]]);
    await revisaYDecide(A, 'A01', 'b');   // (ronda 12: el admin decide, con el numero a la vista)
    assert.match(A.texto(), /^✅ Anotado: bajé <b>A01<\/b> de 5 a 4/);
    assert.match(A.texto(), /Todavía hay otra venta a verificar de <b>A01<\/b>/);
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01').op], [4, 'OP-222222222222'], 'la otra sigue');
    assert.match(await revisaYDecide(A, 'A01', 'c'), /📦 STOCK dice AHORA <b>4<\/b>/, 'la de Beto: el admin la ve con el 4 y la cierra sin tocar');
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01')], [4, undefined]);
  }],

  ['5. el arranque retiene la dudosa con el id de su operacion y rearmar desde VENTAS (sin la columna) no se lo borra', async () => {
    const u = persona('operador');
    const renglon = { fecha: T, nombre: 'Ana', descripcion: 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', precio: '15000', forma_pago: 'Efectivo', operador: u.nombre, factura_realizada: '' };
    await base([u], { VENTAS_ACCESORIOS: [renglon], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await reinicio();
    assert.strictEqual(ventaRetenida('A01').op, 'OP-aaaaaaaaaaa1');
  }],

  // ── 4. CADA ESCRITURA PARTE DE LA SESION DE AHORA ──────────────────────────────────────────────────────────────────────────────────────────
  ['4. al apagar, soltar sus operaciones no le borra a ninguna lo que se le anoto mientras tanto (ni la reabre si termino)', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), u3 = persona('operador');
    const mia = x => opDe({ dueno: PROCESO, latido: Date.now(), ...x });
    await base([u1, u2, u3], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: mia({ id: 'OP-111111111111' }) }), sesion(u2, 'VRAP_CONF', { ...VR, op: mia({ id: 'OP-222222222222', stock: undefined }) }), sesion(u3, 'VRAP_CONF', { ...VR, op: mia({ id: 'OP-333333333333' }) })] });
    const soltando = soltarLasMias();   // (ya mando la de u1 y espera a Google)
    const d2 = datosDe(u2);
    await guardarSesion(u2.telegram_id, 'VRAP_CONF', { ...d2, op: { ...d2.op, stock: opDe().stock } }, { esperar: true, deLaOperacion: true });   // (mientras tanto, la de u2 anota su intento)
    await guardarSesion(u3.telegram_id, '', {}, { esperar: true, deLaOperacion: true });   // (y la de u3 termina)
    await soltando; await sim.esperarRed();
    assert.deepStrictEqual([enPlanilla(u1).dueno, enPlanilla(u2).dueno, Boolean(enPlanilla(u2).stock), sesionDe(u3).estado, enPlanilla(u3)], ['', '', true, '', undefined]);
  }],

  // ── 6 y 7 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['6. si la pestana ya no tiene la columna id_operacion, el producto del cache no se queda con el id viejo', async () => {
    const u = persona('operador');
    await base([u]);
    sim.hojas.STOCK[0][HEADERS.STOCK.length] = 'id_operacion'; sim.hojas.STOCK[1][HEADERS.STOCK.length] = 'OP-viejo000000';
    await refreshCache();
    assert.strictEqual(cache.stock[0].id_operacion, 'OP-viejo000000');
    sim.hojas.STOCK[0][HEADERS.STOCK.length] = '';
    await productoReal('A01');
    assert.ok(!('id_operacion' in cache.stock[0]));
  }],

  ['7. con la columna tampoco se escribe la hora que la fila ya tiene (si un dia se saca la columna, la hora no confunde)', async () => {
    const ahora = now();
    assert.notStrictEqual(horaParaEscribir({ ultima_actualizacion: ahora, id_operacion: 'OP-otro0000000' }, { ts: ahora }), ahora);
  }],
]);
