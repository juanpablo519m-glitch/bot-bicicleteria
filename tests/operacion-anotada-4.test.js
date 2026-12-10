'use strict';
// LA OPERACION ANOTADA, parte 4 (ronda 9 de la auditoria del stock, 25/11/2026; hallazgos del revisor nuevo r8, sondas P1, P2, P2b, P6 y P6b):
//  - UNA SOLA DEFINICION de "la pestana tiene la columna id_operacion": la de lib/sheets.js columnasDe (su titulo justo despues de los de HEADERS: T de STOCK,
//    H de VENTAS_*, N de COMPRAS). Con el titulo en otro lado, el bot ni la escribe ni la lee (antes la leia y no la escribia: descontaba y anotaba dos veces).
//  - Una fila con el id VACIO (un renglon de antes de agregar la columna) se reconoce por la hora y los datos (el ultimo recurso): nunca se da por "no esta".
//  - TODA SALIDA de una operacion suelta el producto que el arranque le retenia: terminada, retomada con el stock ya bajado, contestada por un admin, terminada
//    por el otro proceso. (El servicio del VPS pasa a stop-first: dos procesos a la vez ya no se prueban aca -lib/dueno.js-.)
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-4
const { sim, assert, cache, persona, acc, sesion, stockDe, datosDe, sesionDe, como, conConsola, processUpdate, revisaYDecide } = require('./ayudas');
const { HEADERS, refreshCache } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { ventaRetenida, retenerDeOperaciones } = require('../lib/venta-retenidas');
const { tomarOperacion } = require('../lib/operacion');
const { horaDe } = require('../lib/marca');

