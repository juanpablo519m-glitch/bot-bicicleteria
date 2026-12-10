'use strict';
// LA OPERACION ANOTADA, parte 3b (ronda 8 de la auditoria del stock, 25/11/2026, decision del director "UNA SOLA MANO Y UN NOMBRE PROPIO"):
//  - EL NOMBRE PROPIO: el id de cada operacion es al azar y es su marca en STOCK, VENTAS y COMPRAS (con la columna id_operacion: solo por el id); sin la
//    columna, la hora y los datos como ultimo recurso, y ante DOS candidatos el bot no decide: le pregunta a un admin (lib/operacion-ambigua.js).
//  - UNA SOLA MANO: cada operacion lleva su dueno (el proceso) y su latido (lib/dueno.js); un proceso no retoma la de otro proceso vivo: la retiene y la vigila
//    hasta que el otro la suelte o deje de latir; el que se apaga suelta las suyas.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-3b
const { sim, assert, axios, cache, persona, acc, bici, sesion, stockDe, datosDe, sesionDe, como, conAxios, conConsola, processUpdate, revisaYDecide } = require('./ayudas');
const { HEADERS, refreshCache, sortStock } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar, alApagar } = require('../lib/arranque');
const { ventaRetenida, ventasRetenidas, leerMarca, olvidarRetenidas, rearmarRetenidas } = require('../lib/venta-retenidas');
const { PROCESO, latirMisOperaciones } = require('../lib/dueno');
const { horaParaEscribir } = require('../lib/marca');
const { releerSesiones } = require('../lib/sesiones');
const { now, horaDentroDe } = require('../lib/utils');

