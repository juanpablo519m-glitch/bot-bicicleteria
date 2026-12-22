'use strict';
// LA PLANILLA ES LA MEMORIA, Y UNA VENTA NUNCA SE PIERDE NI SE DUPLICA (rondas 4 y 5 de la auditoria del stock, 24/11/2026; sondas Y1-Y3 del revisor r4 y Z3-Z5 del r5,
// que FALLABAN):
//  - la venta y el traslado leen la fila REAL de STOCK dentro de la fila del producto: el cache no decide ningun numero que se escribe;
//  - la venta es una OPERACION (lib/operacion.js): su hora es su marca en STOCK; si la escritura "no salio" y Google la aplico tarde, el reintento ve la marca y no
//    descuenta otra vez (Z3); sus renglones se escriben una vez, por su id (Z4); si el renglon no se confirma, Confirmar de nuevo no descuenta ni repite;
//  - una venta DUDOSA se anota igual, marcada, y RETIENE su producto hasta que un admin la resuelve con "🔄 Revisar venta" (Z5). (ronda 12: sin la prueba del id,
//    Revisar le muestra el stock de ahora y el admin decide; tests/operacion-anotada-7.test.js)
// Planilla y Telegram de mentira; todo inventado. Correr desde bot-node:  node tests/correr.js handlers-venta-real
const { sim, assert, axios, cache, persona, acc, bici, sesion, stockDe, sesionDe, como, conAxios, conConsola, revisaYDecide } = require('./ayudas');
const { ventaRetenida } = require('../lib/venta-retenidas');

const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const get0 = axios.get;   // (el del simulador)
/** La escritura de STOCK falla (si `llega`, Google la aplico igual) y despues no se puede leer STOCK: la venta queda DUDOSA. */
const stockDudoso = (llega, otras = []) => {
  const original = { put: axios.put, get: axios.get };
  let caido = false;
  return {
    put: async (u, b, o) => {
      if (otras.some(h => enHoja(u, h))) throw rechazo();
      if (!caido && enHoja(u, 'STOCK')) { caido = true; if (llega) await original.put(u, b, o); throw rechazo(); }
      return original.put(u, b, o);
    },
    get: (u, o) => (caido && enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : original.get(u, o)),
  };
};
const base = (op, a1, extra = {}) => sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], FACTURAS: [], ...extra });
const vrap = (O) => O.toca('vrap_A01').then(() => O.dice('Ana, Efectivo'));
const aMano = (n) => { sim.hojas.STOCK[1][sim.hojas.STOCK[0].indexOf('stock_actual')] = n; };
const AVISO_ADMIN = `\nHasta que la revises, <b>A01</b> no se vende ni se traslada. Tocá 🔄 Revisar venta: te muestro el stock de ahora y decidís vos (lo que elijas queda anotado: no se vuelve a bajar).`;

