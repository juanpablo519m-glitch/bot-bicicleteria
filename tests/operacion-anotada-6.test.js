'use strict';
// LA OPERACION ANOTADA, parte 6 (ronda 11 de la auditoria del stock, 25/11/2026; revisor nuevo r10, sondas V1, W1, W1b, X1 e Y1; DECISION DE RAIZ del director:
// "SIMPLIFICA: menos estados = menos agujeros"):
//  (A) RETOMAR NUNCA BAJA STOCK POR SU CUENTA salvo que la fila de STOCK pruebe con el ID DE LA OPERACION (columna id_operacion) que no bajo. "Stock igual al de
//      antes" ya no es prueba (un +1 aprobado en el medio lo iguala); sin la columna, la venta retomada que pudo haber tocado el stock queda A VERIFICAR.
//  (B) LA DECISION DE UN ADMIN QUEDA ANOTADA Y CIERRA: "Revisar venta" la anota (en la operacion abierta, o en su renglon), recien ahi suelta el producto, y la
//      operacion se termina con su renglon «stock verificado por admin». Nada la vuelve a retener ni a bajar.
//  (C) la operacion de alguien que ya no esta en USUARIOS: el arranque no le escribe; queda a verificar y un admin la cierra con (B).
//  (D) al retomar, lo que el arranque retiene para OTRAS operaciones abiertas no la frena, y un "tomado" no la borra.
//  (E) una nota de marcasDeOperaciones que Google no confirmo FRENA al que iba a escribir.
//  (F) el mensaje de la retomada dice que es LA MISMA venta, con el stock de ahora.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-6
const { sim, assert, cache, persona, acc, mov, sesion, stockDe, datosDe, sesionDe, como, conConsola, conAxios, axios, processUpdate, revisaYDecide } = require('./ayudas');
const { HEADERS, refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { ventaRetenida, ventasRetenidas, olvidarRetenidas, retenerVenta } = require('../lib/venta-retenidas');
const { tomarOperacion } = require('../lib/operacion');

const T = '20-11-2026 10:00:00', T2 = '20-11-2026 10:05:00';
const VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: 'OP-aaaaaaaaaaa1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const conColumna = async (hojas = ['STOCK', 'VENTAS_ACCESORIOS']) => { for (const h of hojas) sim.hojas[h][0][HEADERS[h].length] = 'id_operacion'; await refreshCache(); };
const ponerStock = (campo, valor) => { sim.hojas.STOCK[1][HEADERS.STOCK.indexOf(campo) >= 0 ? HEADERS.STOCK.indexOf(campo) : HEADERS.STOCK.length] = valor; };
/** Un reinicio de verdad: memoria en blanco y el arranque con el refreshCache real. */
async function reinicio() {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}
/** Una entrada de +1 de A01 cargada en la planilla (la aprueba un admin). */
async function entradaDeUno(id = 'MOV-9') {
  sim.hojas.MOVIMIENTOS_PENDIENTES.push(['MOV-x', 'entrada', 'pendiente', 'A01', 'A01', '1', 'entrada 1u A01', 'Devolucion', '', '3', 'Operador', '', '', '21-11-2026 10:00:00', '', '', '', '', ''].map((x, i) => (i === 0 ? id : x)));
  await refreshCache(); await sim.esperarRed();
}
/** SESIONES no confirma (ni escribe) lo que tenga `texto` (o el cierre: estado vacio, si cierre). */
const sesionesQueFallan = (texto, cierre = false) => {
  const put = axios.put;
  return { put: (url, body, ...r) => (/SESIONES/.test(decodeURIComponent(url)) && (JSON.stringify(body).includes(texto) || (cierre && body.values[0][1] === '')) ? Promise.reject(new Error('simulado: Google no contesto')) : put(url, body, ...r)) };
};
/** Google caido para STOCK (escribir y, despues de la primera lectura, leer) y para VENTAS_ACCESORIOS (escribir): la venta queda dudosa y sin renglon. */
function googleCaido() {
  const { get, put } = axios;
  let lecturas = 0;
  return {
    get: (url, ...r) => (/values\/STOCK!/.test(decodeURIComponent(url)) && ++lecturas > 1 ? Promise.reject(new Error('simulado: sin respuesta')) : get(url, ...r)),
    put: (url, ...r) => (/values\/(STOCK|VENTAS_ACCESORIOS)!/.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado: sin respuesta')) : put(url, ...r)),
  };
}
const enPlanilla = u => JSON.parse((sim.filas('SESIONES').find(s => String(s.telegram_id) === String(u.telegram_id)) || {}).datos || '{}').op;
const textos = id => sim.mensajesA(id).map(m => m.text);

sim.correr([
  // ── (B) LA DECISION DE UN ADMIN QUEDA ANOTADA Y CIERRA ─────────────────────────────────────────────────────────────────────────────────────
  ['V1. venta dudosa y sin renglon -> el admin la revisa (no habia bajado: la baja) -> su operacion se termina con «stock verificado por admin» -> +1 -> reinicio: nada la vuelve a retener ni a bajar (5 - 1 + 1 = 5)', async () => {
    const u = persona('operador'), ad = persona('administrador'), U = como(u), A = como(ad);
    await base([u, ad]);
    await U.toca('vrap_A01'); await U.dice('Ana, Efectivo');
    await conConsola(() => conAxios(googleCaido(), () => U.toca('vrap_ok_A01')));
    assert.deepStrictEqual([stockDe('A01'), ventas().length, Boolean(ventaRetenida('A01')), Boolean(enPlanilla(u).dudosa)], [5, 0, true, true], 'precondicion: dudosa, abierta y sin renglon');
    await revisaYDecide(A, 'A01', 'b');   // (ronda 12: sin prueba, Revisar pregunta con el stock de ahora y el admin decide)
    assert.match(textos(ad.telegram_id).slice(-1)[0], /^✅ Anotado: bajé <b>A01<\/b> de 5 a 4 \(lo decidiste vos mirando el número\)\.\nYa se puede vender/);
    assert.match(textos(ad.telegram_id).slice(-1)[0], /Ahora termino su operación/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado, enPlanilla(u), ventaRetenida('A01')], [4, 1, '', undefined, undefined], 'bajo una vez, su renglon y su operacion cerrada');
    assert.strictEqual(ventas()[0].descripcion, 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)');
    assert.match(U.texto(), /^✅ <b>Terminé la venta que quedó a medias<\/b> \(es la misma: no es otra venta\)/, 'al operador: es LA MISMA venta');
    assert.match(U.texto(), /El stock de A01 lo bajó un admin/);   // (ronda 16, (d): dice lo que se decidio)
    await U.toca('main_menu');
    await entradaDeUno();
    await A.toca('apr_MOV-9');
    assert.strictEqual(stockDe('A01'), 5);
    await reinicio();
    assert.strictEqual(ventaRetenida('A01'), undefined, 'nada la vuelve a retener');
    await A.toca('vver_A01');
    assert.match(A.texto(), /^ℹ️ No tengo ninguna venta a verificar/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [5, 1]);
  }],

  ['(B) Revisar no pudo ANOTAR su decision en la operacion abierta (Google no confirmo SESIONES): el producto sigue retenido y se dice; la segunda vez (ronda 16) pregunta con el pedido a la vista y "anotarlo" no baja dos veces', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);   // (u ya no esta en USUARIOS: nadie retoma su operacion, sigue abierta)
    await base([ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await reinicio();
    assert.ok(ventaRetenida('A01') && !ventaRetenida('A01').abierta, 'precondicion: dudosa retenida');
    // (ronda 12: la decision se anota primero -pendiente- y se baja; lo que no queda es la segunda nota, la de "hecha")
    let notas = 0;
    const put = axios.put, segunda = { put: (url, b, ...r) => (/SESIONES/.test(decodeURIComponent(url)) && JSON.stringify(b).includes('verificada') && ++notas === 2 ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) };
    await conConsola(() => conAxios(segunda, () => revisaYDecide(A, 'A01', 'b')));
    assert.match(A.texto(), /^⚠️ Bajé <b>A01<\/b> a 4, pero no pude anotarlo \(Google no contestó\): sigue retenida/);
    assert.deepStrictEqual([stockDe('A01'), Boolean(ventaRetenida('A01')), enPlanilla(u).verificada.hecho], [4, true, false]);
    await entradaDeUno();
    await A.toca('apr_MOV-9');
    assert.strictEqual(stockDe('A01'), 4, 'retenida: la entrada no se aprueba hasta resolverla');
    // (ronda 16, (c) del director: lo que se hizo no vive en la memoria: Revisar lee el pedido -de su operacion- y el admin, viendo 4 contra 5, lo anota)
    await A.toca('vver_A01');
    assert.match(A.texto(), /ya tocó Bajar en esta venta cuando STOCK decía 5: no sé si quedó escrito\./);
    await A.toca(A.botones().find(x => x.startsWith('vdec_a_')));
    assert.match(textos(ad.telegram_id).filter(t => /Anotado/.test(t)).slice(-1)[0], /^✅ Anotado: bajé <b>A01<\/b> de 5 a 4/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado, ventaRetenida('A01')], [4, 1, '', undefined], 'una sola vez');
    await A.toca('apr_MOV-9');
    assert.strictEqual(stockDe('A01'), 5);
  }],

  ['(B) la venta a verificar ya cerrada (solo su renglon marcado): Revisar cambia la marca del renglon ANTES de soltarla; si no puede, sigue retenida (ronda 16: con su pedido en el renglon)', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [{ fecha: T, nombre: 'Ana', descripcion: 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', precio: '15000', forma_pago: 'Efectivo', operador: 'Rafa', factura_realizada: '' }] });
    await reinicio();
    const put = axios.put;
    // (ronda 16, (a): el pedido se anota en el renglon ANTES del stock; lo que falla es la marca final)
    await conConsola(() => conAxios({ put: (url, b, ...r) => (/VENTAS_ACCESORIOS/.test(decodeURIComponent(url)) && JSON.stringify(b).includes('stock verificado') ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }, () => revisaYDecide(A, 'A01', 'b')));
    assert.match(A.texto(), /pero no pude anotarlo \(Google no contestó\): sigue retenida\. Tu Bajar quedó anotado en su renglón: con 🔄 Revisar venta lo anotás sin bajarlo de nuevo\.$/);
    assert.deepStrictEqual([stockDe('A01'), Boolean(ventaRetenida('A01'))], [4, true]);
    await A.toca('vver_A01');
    await A.toca(A.botones().find(x => x.startsWith('vdec_a_')));
    assert.match(A.texto(), /^✅ Anotado: bajé <b>A01<\/b> de 5 a 4/);
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion, ventaRetenida('A01')], [4, 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', undefined]);
    await reinicio();
    assert.strictEqual(ventaRetenida('A01'), undefined);
  }],

  ['(B) la operacion verificada cuyo renglon marcado ya estaba (el cierre no habia llegado): al terminarla, la marca del renglon pasa a «stock verificado por admin»; un reinicio en el medio no la retiene', async () => {
    const u = persona('operador'), ad = persona('administrador'), U = como(u);
    const fila = { fecha: T, nombre: 'Ana', descripcion: 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', precio: '15.000', forma_pago: 'Efectivo', operador: u.nombre, factura_realizada: '' };
    await base([u, ad], { VENTAS_ACCESORIOS: [fila], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true, verificada: { r: 'ya-bajo', por: 'Juan' } }) })] });
    // (la retomada del arranque no puede cambiar la marca: sigue abierta y nada la retiene)
    const put = axios.put;
    await conConsola(() => conAxios({ put: (url, b, ...r) => (/VENTAS_ACCESORIOS/.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }, () => reinicio()));
    assert.deepStrictEqual([ventaRetenida('A01'), sesionDe(u).estado, ventas().length], [undefined, 'VRAP_CONF', 1], 'sigue abierta, sin retener');
    await U.toca('op_terminar');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, ventas()[0].descripcion, sesionDe(u).estado], [5, 1, 'Bell Casco Sport (stock verificado por admin: ya había bajado)', '']);
    assert.match(U.texto(), /^✅ <b>Terminé la venta que quedó a medias<\/b>/);
  }],

  ['(B) Revisar respeta lo que no le toca: la operacion EN CURSO (se esta terminando) y la que espera la pregunta de DOS candidatos', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await reinicio();
    const h = tomarOperacion(u.telegram_id, 'VRAP_CONF', 'vrap_ok_A01');
    await A.toca('vver_A01');
    assert.match(A.texto(), /^⏳ La venta de <b>A01<\/b> se está terminando ahora mismo/);
    h.soltar();
    await base([ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ ambigua: 'STOCK', preguntada: true }) })] });
    await reinicio();
    await A.toca('vver_A01');
    assert.match(A.texto(), /^❓ La venta de <b>A01<\/b> espera que un admin conteste la pregunta de dos candidatos/);
    assert.deepStrictEqual(A.botones().slice(0, 2), [`opdec_${u.telegram_id}_STOCK_si`, `opdec_${u.telegram_id}_STOCK_no`]);
    assert.deepStrictEqual([stockDe('A01'), Boolean(ventaRetenida('A01'))], [5, true], 'no toco nada');
  }],

  // ── (C) LA OPERACION DE ALGUIEN QUE YA NO ESTA ─────────────────────────────────────────────────────────────────────────────────────────────
  ['X1. la operacion de alguien que ya no esta en USUARIOS: el arranque no le escribe; los admins la cierran con Revisar (su renglon queda); +1; reinicio: no se retiene ni baja otra vez', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await reinicio();
    assert.deepStrictEqual(textos(ido.telegram_id), [], 'al que ya no esta, nada (ni "No estás registrado")');
    assert.match(A.texto(), /^⚠️ Me reinicié y la venta rápida de usuario \d+ quedó sin terminar, pero ya no está en USUARIOS/);
    assert.deepStrictEqual(A.botones()[0], 'vver_A01');
    assert.ok(ventaRetenida('A01'));
    await revisaYDecide(A, 'A01', 'b');   // (ronda 12: sin prueba, Revisar pregunta con el stock de ahora y el admin decide)
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(ido).estado, ventaRetenida('A01')], [4, 1, '', undefined]);
    assert.strictEqual(ventas()[0].operador, `usuario ${ido.telegram_id} (ya no está en USUARIOS)`);
    assert.ok(textos(ad.telegram_id).some(t => /^✅ <b>Terminé la venta que quedó a medias<\/b>/.test(t)), 'lo de cerrarla le llega al admin');
    await entradaDeUno();
    await A.toca('apr_MOV-9');
    assert.strictEqual(stockDe('A01'), 5);
    await reinicio();
    assert.strictEqual(ventaRetenida('A01'), undefined);
    await A.toca('vver_A01');
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [5, 1]);
  }],

  ['(C) la de alguien que ya no esta, con el stock YA bajado y PROBADO (le faltaba el renglon): (ronda 12) no se retiene; 🔒 Cerrar la termina con su nombre de entonces; con su marca POR LA HORA en la fila no es prueba: Revisar pregunta y el admin decide', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ quien: 'Rafa', stockHecho: { p: P, antes: 5, queda: 4, por: 'google' } }) })] });
    ponerStock('stock_actual', 4);
    await reinicio();
    assert.match(A.texto(), /la venta rápida de Rafa quedó sin terminar/);
    assert.strictEqual(ventaRetenida('A01'), undefined);
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.deepStrictEqual([stockDe('A01'), ventas().length, ventas()[0].operador, sesionDe(ido).estado], [4, 1, 'Rafa', '']);
    // (bajo el stock -su marca esta en la fila- y escribio su renglon, sin marca, pero no pudo anotar stockHecho ni cerrarse: Revisar ve su marca; el renglon queda
    // como estaba, uno solo)
    const renglon = { fecha: T, nombre: 'Ana', descripcion: 'Bell Casco Sport', precio: '15.000', forma_pago: 'Efectivo', operador: 'Rafa', factura_realizada: '' };
    await base([ad], { VENTAS_ACCESORIOS: [renglon], SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ quien: 'Rafa' }) })] });
    ponerStock('stock_actual', 4); ponerStock('ultima_actualizacion', T);
    await reinicio();
    assert.match(await revisaYDecide(A, 'A01', 'y'), /📦 STOCK dice AHORA <b>4<\/b>/, 'la hora no prueba nada: pregunta');
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(ido).estado, ventaRetenida('A01')], [4, ['Bell Casco Sport'], '', undefined]);
  }],

  ['(C) la de alguien que ya no esta que no toca el stock: no se retoma ni se le escribe; a los admins se les dice', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined }) })] });
    await reinicio();
    assert.deepStrictEqual([textos(ido.telegram_id), sesionDe(ido).estado, ventaRetenida('A01')], [[], 'VRAP_CONF', undefined]);
    assert.match(A.texto(), /No tocó el stock\. Con 🔒 Cerrar te la muestro y la cerrás sin tocar nada\./);
  }],

  // ── (A) RETOMAR NUNCA BAJA SIN PRUEBA POR SU ID ────────────────────────────────────────────────────────────────────────────────────────────
  ['W1. sin la columna: la venta bajo y Google no confirmo su stockHecho ni el cierre; la aprobacion de +1 no pudo anotarselo -> se FRENA (E); aprobada despues, el reinicio no baja de nuevo (ronda 14: a verificar, el admin ve 5)', async () => {
    const u = persona('operador'), ad = persona('administrador'), U = como(u), A = como(ad);
    await base([u, ad]);
    await U.toca('vrap_A01'); await U.dice('Ana, Efectivo');
    await conConsola(() => conAxios(sesionesQueFallan('stockHecho', true), () => U.toca('vrap_ok_A01')));
    await entradaDeUno();
    await conConsola(() => conAxios(sesionesQueFallan('stockHecho', true), () => A.toca('apr_MOV-9')));
    assert.match(A.texto(), /^⚠️ No pude leer la planilla \(Google no contestó\), así que no toqué nada del movimiento <b>MOV-9<\/b>/);
    assert.strictEqual(stockDe('A01'), 4, 'frenada');
    await A.toca('apr_MOV-9');
    assert.deepStrictEqual([stockDe('A01'), Boolean(enPlanilla(u).stockHecho)], [5, true]);
    await reinicio();
    // (ronda 14, sonda H2 del revisor r13: lo que le anoto la aprobacion lo reconocio por la HORA -sin la columna-: no es prueba; queda A VERIFICAR sin bajar de
    // nuevo, y el admin, viendo el 5, dice que ya estaba)
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado, Boolean(ventaRetenida('A01'))], [5, 1, '', true]);
    await revisaYDecide(A, 'A01', 'y');
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01')], [5, undefined]);
  }],

  ['W1b. lo mismo CON la columna id_operacion: frenada igual; despues, 5', async () => {
    const u = persona('operador'), ad = persona('administrador'), U = como(u), A = como(ad);
    await base([u, ad]);
    await conColumna();
    await U.toca('vrap_A01'); await U.dice('Ana, Efectivo');
    await conConsola(() => conAxios(sesionesQueFallan('stockHecho', true), () => U.toca('vrap_ok_A01')));
    await entradaDeUno();
    await conConsola(() => conAxios(sesionesQueFallan('stockHecho', true), () => A.toca('apr_MOV-9')));
    assert.strictEqual(stockDe('A01'), 4, 'frenada');
    await A.toca('apr_MOV-9');
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado], [5, 1, '']);
  }],

  ['(E) otra venta del mismo producto que no pudo anotarle a la abierta lo que vio: no vende (no se pierde nada: no habia escrito)', async () => {
    const u = persona('operador'), otro = persona('operador'), O = como(otro);
    await base([u, otro], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await O.toca('vrap_A01'); await O.dice('Beto, Efectivo');
    await conConsola(() => conAxios(sesionesQueFallan('pisada'), () => O.toca('vrap_ok_A01')));
    assert.match(O.texto(), /^⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de este producto lo que vi \(Google no contestó\): para no pisarla, no vendí nada/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [5, 0]);
  }],

  ['(A) sin la columna, la retomada que ya intento bajar el stock queda A VERIFICAR aunque el stock sea el de antes (con o sin "pisada"); Revisar la decide', async () => {
    for (const pisada of [false, true]) {
      const u = persona('operador'), ad = persona('administrador'), A = como(ad);
      await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe(pisada ? { stock: { ...opDe().stock, pisada } } : {}) })] });
      await reinicio();
      assert.deepStrictEqual([stockDe('A01'), ventas().length, ventas()[0].descripcion, sesionDe(u).estado, Boolean(ventaRetenida('A01'))], [5, 1, 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', '', true], `pisada=${pisada}`);
      await revisaYDecide(A, 'A01', 'b');   // (ronda 12: sin prueba, Revisar pregunta con el stock de ahora y el admin decide)
      assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion, ventaRetenida('A01')], [4, 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', undefined]);
    }
  }],

  ['(A) con la columna: la fila tiene el id de OTRA operacion -> prueba de que no bajo: la baja; el id vacio (de antes de la columna) no prueba nada: a verificar', async () => {
    const u = persona('operador');
    await base([u], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await conColumna(['STOCK']);
    ponerStock('id_operacion', 'OP-otra0000000');
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, ventas()[0].descripcion, ventaRetenida('A01')], [4, 1, 'Bell Casco Sport', undefined]);
    await base([u], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await conColumna(['STOCK']);
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion, Boolean(ventaRetenida('A01'))], [5, 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', true]);
  }],

  // ── (D) AL RETOMAR, LO DE OTRAS NO LA FRENA NI LA BORRA ────────────────────────────────────────────────────────────────────────────────────
  ['Y1. dos abiertas del mismo producto al arrancar (sin la columna): ninguna venta se pierde (ronda 14: las dos a verificar -la marca por la hora no prueba-)', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), ad = persona('administrador');
    const op = (id, ts, x) => opDe({ id, ts, desde: ts, stock: { ...opDe().stock, marca: ts, ...x } });
    await base([u1, u2, ad], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: op('OP-111111111111', T, { pisada: true }) }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto', op: op('OP-222222222222', T2, {}) })] });
    ponerStock('stock_actual', 4); ponerStock('ultima_actualizacion', T2);
    await reinicio();
    // (ronda 14, sonda H1 del revisor r13: la de Beto se reconocia por su marca de HORA en la fila y se daba por bajada: no es prueba, queda A VERIFICAR tambien)
    assert.deepStrictEqual(ventas().map(f => [f.nombre, f.descripcion]).sort(), [['Ana', 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)'], ['Beto', 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)']]);
    assert.deepStrictEqual([stockDe('A01'), sesionDe(u1).estado, sesionDe(u2).estado, ventasRetenidas('A01').map(v => v.op).sort()], [4, '', '', ['OP-111111111111', 'OP-222222222222']]);
  }],

  ['(D) con la columna: lo que el arranque retiene para OTRA operacion abierta no frena a la retomada que prueba por su id que no bajo; un "tomado" de verdad (un movimiento aprobando) no la borra: sigue abierta', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), ad = persona('administrador'), U1 = como(u1);
    const op = (id, ts) => opDe({ id, ts, desde: ts, stock: { ...opDe().stock, marca: ts } });
    await base([u1, u2, ad], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: op('OP-111111111111', T) }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto', op: op('OP-222222222222', T2) })] });
    await conColumna(['STOCK']);
    ponerStock('id_operacion', 'OP-333333333333');
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u1).estado, sesionDe(u2).estado, ventaRetenida('A01')], [3, 2, '', '', undefined], 'las dos probaron por el id que no habian bajado');
    // (un movimiento "aprobando" del producto: la retomada no se cierra como "nada")
    await base([u1, ad], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: op('OP-111111111111', T) })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-5', id_producto: 'A01', numero_serie: 'A01', estado: 'aprobando', cantidad: 1 })] });
    await conColumna(['STOCK']);
    ponerStock('id_operacion', 'OP-333333333333');
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u1).estado], [5, 0, 'VRAP_CONF'], 'sigue abierta');
    assert.match(U1.texto(), /Tu venta sigue como operación sin terminar/);
  }],

  // ── (F) EL MENSAJE DE LA RETOMADA ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['(F) "Registrar venta" retomada tras un reinicio (su stock ya habia bajado, PROBADO; despues entro +2): dice que es LA MISMA y el stock de AHORA', async () => {
    const u = persona('operador'), U = como(u);
    const datos = { tipo: 'accesorio', nombre: 'Ana', descripcion: 'Bell Casco Sport', precio: 15000, forma_pago: 'Efectivo', serie: 'A01', cantidad: 1 };
    // (ronda 14, sondas H1-H4 del revisor r13: "ya habia bajado" solo con prueba -la nota que escribio el bot al bajarlo, confirmada por Google-; sin ella, a
    // verificar: operacion-anotada-9)
    const hecho = { p: P, antes: 5, queda: 4, por: 'google' };
    await base([u], { SESIONES: [sesion(u, 'VR_CONF', { ...datos, op: opDe({ estado: 'VR_CONF', boton: 'vr_ok', que: 'la venta', stockHecho: hecho }) })] });
    ponerStock('stock_actual', 6);
    await reinicio();
    assert.deepStrictEqual(textos(u.telegram_id).slice(-2).map(t => t.split('\n')[0]), ['🔄 Me reinicié mientras hacía la venta. La retomo: miro en la planilla, por su id, lo que quedó y completo solo lo que falta.', '✅ <b>Terminé la venta que quedó a medias</b> (es la misma: no es otra venta)']);
    assert.match(U.texto(), /📦 El stock de A01 ya había bajado; ahora STOCK dice 6\./);
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [6, 1]);
    // (el producto ya no esta en STOCK: no se inventa un numero)
    await base([u], { STOCK: [], SESIONES: [sesion(u, 'VR_CONF', { ...datos, op: opDe({ estado: 'VR_CONF', boton: 'vr_ok', que: 'la venta', stockHecho: hecho }) })] });
    await reinicio();
    assert.match(U.texto(), /📦 El stock de A01 ya había bajado\.$/);
  }],

  // ── LOS BORDES ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['(B) la venta con factura verificada: sus renglones marcados (FACTURAS y VENTAS, con la columna id_operacion) pasan a «stock verificado por admin»; el reinicio no los retiene; "Revisar" de la operacion lo dice', async () => {
    const u = persona('operador'), U = como(u);
    const datos = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', nombre: 'Ana', domicilio: 'Calle 1', dni_cuit: '12345678', tipo: 'B', precio: '15000', forma_pago: 'Efectivo', mail: '', telefono: '' };
    const op = opDe({ estado: 'VENTA_CONF', boton: 'venta_ok_A01', que: 'la venta con factura', factura: 'FAC-7', dudosa: true, verificada: { r: 'bajo', por: 'Juan' } });
    const marca = '(⚠️ verificar stock: A01, 1 de 5 a 4)';
    await base([u], {
      FACTURAS: [{ id_factura: 'FAC-7', nombre: 'Ana', descripcion_producto: `Bell Casco Sport ${marca}`, fecha: T, numero_serie: 'A01', factura_realizada: '' }],
      VENTAS_ACCESORIOS: [{ fecha: T, nombre: 'Ana', descripcion: `Bell Casco Sport ${marca}`, precio: '15.000', forma_pago: 'Efectivo', operador: u.nombre, factura_realizada: '' },
        { fecha: T2, nombre: 'Beto', descripcion: `Bell Casco Sport ${marca}`, precio: '15.000', forma_pago: 'Efectivo', operador: u.nombre, factura_realizada: '' }],
      SESIONES: [sesion(u, 'VENTA_CONF', { ...datos, op })],
    });
    await conColumna(['VENTAS_ACCESORIOS']);
    sim.hojas.VENTAS_ACCESORIOS[1][HEADERS.VENTAS_ACCESORIOS.length] = op.id;   // (el renglon de Ana tiene su id; el de Beto, otro)
    sim.hojas.VENTAS_ACCESORIOS[2][HEADERS.VENTAS_ACCESORIOS.length] = 'OP-bbbbbbbbbbb2';
    await U.toca('op_revisar');
    assert.match(U.texto(), /📦 Un admin ya decidió el stock de A01 \(con 🔄 Revisar venta\): al terminarla solo anoto su renglón\./);
    // (la retomada del arranque no puede cambiar las marcas: sigue abierta; el renglon de Ana no retiene -es de la verificada-, el de Beto si)
    const put = axios.put;
    await conConsola(() => conAxios({ put: (url, b, ...r) => (/(FACTURAS|VENTAS_ACCESORIOS)!/.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }, () => reinicio()));
    assert.deepStrictEqual([sesionDe(u).estado, ventaRetenida('A01').op], ['VENTA_CONF', 'OP-bbbbbbbbbbb2']);
    await U.toca('op_terminar');
    assert.deepStrictEqual([sim.filas('FACTURAS')[0].descripcion_producto, ventas()[0].descripcion, sesionDe(u).estado, stockDe('A01')],
      ['Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', '', 5]);
  }],

  ['(C) la retomada que pide un admin para alguien que ya no esta, cuando su operacion ya termino: se le dice al admin, nada mas', async () => {
    const ido = persona('operador'), ad = persona('administrador');
    await base([ad]);
    await processUpdate(require('../lib/atencion').retomarDe(ido.telegram_id, ad.telegram_id)); await sim.esperarRed();
    assert.deepStrictEqual([textos(ad.telegram_id).slice(-1)[0], textos(ido.telegram_id)], ['ℹ️ No tenés ninguna operación sin terminar.', []]);
  }],
]);