const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const SIM = { get: axios.get, put: axios.put };
const esperar = ms => new Promise(r => require('timers').setTimeout(r, ms));
const foto = () => { const out = {}; for (const h of Object.keys(HEADERS)) out[h] = JSON.parse(JSON.stringify((sim.hojas[h] || []).slice(1))); return out; };
const T = '20-11-2026 10:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
/** Una operacion anotada en SESIONES (como la deja lib/operacion.js). */
const opDe = (extra = {}) => ({ id: `OP-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`, estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida de Bell Casco Sport a Ana', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, ...extra });
const stockDeOp = { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4 };
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: '01-01-2026 10:00:00' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const renglon = (u, extra = {}) => ({ fecha: T, nombre: 'Ana', descripcion: 'Bell Casco Sport', precio: '15000', forma_pago: 'Efectivo', operador: u.nombre, factura_realizada: '', ...extra });
const conColumna = hoja => { sim.hojas[hoja][0][HEADERS[hoja].length] = 'id_operacion'; return refreshCache(); };
/** El renglon de SESIONES de ese usuario en la planilla, con su operacion cambiada (lo que escribe OTRO proceso). */
function enLaPlanilla(u, cambiar) {
  const fila = sim.hojas.SESIONES.find(r => String(r[0]) === String(u.telegram_id) && r[1]);
  const d = JSON.parse(fila[2]); d.op = cambiar(d.op); fila[2] = JSON.stringify(d);
}
const COMPRA = { productos: [{ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 2, precio_unitario: '100', rodado: '' }], ubicacion: 'local', driveUrl: null };
const fila = (extra = {}) => ({ fecha: T, tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: '2', precio_unitario: '100', rodado: '', ubicacion: 'local', estado: 'pendiente', foto_drive: '', ...extra });

sim.correr([
  ['EL NOMBRE PROPIO: el id es al azar; con la columna id_operacion en STOCK la venta y el traslado dejan su id; ordenar STOCK lo lleva con su fila; sin la columna, ni se escribe ni queda en el cache', async () => {
    const u = persona('operador'), ad = persona('administrador'), U = como(u), A = como(ad);
    await sim.planilla({ USUARIOS: [u, ad], STOCK: [acc({ numero_serie: 'A01', marca: 'Zeta', stock_actual: 5 }), acc({ numero_serie: 'A02', marca: 'Alfa', stock_actual: 3 }), acc({ numero_serie: 'A03', marca: 'Alfa', stock_actual: 1 })], HISTORIAL: [], VENTAS_ACCESORIOS: [],
      SESIONES: [sesion(u, 'VRAP_CONF', VR), sesion(ad, 'MOV_TRANSF_CONF', { numero_serie: 'A02', ubic_actual: 'local', destino: 'galpon', marca: 'Alfa', modelo: 'X' })] });
    await conColumna('STOCK');
    await U.toca('vrap_ok_A01');
    await A.toca('transf_ok');
    const [a1, a2] = ['A01', 'A02'].map(s => sim.filas('STOCK').find(f => f.numero_serie === s).id_operacion);
    assert.ok(/^OP-[0-9a-f]{12}$/.test(a1) && /^OP-[0-9a-f]{12}$/.test(a2) && a1 !== a2, `${a1} ${a2}`);
    await sortStock();
    assert.deepStrictEqual(sim.filas('STOCK').map(f => [f.numero_serie, f.id_operacion]), [['A02', a2], ['A03', ''], ['A01', a1]], 'cada id sigue con su producto');
    await base([u], { SESIONES: [sesion(u, 'VRAP_CONF', VR)] });
    await U.toca('vrap_ok_A01');
    assert.deepStrictEqual([sim.hojas.STOCK[1].length, 'id_operacion' in cache.stock[0], stockDe('A01')], [HEADERS.STOCK.length, false, 4], 'sin la columna: A..S, y el cache no la inventa');
  }],

  ['COMPRAS con la columna id_operacion: cada renglon lleva "<id>#<n>"; si Google no contesta pero el renglon llego, el reintento lo reconoce por su id y no lo repite', async () => {
    const u = persona('operador'), U = como(u);
    await base([u], { SESIONES: [sesion(u, 'FACT_PROV_CONF', { ...COMPRA, productos: [...COMPRA.productos, { tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 2 }] })] });
    sim.hojas.COMPRAS[0][HEADERS.COMPRAS.length] = 'id_operacion';
    let una = false;
    await conConsola(() => conAxios({ put: async (u2, b, o) => { const r = await SIM.put(u2, b, o); if (!una && enHoja(u2, 'COMPRAS')) { una = true; throw rechazo(); } return r; } }, () => U.toca('fprov_ok')));
    assert.match(U.texto(), /^❌ No pude confirmar que quedaron todos los productos en COMPRAS/);
    await U.toca('op_terminar');
    const filas = sim.filas('COMPRAS'), id = datosDe(u).op;
    assert.deepStrictEqual([filas.length, filas.map(f => f.id_operacion.replace(/^OP-[0-9a-f]{12}/, 'OP')), id], [2, ['OP#1', 'OP#2'], undefined]);
    assert.match(U.texto(), /^✅ <b>2 producto\(s\)<\/b> guardados/);
  }],

  ['COMPRAS sin la columna: si a la hora de la carga hay renglones de OTRA (o mas de los suyos), no decide: pregunta a un admin; "No, falta" los escribe, "Si, ya esta" no escribe nada', async () => {
    const u = persona('operador'), ad = persona('administrador'), U = como(u), A = como(ad);
    const abierta = { ...COMPRA, op: opDe({ estado: 'FACT_PROV_CONF', boton: 'fprov_ok', que: 'la carga de 1 producto(s) en COMPRAS' }) };
    // (1) a esa hora hay un renglon de otro producto: puede ser de otra carga del mismo segundo
    await base([u, ad], { COMPRAS: [fila({ modelo: 'Otro' })], SESIONES: [sesion(u, 'FACT_PROV_CONF', abierta)] });
    await U.toca('op_terminar');
    assert.match(U.texto(), /^⏸️ Quedó esperando: no puedo saber si sus productos ya están en COMPRAS/);
    assert.deepStrictEqual(sim.botonesDe(A.ultimo()), [`opdec_${u.telegram_id}_COMPRAS_si`, `opdec_${u.telegram_id}_COMPRAS_no`, 'main_menu']);
    await U.toca('main_menu');
    assert.match(U.texto(), /espera que un admin decida/);
    await A.toca(`opdec_${u.telegram_id}_COMPRAS_no`);
    assert.deepStrictEqual([sim.filas('COMPRAS').length, sesionDe(u).estado], [2, ''], 'escribio el suyo');
    // (2) a esa hora estan DOS renglones iguales al suyo y el escribe uno: el admin dice que ya esta
    await base([u, ad], { COMPRAS: [fila(), fila()], SESIONES: [sesion(u, 'FACT_PROV_CONF', abierta)] });
    await U.toca('op_terminar');
    await A.toca(`opdec_${u.telegram_id}_COMPRAS_si`);
    assert.deepStrictEqual([sim.filas('COMPRAS').length, sesionDe(u).estado], [2, '']);
    // (3) es un reintento y COMPRAS no se puede leer: no escribe a ciegas
    await base([u, ad], { COMPRAS: [], SESIONES: [sesion(u, 'FACT_PROV_CONF', abierta)] });
    sim.fallarLectura.add('COMPRAS');
    await conConsola(() => U.toca('op_terminar'));
    assert.deepStrictEqual([sim.filas('COMPRAS').length, datosDe(u).op.fase], [0, 'reintentar']);
  }],

  ['VENTAS sin la columna: DOS renglones iguales (hora, operador, cliente y descripcion) -> no elige; el admin decide. "Si" cierra sin escribir; "No" lo escribe; si eso no se confirma, se vuelve a preguntar', async () => {
    const u = persona('operador'), ad = persona('administrador'), otro = persona('operador'), U = como(u), A = como(ad), X = como(otro);
    // (ronda 14, sondas H1-H4 del revisor r13: un stockHecho sin prueba ya no es "ya bajo" -va a verificar-; esta prueba es de VENTAS, asi que su stock ya bajo
    // CON prueba: la nota que escribio el bot al bajarlo, confirmada por Google)
    const abierta = { ...VR, op: opDe({ stock: stockDeOp, stockHecho: { p: P, antes: 5, queda: 4, por: 'google' } }) };
    await base([u, ad, otro], { VENTAS_ACCESORIOS: [renglon(u), renglon(u)], SESIONES: [sesion(u, 'VRAP_CONF', abierta)] });
    await U.toca('op_terminar');
    assert.match(U.texto(), /^⏸️ Quedó esperando: no puedo saber si su renglón ya está en VENTAS_ACCESORIOS para la venta rápida/);
    assert.match(A.texto(), /^❓ <b>operador \d+<\/b>: no puedo saber/);
    await X.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_si`);
    assert.strictEqual(X.texto(), 'Sin permiso.');
    await conConsola(() => conAxios({ put: (u2, b, o) => (enHoja(u2, 'SESIONES') ? Promise.reject(rechazo()) : SIM.put(u2, b, o)) }, () => A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_si`)));
    assert.match(A.texto(), /^❌ No pude anotar tu respuesta/);
    await A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_si`);
    assert.match(A.texto(), /^✅ Anotado: ya estaba/);
    assert.deepStrictEqual([ventas().length, stockDe('A01'), sesionDe(u).estado], [2, 5, ''], 'no escribio otro ni toco el stock');
    assert.match(U.texto(), /^✅ <b>Terminé la venta que quedó a medias/);   // (ronda 11, (F))
    await A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_si`);
    assert.match(A.texto(), /^ℹ️ Esa pregunta ya no está/);
    // "No, falta": lo escribe; y si Google no confirma, la decision no se usa de nuevo: se vuelve a preguntar
    await base([u, ad], { VENTAS_ACCESORIOS: [renglon(u), renglon(u)], SESIONES: [sesion(u, 'VRAP_CONF', abierta)] });
    await U.toca('op_terminar');
    await conConsola(() => conAxios({ put: (u2, b, o) => (enHoja(u2, 'VENTAS_ACCESORIOS') ? Promise.reject(rechazo()) : SIM.put(u2, b, o)) }, () => A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_no`)));
    assert.deepStrictEqual([ventas().length, datosDe(u).op.fase, datosDe(u).op.decisiones], [2, 'reintentar', undefined]);
    await U.toca('op_terminar');
    assert.match(U.texto(), /^⏸️ Quedó esperando/);
    await A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_no`);
    assert.deepStrictEqual([ventas().length, sesionDe(u).estado], [3, '']);
    // (ronda 14, sonda H3 del revisor r13) la misma con su "ya bajo" SIN prueba (reconocido por la hora): el "Si" de VENTAS no la da por terminada como "ya habia
    // bajado": queda A VERIFICAR, el stock no se toca y el producto queda retenido para que un admin lo decida con el numero a la vista
    await base([u, ad], { VENTAS_ACCESORIOS: [renglon(u), renglon(u)], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stock: stockDeOp, stockHecho: { p: P, antes: 5, queda: 4 } }) })] });
    await U.toca('op_terminar');
    await A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_si`);
    assert.match(U.texto(), /^⚠️ <b>Venta a verificar<\/b>/);
    assert.deepStrictEqual([ventas().length, stockDe('A01'), sesionDe(u).estado, Boolean(ventaRetenida('A01'))], [2, 5, '', true]);
    // su renglon (el que ya estaba, sin marca) RECIBE la marca: un reinicio la vuelve a retener (si no, A01 quedaba libre sin que nadie decidiera su stock)
    assert.deepStrictEqual(ventas().map(f => leerMarca(f.descripcion)), [{ serie: 'A01', cantidad: 1, antes: 5, queda: 4 }, null], 'uno solo marcado');
    olvidarRetenidas(); await rearmarRetenidas();
    assert.ok(ventaRetenida('A01'), 'rearmada desde su renglon');
    // los dos ya marcados (de otro intento): no se marca dos veces
    const marcado = renglon(u, { descripcion: 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)' });
    await base([u, ad], { VENTAS_ACCESORIOS: [marcado, marcado], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stock: stockDeOp, stockHecho: { p: P, antes: 5, queda: 4 } }) })] });
    await U.toca('op_terminar');
    await A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_si`);
    assert.deepStrictEqual([ventas().map(f => f.descripcion), stockDe('A01'), sesionDe(u).estado], [[marcado.descripcion, marcado.descripcion], 5, '']);
    // y si la marca no se puede escribir (Google no contesta), la operacion NO se cierra: sigue abierta y se reintenta
    await base([u, ad], { VENTAS_ACCESORIOS: [renglon(u), renglon(u)], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stock: stockDeOp, stockHecho: { p: P, antes: 5, queda: 4 } }) })] });
    await U.toca('op_terminar');
    await conConsola(() => conAxios({ put: (u2, b, o) => (enHoja(u2, 'VENTAS_ACCESORIOS') ? Promise.reject(rechazo()) : SIM.put(u2, b, o)) }, () => A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_si`)));
    assert.deepStrictEqual([ventas().map(f => leerMarca(f.descripcion)), stockDe('A01'), sesionDe(u).estado], [[null, null], 5, 'VRAP_CONF'], 'sin la marca no se cierra');
  }],

  ['STOCK sin la columna: DOS operaciones abiertas con la misma marca en la fila -> ninguna se da por hecha; (ronda 12) las dos pasan A VERIFICAR y un admin decide cada una con el stock a la vista', async () => {
    const u1 = persona('operador'), u2 = persona('administrador'), u3 = persona('operador'), ad = persona('administrador'), U1 = como(u1), U2 = como(u2), U3 = como(u3), A = como(ad);
    await base([u1, u2, u3, ad], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: opDe({ stock: stockDeOp }) }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto', op: opDe({ stock: stockDeOp, que: 'la venta de Beto' }) }), sesion(u3, 'VRAP_CONF', { ...VR, nombre: 'Carla' })] });
    sim.hojas.STOCK[1][HEADERS.STOCK.indexOf('stock_actual')] = 4; sim.hojas.STOCK[1][HEADERS.STOCK.indexOf('ultima_actualizacion')] = T;
    await U3.toca('vrap_ok_A01');
    assert.deepStrictEqual([datosDe(u1).op.ambigua, datosDe(u2).op.ambigua, stockDe('A01')], ['STOCK', 'STOCK', 3], 'la de Carla se hizo; las otras dos esperan');
    await U1.toca('op_terminar');
    assert.match(U1.texto(), /^⚠️ <b>Venta a verificar<\/b>/);
    await U2.toca('op_terminar');
    assert.deepStrictEqual(sim.botonesDe(U2.ultimo()), ['vver_A01', 'main_menu'], 'un admin que la hizo la revisa el mismo');
    assert.deepStrictEqual([ventas().length, ventasRetenidas('A01').length, stockDe('A01')], [3, 2, 3], 'las dos anotadas marcadas y retenidas: nada se bajo a ciegas');
    assert.match(await revisaYDecide(A, 'A01', 'y'), /📦 STOCK dice AHORA <b>3<\/b>/);   // (la de Ana ya habia bajado)
    assert.match(await revisaYDecide(A, 'A01', 'b'), /📦 STOCK dice AHORA <b>3<\/b>/);   // (la de Beto no)
    assert.deepStrictEqual([ventas().length, stockDe('A01'), sesionDe(u1).estado, sesionDe(u2).estado, ventaRetenida('A01')], [3, 2, '', '', undefined], 'Carla, Ana (ya habia bajado) y Beto (bajado ahora)');
  }],

  ['la marca en STOCK sin la columna: nunca la hora que la fila ya tiene ni la suya si quedo pisada (la del segundo siguiente); una venta a verificar con esa marca la lleva en su renglon y se resuelve con ella', async () => {
    const ahora = now();
    assert.strictEqual(horaParaEscribir({ ultima_actualizacion: 'x', id_operacion: '' }, { ts: ahora }), ahora, 'con la columna: la suya');
    assert.strictEqual(horaParaEscribir({ ultima_actualizacion: 'x' }, { ts: T }), T);
    const igual = horaDentroDe(0), x = horaParaEscribir({ ultima_actualizacion: igual }, { ts: igual });
    assert.ok(x && x !== igual, `la fila ya tiene su hora: otra (${x})`);
    const m0 = horaDentroDe(0), m1 = horaDentroDe(1), pis = horaParaEscribir({ ultima_actualizacion: m1 }, { ts: T, stock: { marca: m0, pisada: true } });
    assert.ok(pis && ![m0, m1, T].includes(pis), `pisada: ni la suya ni la de la fila (${pis})`);
    // la venta: STOCK tiene la hora de este segundo (la de la venta): su marca es otra, no se confirma, queda a verificar con esa marca en el renglon
    const u = persona('operador'), ad = persona('administrador'), U = como(u), A = como(ad);
    await sim.planilla({ USUARIOS: [u, ad], STOCK: [bici()], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [], HISTORIAL: [], MOVIMIENTOS_PENDIENTES: [], SESIONES: [sesion(u, 'VRAP_CONF', { numero_serie: 'B01', descripcion: 'Raleigh Mojave 2.0', precio: 300000, nombre: 'Ana', forma_pago: 'Efectivo' })] });
    while (new Date().getMilliseconds() > 300) await esperar(5);
    sim.hojas.STOCK[1][HEADERS.STOCK.indexOf('ultima_actualizacion')] = now();
    await refreshCache();
    let lecturas = 0;
    await conConsola(() => conAxios({ put: (u2, b, o) => (enHoja(u2, 'STOCK') ? Promise.reject(rechazo()) : SIM.put(u2, b, o)), get: (u2, o) => (enHoja(u2, 'STOCK') && ++lecturas >= 2 ? Promise.reject(rechazo()) : SIM.get(u2, o)) }, () => U.toca('vrap_ok_B01')));
    const r = sim.filas('VENTAS_BICICLETAS')[0], m = leerMarca(r.descripcion);
    assert.ok(m && m.marca && m.marca !== r.fecha, r.descripcion);
    await sim.planilla({ ...foto(), USUARIOS: [u, ad] });
    assert.deepStrictEqual([ventaRetenida('B01').ts, ventaRetenida('B01').fecha], [m.marca, r.fecha], 'rearmada con su marca');
    await revisaYDecide(A, 'B01', 'b');   // (ronda 12: el admin decide con el numero a la vista)
    assert.match(A.texto(), /^✅ Anotado: bajé <b>B01<\/b> de 1 a 0/);
    assert.match(sim.filas('VENTAS_BICICLETAS')[0].descripcion, /\(stock verificado por admin: no había bajado; lo bajó\)$/);
  }],

  ['UNA SOLA MANO: la operacion de OTRO proceso vivo no se retoma: se retiene y se vigila; el que toca recibe que la termina el bot anterior; cuando el otro la suelta, se retoma y se libera', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), ad = persona('administrador'), U1 = como(u1), U2 = como(u2), A = como(ad);
    const ajena = opDe({ stock: stockDeOp, dueno: 'P-otro', latido: Date.now() });
    await base([u1, u2, ad], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: ajena }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto' })] });
    const r = await arrancar({ refreshCache: () => {}, processUpdate, tgSend, vigilaMs: 30 });
    assert.deepStrictEqual([r.retomadas, r.ajenas, Boolean(ventaRetenida('A01') && ventaRetenida('A01').abierta)], [0, [String(u1.telegram_id)], true]);
    await U1.toca('main_menu');
    assert.match(U1.texto(), /la está terminando el bot anterior/);
    await U2.toca('vrap_ok_A01');
    assert.match(U2.texto(), /no se vende/);
    await revisaYDecide(A, 'A01', 'b');
    assert.match(A.texto(), /^✅ Anotado: bajé <b>A01<\/b> de 5 a 4 .*\nYa se puede vender y trasladar <b>A01<\/b>\./, 'ronda 10: Revisar resuelve siempre (ronda 12: lo decide el admin; al retomarla no baja otra vez)');
    // (una vuelta de la vigilancia no puede leer: sigue esperando. Se espera a esa vuelta que falla Y a una que lee bien despues -las dos lecturas de SESIONES-, no 80 ms)
    const antes = sim.lecturasDe('SESIONES');
    sim.fallarLectura.add('SESIONES');
    await sim.esperarQue(() => sim.lecturasDe('SESIONES') >= antes + 2 && !sim.fallarLectura.has('SESIONES'), 'la vigilancia leyo SESIONES dos veces (una fallo)');
    await sim.esperarRed();
    assert.strictEqual(ventas().length, 0);
    enLaPlanilla(u1, op => ({ ...op, dueno: '' }));   // el otro proceso se apago y la solto
    await r.vigilancia; await sim.esperarRed();
    assert.deepStrictEqual([ventas().length, stockDe('A01'), sesionDe(u1).estado, ventaRetenida('A01')], [1, 4, '', undefined], 'retomada una vez y el producto libre');
    await U2.toca('vrap_ok_A01');
    assert.deepStrictEqual([ventas().length, stockDe('A01')], [2, 3]);
  }],

  ['UNA SOLA MANO: una operacion de otro proceso que dejo de latir (se murio) se retoma enseguida; las de este proceso laten; al apagarse, este suelta las suyas', async () => {
    const u1 = persona('operador'), u2 = persona('operador');
    const muerta = opDe({ stock: stockDeOp, dueno: 'P-muerto', latido: Date.now() - 5 * 60 * 1000 });
    await base([u1, u2], { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: muerta })] });
    const r = await arrancar({ refreshCache: () => {}, processUpdate, tgSend });
    await sim.esperarRed();
    // (ronda 11, (A): sin la columna, nada prueba que su intento no llego: se retoma enseguida y queda A VERIFICAR -no baja sola-)
    assert.deepStrictEqual([r.retomadas, r.ajenas, ventas().length, stockDe('A01'), Boolean(ventaRetenida('A01'))], [1, [], 1, 5, true]);
    // una de este proceso, abierta: late y, al apagarse, la suelta
    await base([u1, u2], { SESIONES: [sesion(u2, 'VRAP_CONF', { ...VR, op: opDe({ dueno: PROCESO, latido: 1 }) })] });
    await latirMisOperaciones(); await sim.esperarRed();
    assert.ok(datosDe(u2).op.latido > Date.now() - 5000, 'latio');
    const salidas = [];
    await conConsola(() => alApagar({ close: () => {} }, c => salidas.push(c), 50)());
    await sim.esperarRed();
    const enPlanilla = JSON.parse(sim.filas('SESIONES').find(s => String(s.telegram_id) === String(u2.telegram_id) && s.estado).datos).op;
    assert.deepStrictEqual([salidas, enPlanilla.dueno], [[0], ''], 'suelta: el proceso nuevo la retoma enseguida');
    assert.strictEqual(await releerSesiones([String(u2.telegram_id)]), true);
    sim.fallarLectura.add('SESIONES');
    assert.strictEqual(await releerSesiones([String(u2.telegram_id)]), false);
  }],

  ['VENTAS sin la columna, en el PRIMER intento: Google no contesta y al releer hay DOS renglones iguales (el suyo llego y ya habia otro igual del mismo segundo): pregunta', async () => {
    const u = persona('operador'), ad = persona('administrador'), U = como(u), A = como(ad);
    while (new Date().getMilliseconds() > 300) await esperar(5);
    await base([u, ad], { VENTAS_ACCESORIOS: [renglon(u, { fecha: now() })], SESIONES: [sesion(u, 'VRAP_CONF', VR)] });
    await conConsola(() => conAxios({ put: async (u2, b, o) => { const r = await SIM.put(u2, b, o); if (enHoja(u2, 'VENTAS_ACCESORIOS')) throw rechazo(); return r; } }, () => U.toca('vrap_ok_A01')));
    assert.match(U.texto(), /^⏸️ Quedó esperando: no puedo saber si su renglón ya está en VENTAS_ACCESORIOS/);
    assert.deepStrictEqual([ventas().length, stockDe('A01'), datosDe(u).op.ambigua], [2, 4, 'VENTAS_ACCESORIOS']);
    await A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_si`);
    assert.deepStrictEqual([ventas().length, stockDe('A01'), sesionDe(u).estado], [2, 4, '']);
    await A.toca('opdec_roto');
    assert.match(A.texto(), /^ℹ️ Esa pregunta ya no está/);
  }],

  ['la venta a verificar con la columna id_operacion en VENTAS: al arrancar se rearma con el id de su operacion (y Revisar venta mira ese id en STOCK)', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    await sim.planilla({ USUARIOS: [u, ad], STOCK: [bici({ id_operacion: 'OP-aaaaaaaaaaaa' })], HISTORIAL: [], MOVIMIENTOS_PENDIENTES: [], VENTAS_ACCESORIOS: [],
      VENTAS_BICICLETAS: [{ fecha: T, nombre: 'Ana', descripcion: 'Raleigh Mojave 2.0 (⚠️ verificar stock: B01, 1 de 1 a 0)', precio: '300000', forma_pago: 'Efectivo', operador: u.nombre, factura_realizada: '', id_operacion: 'OP-aaaaaaaaaaaa' }] });
    sim.hojas.VENTAS_BICICLETAS[0][HEADERS.VENTAS_BICICLETAS.length] = 'id_operacion';
    sim.hojas.VENTAS_BICICLETAS[1][HEADERS.VENTAS_BICICLETAS.length] = 'OP-aaaaaaaaaaaa';
    sim.hojas.STOCK[0][HEADERS.STOCK.length] = 'id_operacion';
    sim.hojas.STOCK[1][HEADERS.STOCK.length] = 'OP-aaaaaaaaaaaa';
    sim.hojas.STOCK[1][HEADERS.STOCK.indexOf('stock_actual')] = 0;
    olvidarRetenidas(); await refreshCache(); await rearmarRetenidas();   // (el reinicio, con las columnas que la planilla tiene)
    assert.strictEqual(ventaRetenida('B01').op, 'OP-aaaaaaaaaaaa');
    await A.toca('vver_B01');
    assert.match(A.texto(), /^✅ Verificado por su id: la fila de <b>B01<\/b> tiene la marca de esa venta, así que el stock ya había bajado \(STOCK dice 0\)/);
  }],

  ['sin ningun admin activo (USUARIOS sin leer), el aviso del arranque le llega al de la configuracion', async () => {
    const u = persona('operador');
    await base([u]);
    sim.fallarLectura.add('VENTAS_ACCESORIOS');
    await conConsola(() => arrancar({ refreshCache: () => {}, processUpdate, tgSend }));
    await sim.esperarRed();
    assert.match(sim.ultimo(1).text, /no pude releer VENTAS_ACCESORIOS/);
  }],
]);