sim.correr([
  ['Y1. venta rapida DUDOSA con el stock SI escrito: se anota marcada; el producto queda RETENIDO; Revisar venta muestra el stock (4) y el admin dice "ya estaba bajado": lo libera', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op), A = como(a1);
    await base(op, a1);
    await vrap(O);
    await conConsola(() => conAxios(stockDudoso(true), () => O.toca('vrap_ok_A01')));
    assert.deepStrictEqual([stockDe('A01'), ventas().length, ventas()[0].descripcion, sesionDe(op).estado], [4, 1, 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', '']);
    assert.strictEqual(O.texto(), '⚠️ <b>Venta a verificar</b>\n📦 Bell Casco Sport\n👤 Ana\n💰 $15.000 — Efectivo\n\n⚠️ No pude confirmar con Google si el stock de <b>Bell Casco Sport</b> (A01) bajó de 5 a 4. La anoté igual en VENTAS_ACCESORIOS marcada «⚠️ verificar stock». Ya les avisé a los admins: NO la repitas.');
    assert.strictEqual(A.texto(), `⚠️ <b>Venta a verificar</b> (de ${op.nombre})\n📦 Bell Casco Sport\n👤 Ana\n💰 $15.000 — Efectivo\n\nNo pude confirmar con Google si el stock de <b>Bell Casco Sport</b> (A01) bajó de 5 a 4. La anoté igual en VENTAS_ACCESORIOS marcada «⚠️ verificar stock».${AVISO_ADMIN}`);
    assert.deepStrictEqual(A.botones(), ['vver_A01', 'main_menu']);
    await vrap(O); await O.toca('vrap_ok_A01');   // retenido: no se vende
    assert.match(O.texto(), /tiene una venta a verificar \(no se pudo confirmar si bajó su stock\): hasta que un admin lo resuelva/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado], [4, 1, 'VRAP_CONF']);
    await O.toca('vver_A01');
    assert.strictEqual(O.texto(), 'Sin permiso.');
    assert.match(await revisaYDecide(A, 'A01', 'y'), /📦 STOCK dice AHORA <b>4<\/b>/);
    assert.strictEqual(A.texto(), '✅ Anotado: ya estaba bajado; no toqué <b>A01</b> (sigue en 4).\nYa se puede vender y trasladar <b>A01</b>.');
    await O.toca('vrap_ok_A01');   // la venta que quedo abierta ahora sale
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [3, 2]);
    await A.toca('vver_A01');
    assert.match(A.texto(), /^ℹ️ No tengo ninguna venta a verificar de <b>A01<\/b>/);
  }],

  ['Y2/Z5. venta DUDOSA con el stock NO escrito: nadie la vende de nuevo (una bici, dos operadores); Revisar venta muestra 1 y el admin la baja UNA vez', async () => {
    pasaUnMinuto();
    const op1 = persona('operador'), op2 = persona('operador'), adm = persona('administrador'), O1 = como(op1), O2 = como(op2), A = como(adm);
    const vb = { numero_serie: 'B01', descripcion: 'Bici', nombre: 'Ana', forma_pago: 'Efectivo', precio: 15000 };
    await sim.planilla({ USUARIOS: [op1, op2, adm], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], VENTAS_BICICLETAS: [], SESIONES: [sesion(op1, 'VRAP_CONF', vb), sesion(op2, 'VRAP_CONF', vb)] });
    await conConsola(() => conAxios(stockDudoso(false), () => O1.toca('vrap_ok_B01')));
    await O2.toca('vrap_ok_B01');
    assert.match(O2.texto(), /tiene una venta a verificar/);
    assert.deepStrictEqual([stockDe('B01'), sim.filas('VENTAS_BICICLETAS').length], [1, 1], 'una bici, una venta');
    await revisaYDecide(A, 'B01', 'b');
    assert.strictEqual(A.texto(), '✅ Anotado: bajé <b>B01</b> de 1 a 0 (lo decidiste vos mirando el número).\nYa se puede vender y trasladar <b>B01</b>.');
    assert.deepStrictEqual([stockDe('B01'), sim.filas('STOCK')[0].estado_unidad], [0, 'vendido']);
    await O2.toca('vrap_ok_B01');
    assert.match(O2.texto(), /^❌ Sin stock: /);
  }],

  ['Revisar venta: sin leer (sigue retenida), sin poder escribir (sigue retenida), cambiada a mano (pregunta con el numero nuevo), sin producto (solo cerrar); un admin que vende ve el boton', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op), A = como(a1);
    const dudosa = async () => { await base(op, a1); await vrap(O); await conConsola(() => conAxios(stockDudoso(false), () => O.toca('vrap_ok_A01'))); };
    await dudosa();
    await conConsola(() => conAxios({ get: () => Promise.reject(rechazo()) }, () => A.toca('vver_A01')));
    assert.strictEqual(A.texto(), '⚠️ No pude leer STOCK (Google no contestó): la venta de <b>A01</b> sigue a verificar. Probá de nuevo en un rato.');
    assert.deepStrictEqual(A.botones(), ['vver_A01', 'main_menu']);
    const put = axios.put;   // (ronda 16: el "Bajar" ahora escribe antes su pedido en VENTAS: el put de verdad, no el reemplazado)
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : put(u, b, o)) }, () => revisaYDecide(A, 'A01', 'b')));
    assert.match(A.texto(), /^❌ No pude escribir el stock de <b>A01<\/b> \(Google no contestó; lo releí y sigue en 5\): no bajó\./);
    aMano(3);   // alguien lo corrigio a mano: (ronda 12) no se decide solo; se pregunta con el 3 a la vista
    assert.match(await revisaYDecide(A, 'A01', 'c'), /📦 STOCK dice AHORA <b>3<\/b>/);
    assert.strictEqual(A.texto(), '✅ Anotado: la cerré sin tocar el stock de <b>A01</b> (sigue en 3). Si hace falta, corregilo a mano.\nYa se puede vender y trasladar <b>A01</b>.');
    assert.strictEqual(stockDe('A01'), 3);
    await dudosa();
    sim.hojas.STOCK.splice(1, 1);
    await A.toca('vver_A01');
    assert.match(A.texto(), /\n📦 No encuentro su fila en STOCK: le pudieron cambiar la serie u otro dato, o la borraron\. Antes de cerrarla mirá en la planilla cuánto dice su stock\.\n/);
    assert.deepStrictEqual(A.botones().map(b => b.slice(0, 7)), ['vdec_c_', 'main_me']);
    // un admin que vende: su propio aviso trae el boton
    await base(op, a1, { SESIONES: [sesion(a1, 'VRAP_CONF', { numero_serie: 'A01', descripcion: 'Casco', nombre: 'Ana', forma_pago: 'Efectivo', precio: 15000 })] });
    await conConsola(() => conAxios(stockDudoso(false), () => A.toca('vrap_ok_A01')));
    assert.deepStrictEqual(A.botones(), ['vver_A01', 'main_menu']);
  }],

  ['Z3. el PUT del stock "no sale", la relectura ve 5, Google lo aplica TARDE: Confirmar de nuevo ve la marca de SU hora y NO descuenta otra vez (ronda 14: a verificar)', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op);
    await base(op, a1);
    await vrap(O);
    const original = axios.put;
    let tarde = null;
    await conConsola(() => conAxios({ put: (u, b, x) => (!tarde && enHoja(u, 'STOCK') ? (tarde = () => original(u, b, x), Promise.reject(rechazo())) : original(u, b, x)) }, () => O.toca('vrap_ok_A01')));
    assert.match(O.texto(), /sigue en 5\. La venta quedó como operación sin terminar: tocá ✅ Terminar/);
    await tarde(); await sim.esperarRed();
    assert.strictEqual(stockDe('A01'), 4, 'Google la aplico tarde');
    await O.toca('vrap_ok_A01');
    // (ronda 14, sondas H1-H4 del revisor r13: la marca de SU hora no es prueba -sin la columna id_operacion se reconoce por la HORA-: la venta queda A VERIFICAR,
    // sin descontarla otra vez; la decide un admin con el numero a la vista)
    assert.match(O.texto(), /^⚠️ <b>Venta a verificar<\/b>/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length, Boolean(ventaRetenida('A01'))], [4, 1, true]);
    // y si nunca llego: (ronda 11, (A)) sin la columna id_operacion nada lo prueba -podia llegar tarde-: el reintento no baja solo, queda A VERIFICAR (un admin)
    await base(op, a1);
    await vrap(O);
    await conConsola(() => conAxios({ put: (u, b, x) => (enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : original(u, b, x)) }, () => O.toca('vrap_ok_A01')));
    await O.toca('vrap_ok_A01');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, Boolean(ventaRetenida('A01'))], [5, 1, true]);
  }],

  ['Z4. el renglon de VENTAS llega con la respuesta perdida: se relee por su id (hora, operador, cliente) y dice "registrada" (uno solo); si no llega, Confirmar de nuevo no descuenta ni lo repite', async () => {
    pasaUnMinuto();
    const op = persona('operador'), op2 = persona('operador'), a1 = persona('administrador'), O = como(op), O2 = como(op2);
    await base(op, a1);
    await vrap(O);
    const original = axios.put;
    let una = false;
    await conConsola(() => conAxios({ put: async (u, b, x) => { if (!una && enHoja(u, 'VENTAS_ACCESORIOS')) { una = true; await original(u, b, x); throw rechazo(); } return original(u, b, x); } }, () => O.toca('vrap_ok_A01')));
    assert.match(O.texto(), /^✅ <b>Venta rápida registrada<\/b>/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [4, 1]);
    // no llega: a medias, y el reintento solo anota (aunque otra venta del producto haya pasado en el medio)
    await base(op, a1, { USUARIOS: [op, op2, a1] });
    await vrap(O);
    await conConsola(() => conAxios({ put: (u, b, x) => (enHoja(u, 'VENTAS_ACCESORIOS') ? Promise.reject(rechazo()) : original(u, b, x)) }, () => O.toca('vrap_ok_A01')));
    assert.strictEqual(O.texto(), '⚠️ <b>Venta a medias</b>\n📦 Bell Casco Sport\n👤 Ana\n💰 $15.000 — Efectivo\n\n📦 El stock de A01 bajó ahora de 5 a 4.\n❌ No pude confirmar que quedó anotada en VENTAS_ACCESORIOS (Google no contestó). Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero). El stock no se descuenta otra vez y lo que ya quedó no se repite. NO la cargues de nuevo.');
    assert.deepStrictEqual(O.botones(), ['op_terminar', 'op_revisar']);
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado], [4, 0, 'VRAP_CONF']);
    await vrap(O2); await O2.toca('vrap_ok_A01');   // otra venta en el medio (cambia la marca de STOCK)
    await O.toca('vrap_ok_A01');
    assert.match(O.texto(), /^✅ <b>Terminé la venta que quedó a medias<\/b>/);   // (ronda 11, (F))
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [3, 2], '5 - 1 - 1, y un renglon por venta');
  }],

  ['Y3. STOCK corregido a mano (5 -> 3) y una venta antes de la recarga: queda 2 (la planilla manda); las tres ventas leen la planilla', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op);
    await base(op, a1);
    aMano(3);
    await vrap(O); await O.toca('vrap_ok_A01');
    assert.strictEqual(stockDe('A01'), 2);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 9 })], VENTAS_ACCESORIOS: [], FACTURAS: [], SESIONES: [sesion(op, 'VENTA_CONF', { numero_serie: 'A01', descripcion: 'Bell Casco Sport', nombre: 'Ana', domicilio: 'Calle 1', dni_cuit: '1', tipo: 'B', precio: '15000', forma_pago: 'Efectivo' })] });
    aMano(4);
    await O.toca('venta_ok_A01');
    assert.strictEqual(stockDe('A01'), 3);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 9 })], VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_CONF', { tipo: 'accesorio', nombre: 'Ana', descripcion: '2 Bell Casco Sport', precio: '1000', forma_pago: 'Efectivo', serie: 'A01', cantidad: 2 })] });
    aMano(4);
    await O.toca('vr_ok');
    assert.match(O.texto(), /queda en 2\.$/);
    assert.strictEqual(stockDe('A01'), 2);
  }],

  ['la planilla no se puede leer: no se vende nada y la venta sigue abierta; el producto que la planilla ya no tiene no se vende; el que el cache no tenia, si', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op);
    await base(op, a1);
    await vrap(O);
    await conConsola(() => conAxios({ get: (u, o) => (enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : get0(u, o)) }, () => O.toca('vrap_ok_A01')));   // (solo STOCK: sin poder leer SESIONES ni se anota la operacion -tests/operacion.test.js-)
    assert.strictEqual(O.texto(), '⚠️ No pude leer STOCK en la planilla (Google no contestó): no vendí nada y la venta sigue abierta. Tocá Confirmar de nuevo en un rato.');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado], [5, 0, 'VRAP_CONF']);
    sim.hojas.STOCK.splice(1, 1);   // (lo borraron a mano de la planilla)
    await O.toca('vrap_ok_A01');
    assert.strictEqual(O.texto(), '❌ No se encontró el producto.');
    assert.deepStrictEqual([ventas().length, sesionDe(op).estado], [0, '']);
    await base(op, a1);   // (lo agregaron a mano y el cache todavia no lo tiene)
    await vrap(O);
    cache.stock.length = 0;
    await O.toca('vrap_ok_A01');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, cache.stock.length], [4, 1, 1]);
  }],

  ['venta con factura y "Registrar venta" DUDOSAS: la factura pendiente y el renglon se anotan marcados; si ni eso se confirma, se dice que la mire en la planilla', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op), A = como(a1);
    const factura = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', nombre: 'Ana', domicilio: 'Calle 1', dni_cuit: '1', tipo: 'B', precio: '15000', forma_pago: 'Efectivo' };
    await base(op, a1, { SESIONES: [sesion(op, 'VENTA_CONF', factura)] });
    await conConsola(() => conAxios(stockDudoso(true), () => O.toca('venta_ok_A01')));
    assert.deepStrictEqual([sim.filas('FACTURAS')[0].descripcion_producto, ventas()[0].descripcion, sim.filas('FACTURAS')[0].factura_realizada], ['Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', ''], 'la factura sigue pendiente');
    assert.match(O.texto(), /La anoté igual en FACTURAS y en VENTAS_ACCESORIOS marcada «⚠️ verificar stock»\. Ya les avisé a los admins: NO la repitas\.$/);
    await base(op, a1, { SESIONES: [sesion(op, 'VR_CONF', { tipo: 'accesorio', nombre: 'Ana', descripcion: '2 Bell Casco Sport', precio: '1000', forma_pago: 'Efectivo', serie: 'A01', cantidad: 2 })] });
    await conConsola(() => conAxios(stockDudoso(true, ['VENTAS_ACCESORIOS']), () => O.toca('vr_ok')));
    assert.strictEqual(O.texto(), '⚠️ <b>Venta a verificar</b>\n👤 Ana\n📦 2 Bell Casco Sport\n💵 $1000 — Efectivo\n\n⚠️ No pude confirmar con Google si el stock de <b>Bell Casco Sport</b> (A01) bajó de 5 a 3. ❌ Tampoco pude confirmar que quedó anotada en VENTAS_ACCESORIOS: quedó como operación sin terminar y la anoto (marcada «⚠️ verificar stock») apenas Google conteste. Ya les avisé a los admins: NO la repitas.');
    assert.deepStrictEqual(O.botones(), ['op_terminar', 'op_revisar']);
    assert.match(A.texto(), /❌ Tampoco pude confirmar que quedó anotada en VENTAS_ACCESORIOS: quedó como operación sin terminar y la anoto \(marcada «⚠️ verificar stock»\) apenas Google conteste\.\nHasta que la revises/);
    // (ronda 7) queda ABIERTA: Terminar anota su renglon marcado, sin tocar el stock otra vez (lo resuelve un admin)
    assert.deepStrictEqual([ventas().length, sesionDe(op).estado, stockDe('A01')], [0, 'VR_CONF', 3]);
    await O.toca('op_terminar');
    assert.deepStrictEqual([ventas().map(x => x.descripcion), sesionDe(op).estado, stockDe('A01')], [['2 Bell Casco Sport (⚠️ verificar stock: A01, 2 de 5 a 3)'], '', 3]);
  }],

  ['"Registrar venta" sin producto cuyo renglon no se confirma: a medias, y Confirmar de nuevo lo anota una vez', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op);
    await base(op, a1, { SESIONES: [sesion(op, 'VR_CONF', { tipo: 'accesorio', nombre: 'Ana', descripcion: 'Algo suelto', precio: '1000', forma_pago: 'Efectivo', serie: '', cantidad: 1 })] });
    const put0 = axios.put;   // (el del simulador: adentro del cambio, axios.put es el cambio mismo)
    await conConsola(() => conAxios({ put: (u, b, x) => (enHoja(u, 'VENTAS_ACCESORIOS') ? Promise.reject(rechazo()) : put0(u, b, x)) }, () => O.toca('vr_ok')));
    assert.match(O.texto(), /^⚠️ <b>Venta a medias<\/b>[\s\S]*⚠️ No bajé el stock: no encontré UN solo producto/);
    await O.toca('vr_ok');
    assert.match(O.texto(), /^✅ <b>Terminé la venta que quedó a medias<\/b> \(es la misma: no es otra venta\)\n[\s\S]*\n\n⚠️ No bajé el stock: no encontré UN solo producto/);   // (ronda 11, (F))
    assert.deepStrictEqual([ventas().length, stockDe('A01')], [1, 5]);
  }],

  ['el traslado lee la planilla: si no puede, no traslada; el HISTORIAL anota el stock REAL (no el del cache)', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op);
    const conf = sesion(op, 'MOV_TRANSF_CONF', { numero_serie: 'A01', ubic_actual: 'local', destino: 'galpon', marca: 'Bell', modelo: 'Casco Sport' });
    await base(op, a1, { SESIONES: [conf] });
    aMano(3);
    await conConsola(() => conAxios({ get: (u, o) => (enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : get0(u, o)) }, () => O.toca('transf_ok')));
    assert.strictEqual(O.texto(), '⚠️ No pude leer STOCK en la planilla (Google no contestó): no trasladé <b>Bell Casco Sport</b>. Probá de nuevo en un rato.');
    assert.strictEqual(sim.filas('STOCK')[0].ubicacion, 'local');
    await base(op, a1, { SESIONES: [conf] });
    aMano(3);
    await O.toca('transf_ok');
    assert.match(O.texto(), /transferido a <b>galpon<\/b>/);
    assert.deepStrictEqual([sim.filas('STOCK')[0].ubicacion, String(sim.filas('HISTORIAL')[0].cantidad)], ['galpon', '3']);
  }],
]);