const T = '20-11-2026 10:00:00';
const VIEJA = '01-01-2026 10:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: `OP-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`, estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida de Bell Casco Sport a Ana', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', ...extra });
const stockDeOp = { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T };
const base = (usuarios, stock, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: stock, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const renglon = (u, extra = {}) => ({ fecha: T, nombre: 'Ana', descripcion: 'Bell Casco Sport', precio: '15000', forma_pago: 'Efectivo', operador: u.nombre, factura_realizada: '', ...extra });
const ponerEnStock = (campo, valor) => { sim.hojas.STOCK[1][HEADERS.STOCK.indexOf(campo)] = valor; };
/** Pone el titulo id_operacion en la fila 1 de esa hoja, `corrida` columnas despues de su lugar (0: su lugar; 1: la siguiente, con "notas" en el suyo). */
const columnaId = (hoja, corrida = 0) => { if (corrida) sim.hojas[hoja][0][HEADERS[hoja].length] = 'notas'; sim.hojas[hoja][0][HEADERS[hoja].length + corrida] = 'id_operacion'; };
const arranca = (vigilaMs) => conConsola(() => arrancar({ refreshCache: () => {}, processUpdate, tgSend, vigilaMs })).then(async () => sim.esperarRed());
/** Arranca y devuelve lo que devolvio arrancar (con su vigilancia). */
async function arrancaCon(vigilaMs) { let r; await conConsola(async () => { r = await arrancar({ refreshCache: () => {}, processUpdate, tgSend, vigilaMs }); }); return r; }
/** El renglon de SESIONES de ese usuario en la planilla, con su operacion cambiada (lo que escribe OTRO proceso). null: la cierra. */
function enLaPlanilla(u, cambiar) {
  const fila = sim.hojas.SESIONES.find(r => String(r[0]) === String(u.telegram_id));
  if (!cambiar) { fila[1] = ''; fila[2] = '{}'; return; }
  const d = JSON.parse(fila[2]); d.op = cambiar(d.op); fila[2] = JSON.stringify(d);
}
const COMPRA = { productos: [{ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 2, precio_unitario: '100', rodado: '' }], ubicacion: 'local', driveUrl: null };
const compra = (extra = {}) => ({ fecha: T, tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: '2', precio_unitario: '100', rodado: '', ubicacion: 'local', estado: 'pendiente', foto_drive: '', ...extra });

sim.correr([
  // ── UNA SOLA DEFINICION DE LA COLUMNA ─────────────────────────────────────────────────────────────────────────────────────────────────────
  ['P6. id_operacion en U de STOCK (T ocupada): no cuenta como columna; la venta cortada despues de bajar el stock se retoma por la hora y NO descuenta otra vez', async () => {
    const u = persona('operador');
    await base([u], 4, { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ fase: 'en-curso', stock: stockDeOp }) })] });
    ponerEnStock('ultima_actualizacion', T);
    columnaId('STOCK', 1);
    const dicho = await conConsola(() => refreshCache());
    assert.ok(!('id_operacion' in cache.stock[0]), 'el cache no lee una columna que el bot no escribe');
    assert.deepStrictEqual(dicho.warn.filter(l => /id_operacion/.test(l)), ['[columnas] STOCK tiene el titulo id_operacion en la columna U: el bot la usa solo en T (justo despues de las suyas); esa no la lee ni la escribe.'],'se avisa en el registro');
    assert.deepStrictEqual((await conConsola(() => refreshCache())).warn, [], 'una sola vez');
    await arranca();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sim.hojas.STOCK[1][20] ?? ''], [4, 1, ''], 'una sola baja, un renglon, y la U no se escribe');
  }],

  ['P6b. id_operacion en I de VENTAS_ACCESORIOS (H ocupada): el renglon que ya estaba se reconoce por la hora y los datos y no se escribe de nuevo', async () => {
    const u = persona('operador');
    await base([u], 4, { VENTAS_ACCESORIOS: [renglon(u)], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stockHecho: { p: P, antes: 5, queda: 4 }, stock: stockDeOp }) })] });
    columnaId('VENTAS_ACCESORIOS', 1);
    await conConsola(() => refreshCache());
    await arranca();
    assert.deepStrictEqual([ventas().length, stockDe('A01'), sesionDe(u).estado], [1, 4, '']);
  }],

  // ── EL ID VACIO: EL ULTIMO RECURSO, NUNCA "NO ESTA" ──────────────────────────────────────────────────────────────────────────────────────────
  ['STOCK con la columna y el id VACIO (la venta bajo el stock antes de agregar la columna): se reconoce por la hora y no descuenta otra vez', async () => {
    const u = persona('operador');
    await base([u], 4, { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ fase: 'en-curso', stock: stockDeOp }) })] });
    ponerEnStock('ultima_actualizacion', T);
    columnaId('STOCK');
    await refreshCache();
    assert.strictEqual(cache.stock[0].id_operacion, '', 'precondicion: la columna esta y el id vacio');
    await arranca();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado], [4, 1, '']);
  }],

  // (ronda 11, (A) del director: el id VACIO -de antes de la columna- no prueba que no bajo: la retomada no baja sola, queda A VERIFICAR; con el id de OTRA, si:
  // operacion-anotada-6)
  ['STOCK con la columna y el id VACIO, sin su hora: nada prueba que no bajo -> A VERIFICAR (no baja sola; no escribe la fila)', async () => {
    const u = persona('operador');
    await base([u], 5, { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ fase: 'en-curso', stock: stockDeOp }) })] });
    columnaId('STOCK');
    await refreshCache();
    await arranca();
    assert.deepStrictEqual([stockDe('A01'), sim.filas('STOCK')[0].id_operacion, ventas().length, sesionDe(u).estado, Boolean(ventaRetenida('A01'))], [5, '', 1, '', true]);
  }],

  ['VENTAS con la columna y el id VACIO (el renglon se escribio antes de agregarla): se reconoce por la hora y los datos, no se escribe otro', async () => {
    const u = persona('operador');
    await base([u], 4, { VENTAS_ACCESORIOS: [renglon(u)], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stockHecho: { p: P, antes: 5, queda: 4 }, stock: stockDeOp }) })] });
    columnaId('VENTAS_ACCESORIOS');
    await refreshCache();
    await arranca();
    assert.deepStrictEqual([ventas().length, ventas()[0].id_operacion, sesionDe(u).estado], [1, '', '']);
  }],

  ['COMPRAS con la columna: los renglones de esta carga con el id VACIO (de antes de la columna) cuentan por la hora y el producto; los que tienen id, por el id', async () => {
    const u = persona('operador'), U = como(u);
    const dos = { ...COMPRA, productos: [...COMPRA.productos, { tipo: 'accesorio', marca: 'Bell', modelo: 'Guantes', cantidad: 1, precio_unitario: '50', rodado: '' }] };
    const op = opDe({ estado: 'FACT_PROV_CONF', boton: 'fprov_ok', que: 'la carga de 2 producto(s) en COMPRAS' });
    // (1) el primer renglon quedo sin id (antes de la columna); falta el segundo
    await base([u], 5, { COMPRAS: [compra()], SESIONES: [sesion(u, 'FACT_PROV_CONF', { ...dos, op })] });
    columnaId('COMPRAS');
    await U.toca('op_terminar');
    assert.deepStrictEqual(sim.filas('COMPRAS').map(f => [f.modelo, f.id_operacion]), [['Casco', ''], ['Guantes', `${op.id}#2`]], 'no repitio el que estaba sin id');
    // (2) uno con su id y otro sin id: los dos son de ella, no escribe nada
    await base([u], 5, { COMPRAS: [compra(), compra({ modelo: 'Guantes', cantidad: '1', precio_unitario: '50' })], SESIONES: [sesion(u, 'FACT_PROV_CONF', { ...dos, op })] });
    columnaId('COMPRAS');
    sim.hojas.COMPRAS[2][HEADERS.COMPRAS.length] = `${op.id}#2`;
    await U.toca('op_terminar');
    assert.deepStrictEqual([sim.filas('COMPRAS').length, sesionDe(u).estado], [2, '']);
    // (3) a esa hora, sin id, un renglon de OTRA carga: no decide (pregunta)
    await base([u], 5, { COMPRAS: [compra({ modelo: 'Otro' })], SESIONES: [sesion(u, 'FACT_PROV_CONF', { ...dos, op })] });
    columnaId('COMPRAS');
    await U.toca('op_terminar');
    assert.match(U.texto(), /^⏸️ Quedó esperando: no puedo saber si sus productos ya están en COMPRAS/);
    assert.strictEqual(sim.filas('COMPRAS').length, 1);
  }],

  // ── TODA SALIDA SUELTA SU PRODUCTO ────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['P1. la operacion de otro proceso vivo la TERMINA ese otro proceso: el producto que este retuvo al arrancar queda libre', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), U2 = como(u2);
    await base([u1, u2], 5, { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: opDe({ stock: stockDeOp, dueno: 'P-otro', latido: Date.now() }) }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto' })] });
    const r = await arrancaCon(30);
    assert.deepStrictEqual([r.ajenas, ventaRetenida('A01').abierta], [[String(u1.telegram_id)], true], 'precondicion: ajena y retenida');
    ponerEnStock('stock_actual', 4);
    sim.hojas.VENTAS_ACCESORIOS.push([T, 'Ana', 'Bell Casco Sport', '15000', 'Efectivo', u1.nombre, '']);
    enLaPlanilla(u1, null);
    await r.vigilancia; await sim.esperarRed();
    assert.strictEqual(ventaRetenida('A01'), undefined, 'libre: el otro la termino');
    await U2.toca('vrap_ok_A01');
    assert.deepStrictEqual([ventas().length, stockDe('A01')], [2, 3]);
  }],

  ['P1b. la de otro proceso termina y el usuario ya empezo OTRA (otro id): la vieja suelta su producto', async () => {
    const u1 = persona('operador');
    await base([u1], 5, { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: opDe({ stock: stockDeOp, dueno: 'P-otro', latido: Date.now() }) })] });
    const r = await arrancaCon(30);
    ponerEnStock('stock_actual', 4);
    enLaPlanilla(u1, op => ({ ...op, id: 'OP-nueva0000000', stock: undefined, que: 'otra cosa', latido: Date.now() }));
    let fin = false; r.vigilancia.then(() => { fin = true; });
    // (se espera a que la vigilancia SUELTE la vieja -el estado que se comprueba-, no un tiempo fijo; y despues, 120 ms mas con el reloj de verdad: sigue vigilando)
    await sim.esperarQue(() => ventaRetenida('A01') === undefined, 'la vigilancia suelta el producto de la vieja');
    await new Promise(res => require('timers').setTimeout(res, 120));
    assert.deepStrictEqual([ventaRetenida('A01'), fin], [undefined, false], 'la vieja se solto; la nueva (del otro, viva) se sigue vigilando');
    enLaPlanilla(u1, null);
    await r.vigilancia;
  }],

  ['P2. reinicio con una venta esperando a un admin (dos candidatos en STOCK): retenida mientras espera; el admin dice "si, ya bajo" -> (ronda 14) A VERIFICAR: lo decide con el numero a la vista y recien ahi queda libre', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), ad = persona('administrador'), U2 = como(u2), A = como(ad);
    await base([u1, u2, ad], 4, { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: opDe({ stock: stockDeOp, ambigua: 'STOCK', preguntada: true }) }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto' })] });
    await arranca();
    assert.strictEqual(ventaRetenida('A01').abierta, true, 'mientras espera al admin, retenida');
    await A.toca(`opdec_${u1.telegram_id}_STOCK_si`);
    // (ronda 14, sonda H4 del revisor r13: el "Si, ya bajo" de dos candidatos se contesta sin el numero a la vista -no es prueba; bajaba dos veces-: la venta
    // pasa A VERIFICAR y sigue retenida; el admin la decide con "Revisar venta")
    assert.deepStrictEqual([ventas().length, stockDe('A01'), sesionDe(u1).estado, Boolean(ventaRetenida('A01')), Boolean(ventaRetenida('A01').abierta)], [1, 4, '', true, false]);
    await revisaYDecide(A, 'A01', 'y');
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01')], [4, undefined]);
    await U2.toca('vrap_ok_A01');
    assert.deepStrictEqual([ventas().length, stockDe('A01')], [2, 3]);
  }],

  ['P2-no. el admin dice "no, falta": (ronda 12, Z2 del revisor r12) conserva su intento y pasa A VERIFICAR; "Revisar venta" le muestra el stock y el admin la baja una vez', async () => {
    const u1 = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([u1, ad], 5, { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: opDe({ stock: stockDeOp, ambigua: 'STOCK', preguntada: true }) })] });
    await arranca();
    await A.toca(`opdec_${u1.telegram_id}_STOCK_no`);
    assert.ok(sim.mensajesA(ad.telegram_id).some(m => /^✅ Anotado: faltaba\. Termino .+\. Su stock lo decidís con 🔄 Revisar venta: te muestro el número de ahora\.$/.test(m.text)));
    assert.deepStrictEqual([ventas().length, stockDe('A01'), sesionDe(u1).estado, Boolean(ventaRetenida('A01'))], [1, 5, '', true]);
    assert.match(await revisaYDecide(A, 'A01', 'b'), /📦 STOCK dice AHORA <b>5<\/b>/);
    assert.deepStrictEqual([ventas().length, stockDe('A01'), ventaRetenida('A01')], [1, 4, undefined]);
  }],

  ['P2b. la de un proceso que se murio (latido por vencer): otra venta le anota que ya bajo; al vencer, se retoma (ronda 14: A VERIFICAR -esa nota es por la hora-) y, decidida, el producto queda libre', async () => {
    const u1 = persona('operador'), u2 = persona('operador'), ad = persona('administrador'), U2 = como(u2), A = como(ad);
    await base([u1, u2, ad], 4, { SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: opDe({ fase: 'en-curso', stock: stockDeOp, dueno: 'P-muerto', latido: Date.now() }) }), sesion(u2, 'VRAP_CONF', { ...VR, nombre: 'Beto' })] });
    ponerEnStock('ultima_actualizacion', T);
    await refreshCache();
    const r = await arrancaCon(30);
    assert.deepStrictEqual(r.ajenas, [String(u1.telegram_id)], 'precondicion: ajena viva');
    await U2.toca('vrap_ok_A01');
    // (la vigilancia, que corre sola, vuelve a leer SESIONES cada 30 ms: el cache puede mostrar un instante la fila de antes de la nota; se espera a que muestre la nota)
    await sim.esperarQue(() => (datosDe(u1).op || {}).stockHecho, 'precondicion: la venta de Beto leyo la marca de Ana y le anoto que ya bajo');
    assert.ok(datosDe(u1).op.stockHecho, 'precondicion: la venta de Beto leyo la marca de Ana y le anoto que ya bajo');
    // (la vigilancia SIGUE viva entre vueltas mientras el latido vale: al menos dos lecturas de SESIONES despues del toque y la promesa sin terminar; antes lo daba el tiempo que tardaba el toque)
    const antesDeLeer = sim.lecturasDe('SESIONES');
    await sim.esperarQue(() => sim.lecturasDe('SESIONES') >= antesDeLeer + 2, 'la vigilancia vuelve a leer SESIONES mientras el latido vale', 5000);
    let termino = false; r.vigilancia.then(() => { termino = true; });
    await sim.esperarRed();
    assert.strictEqual(termino, false, 'la vigilancia no termina mientras el proceso ajeno late');
    enLaPlanilla(u1, op => ({ ...op, latido: Date.now() - 61000 }));   // (el latido vence: el proceso se murio)
    await r.vigilancia; await sim.esperarRed();
    // (ronda 14, sonda H2 del revisor r13: lo que le anoto la venta de Beto lo reconocio por la HORA -sin la columna id_operacion-: no es prueba, queda A VERIFICAR)
    assert.deepStrictEqual([sesionDe(u1).estado, Boolean(ventaRetenida('A01')), stockDe('A01')], ['', true, 4], 'retomada: a verificar, sin bajar de nuevo');
    await revisaYDecide(A, 'A01', 'y');
    assert.strictEqual(ventaRetenida('A01'), undefined, 'decidida: libre');
    await U2.toca('vrap_ok_A01');
    assert.deepStrictEqual([ventas().length, stockDe('A01')], [2, 3], 'la de Ana una vez (su stock ya habia bajado) y la de Beto');
  }],

  ['TODAS LAS SALIDAS: retomada y su marca por la hora (ronda 14: a verificar) / no habia bajado / sin stock -> libre; otra vez dudosa -> sigue a verificar; cerrada o "nada" sin pasar por la venta -> libre', async () => {
    const u = persona('operador'), U = como(u);
    const caso = async (stock, hora, extra = {}) => {
      await base([u], stock, { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ fase: 'en-curso', stock: stockDeOp, ...extra }) })] });
      ponerEnStock('ultima_actualizacion', hora);
      await refreshCache();
    };
    // retomada, su marca en la fila (por la HORA, sin la columna): (ronda 14, sonda H1 del revisor r13) no es prueba -> A VERIFICAR, sin bajar de nuevo
    await caso(4, T); await arranca();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, Boolean(ventaRetenida('A01').abierta)], [4, 1, false], 'su marca por la hora: a verificar');
    // retomada, sin su marca y el stock de antes: (ronda 11, (A)) sin la columna eso no prueba nada -> A VERIFICAR, deja de ser "abierta"
    await caso(5, VIEJA); await arranca();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, Boolean(ventaRetenida('A01').abierta)], [5, 1, false], 'stock de antes: a verificar');
    // retomada, sin su marca y el stock que ya no es el de antes (0): no se sabe si bajo -> A VERIFICAR (ronda 10: nunca baja sin prueba); deja de ser "abierta"
    await caso(0, VIEJA); await arranca();
    assert.deepStrictEqual([stockDe('A01'), ventas().length, Boolean(ventaRetenida('A01').abierta)], [0, 1, false], 'sin stock: a verificar');
    // una venta DUDOSA (no se supo si su stock bajo): el arranque la retiene A VERIFICAR (la resuelve un admin) y retomarla no la suelta
    await caso(5, VIEJA, { dudosa: true });
    await arranca();
    assert.deepStrictEqual([Boolean(ventaRetenida('A01')), Boolean(ventaRetenida('A01').abierta), stockDe('A01')], [true, false, 5], 'dudosa: a verificar');
    // la operacion se cierra (o termina en "nada") sin pasar por la venta: suelta lo que el arranque le retenia
    for (const salida of ['cerrar', 'nada']) {
      await caso(5, VIEJA);
      const ops = [datosDe(u).op];
      retenerDeOperaciones(ops, horaDe);
      assert.strictEqual(ventaRetenida('A01').abierta, true);
      const h = tomarOperacion(u.telegram_id, 'VRAP_CONF', 'vrap_ok_A01');
      if (salida === 'cerrar') await h.cerrar(); else { h.nada('', {}); await h.volver(); }
      h.soltar();
      assert.strictEqual(ventaRetenida('A01'), undefined, salida);
    }
    // "nada" de un reintento (la operacion sigue abierta): NO suelta
    await caso(5, VIEJA);
    retenerDeOperaciones([datosDe(u).op], horaDe);
    const h = tomarOperacion(u.telegram_id, 'VRAP_CONF', 'vrap_ok_A01');
    h.nada('VRAP_CONF', { ...h.datos, op: { ...h.info(), fase: 'reintentar' } }); await h.volver(); h.soltar();
    assert.strictEqual(ventaRetenida('A01').abierta, true, 'sigue abierta: sigue retenida');
    assert.ok(U);
  }],
]);
