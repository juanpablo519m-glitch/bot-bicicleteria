'use strict';
// lib/venta-operacion.js, TURBO 2 (04/12/2026): la venta como operacion y "Revisar venta". Stryker lo midio en 92,7 % (29 vivos); estas pruebas atrapan 28 que cambian lo que el bot hace:
//  - una venta dudosa con su intento anotado NO relee STOCK ni anota nada (sigue a verificar aunque Google no conteste);
//  - al terminar, la venta SUELTA el producto que el arranque le retenia SOLO si quedo resuelta o si nunca llego a tocar el stock (no encontrado, sin stock, sin poder anotar, o sin intento anotado);
//    una que falla sin saber (no se pudo leer STOCK, el stock no salio) lo sigue reteniendo; las tres fallas de la lista, una por una;
//  - la hoja donde va el renglon (la que pide quien llama, o la de su tipo) llega a lo que se anota y a lo que se retiene;
//  - la huella de lo que se le mostro al admin: cambia con el id de la fila de STOCK; "sin la columna id_operacion" y "con la columna vacia", o "sin quien" y "quien vacio", son la misma;
//  - "Revisar" entiende el id de la fila con espacios de sobra (prueba por el id), elige la venta por el sufijo de su operacion, dice el producto y quien la vendio ('' si no se sabe),
//    no toma como pedido pendiente el "Bajar" que un admin ya dejo hecho, anota la serie cuando el producto ya no esta en STOCK, y dice donde no pudo anotar o escribir ('operacion' o 'renglon');
//    mientras "Bajar" no se termina, lo retenido frena a todos (abierta false).
// El vivo que queda es EQUIVALENTE:
//  - L199 `x0 && operacionPorId(v.op)` -> `x0 || ...`: la operacion releida solo cambia si leerProducto le anoto el "ya bajo" (marcasDeOperaciones), y esa nota solo lleva prueba cuando la fila tiene el id de ESA
//    operacion; con ese id, la prueba "id" ya sale por la fila (conPrueba), asi que usar la operacion vieja o la releida da la misma decision.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js turbo2-venta-operacion
const { sim, assert, axios, cache, persona, acc, sesion, conAxios, conConsola } = require('./ayudas');
const S = require('../lib/sheets');
const R = require('../lib/venta-retenidas');
const VO = require('../lib/venta-operacion');

const T = '20-11-2026 10:00:00';
const rafa = persona('empleado'), admin = persona('administrador');
const renglon = (serie, o = {}) => ({ fecha: T, nombre: 'Ana', descripcion: `Bell Casco Sport (⚠️ verificar stock: ${serie}, 1 de 5 a 4)`, precio: '15000', forma_pago: 'Efectivo', operador: 'Rafa', factura_realizada: '', ...o });
const base = (stock, extra = {}) => sim.planilla({ USUARIOS: [admin, rafa], STOCK: stock, VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], ...extra });
/** La pestana STOCK con la columna id_operacion (la fila 1 la nombra) y ese id en todas sus filas; recarga el cache. */
const conIdEnStock = async (id) => {
  const col = S.HEADERS.STOCK.length;
  sim.hojas.STOCK[0][col] = 'id_operacion';
  for (let i = 1; i < sim.hojas.STOCK.length; i++) sim.hojas.STOCK[i][col] = id;
  await S.refreshCache();
};
/** La operacion de mentira de lib/operacion.js (idOp, reintento, id('ts'), info(), progreso()): `info` es lo que "tiene anotado" en la planilla. */
function operacion({ info = {}, reintento = true, anota = true } = {}) {
  const progresos = [];
  return { idOp: 'OP-T1', reintento, id: (k) => ({ ts: T })[k], info: () => ({ id: 'OP-T1', ts: T, quien: 'Rafa', ...info }), progreso: async (c) => { progresos.push(c); return anota; }, progresos };
}
const INTENTO = (serie) => ({ serie, cantidad: 1, antes: 5, queda: 4, hoja: 'VENTAS_ACCESORIOS', marca: T, p: { numero_serie: serie, marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' } });
/** El arranque retuvo ese producto "abierta" para la operacion OP-T1. */
const retenidaPorElArranque = (serie) => { R.olvidarRetenidas(); R.retenerVenta(serie, { op: 'OP-T1', abierta: true, ts: T, fecha: T, cantidad: 1, antes: 5, queda: 4, hoja: 'VENTAS_ACCESORIOS' }); };
const retenidas = (serie) => R.ventasRetenidas(serie).length;
const fallaPut = (hoja) => { const put = axios.put; return { put: (url, b, ...r) => (decodeURIComponent(url).includes(`/values/${hoja}!`) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }; };
const retenida = (op, o = {}) => ({ op, ts: T, fecha: T, cantidad: 1, antes: 5, queda: 4, hoja: 'VENTAS_ACCESORIOS', ...o });
const sesionDeOp = (u, op) => sesion(u, 'VENTA_CONF', { op: { id: 'OP-X00001', quien: 'Rafa', ts: T, ...op } });
const opEnSesion = (u) => JSON.parse(cache.sesiones.find((s) => String(s.telegram_id) === String(u.telegram_id)).datos).op;

sim.correr([
  ['una venta dudosa con su intento anotado sigue a verificar SIN releer STOCK ni anotar nada (aunque Google no conteste)', async () => {
    await base([acc({ numero_serie: 'A01', stock_actual: 5 })]);
    R.olvidarRetenidas();
    const op = operacion({ info: { dudosa: true, stock: INTENTO('A01') } });
    sim.fallarLectura.add('STOCK');
    const r = await VO.venderOperacion(op, 'A01', 1);
    sim.fallarLectura.clear();
    assert.strictEqual(r.dudosa, true);
    assert.strictEqual(r.falla, undefined);
    assert.deepStrictEqual(op.progresos, [], 'no anoto nada');
    assert.deepStrictEqual(R.ventasRetenidas('A01').map((v) => [v.op, v.cantidad, v.antes, v.queda]), [['OP-T1', 1, 5, 4]], 'queda retenida como venta a verificar');
  }],

  ['al terminar bien, la venta suelta el producto que el arranque le retenia (y el stock bajo)', async () => {
    await base([acc({ numero_serie: 'A01', stock_actual: 5 })]);
    retenidaPorElArranque('A01');
    const r = await VO.venderOperacion(operacion(), 'A01', 1);
    assert.deepStrictEqual([r.antes, r.queda, r.dudosa], [5, 4, undefined]);
    assert.strictEqual(retenidas('A01'), 0, 'soltada');
    assert.strictEqual(Number(sim.filas('STOCK')[0].stock_actual), 4);
  }],

  ['una venta que se COMPRUEBA que no toco el stock suelta el producto: sin stock y sin poder anotar (aunque tenga un intento anotado); no encontrado, solo si nunca lo intento', async () => {
    // no encontrado (con un intento anotado no prueba nada: a su fila le pudieron corregir la serie. Queda a verificar y sigue retenida)
    await base([acc({ numero_serie: 'A01', stock_actual: 5 })]);
    retenidaPorElArranque('A99');
    const r = await VO.venderOperacion(operacion({ info: { stock: INTENTO('A99') } }), 'A99', 1);
    assert.deepStrictEqual([r.falla, r.dudosa, r.sinFila, r.antes, r.queda, r.p.numero_serie], [undefined, true, true, 5, 4, 'A99']);
    assert.strictEqual(retenidas('A99'), 1, 'sigue retenida');
    retenidaPorElArranque('A99');
    assert.strictEqual((await VO.venderOperacion(operacion(), 'A99', 1)).falla, 'no-encontrado');
    assert.strictEqual(retenidas('A99'), 0, 'no-encontrado, sin haberlo intentado');
    // sin stock (la fila ya tiene el id de OTRA operacion: no es una venta a verificar)
    await base([acc({ numero_serie: 'A01', stock_actual: 0, estado_unidad: 'vendido' })]);
    await conIdEnStock('OP-OTRA');
    retenidaPorElArranque('A01');
    assert.strictEqual((await VO.venderOperacion(operacion({ info: { stock: INTENTO('A01') } }), 'A01', 1)).falla, 'sin-stock');
    assert.strictEqual(retenidas('A01'), 0, 'sin-stock');
    // sin poder anotar
    await base([acc({ numero_serie: 'A01', stock_actual: 5 })]);
    await conIdEnStock('OP-OTRA');
    retenidaPorElArranque('A01');
    assert.strictEqual((await VO.venderOperacion(operacion({ info: { stock: INTENTO('A01') }, anota: false }), 'A01', 1)).falla, 'sin-anotar');
    assert.strictEqual(retenidas('A01'), 0, 'sin-anotar');
    assert.strictEqual(Number(sim.filas('STOCK')[0].stock_actual), 5, 'el stock no se toco');
  }],

  ['una venta que falla SIN saber si toco el stock (no se pudo leer STOCK; el stock no salio) sigue reteniendo el producto', async () => {
    await base([acc({ numero_serie: 'A01', stock_actual: 5 })]);
    retenidaPorElArranque('A01');
    sim.fallarLectura.add('STOCK');
    assert.strictEqual((await VO.venderOperacion(operacion({ info: { stock: INTENTO('A01') } }), 'A01', 1)).falla, 'sin-leer');
    sim.fallarLectura.clear();
    assert.strictEqual(retenidas('A01'), 1, 'sin-leer: sigue retenida');
    await conIdEnStock('OP-OTRA');
    retenidaPorElArranque('A01');
    const r = await conConsola(() => conAxios(fallaPut('STOCK'), async () => { assert.strictEqual((await VO.venderOperacion(operacion({ info: { stock: INTENTO('A01') } }), 'A01', 1)).falla, 'no'); }));
    assert.ok(r.error.length > 0);
    assert.strictEqual(retenidas('A01'), 1, 'no: sigue retenida');
  }],

  ['la hoja del renglon (la que pide quien llama, o la de su tipo) va a lo que se anota ANTES de bajar el stock', async () => {
    for (const [pedida, esperada] of [['VENTAS_BICICLETAS', 'VENTAS_BICICLETAS'], [undefined, 'VENTAS_ACCESORIOS']]) {
      await base([acc({ numero_serie: 'A01', stock_actual: 5 })]);
      const op = operacion();
      await VO.venderOperacion(op, 'A01', 1, pedida);
      assert.strictEqual(op.progresos[0].stock.hoja, esperada, String(pedida));
    }
  }],

  ['la hoja del renglon tambien llega a la venta que queda A VERIFICAR (sin intento anotado)', async () => {
    for (const [pedida, esperada] of [['VENTAS_BICICLETAS', 'VENTAS_BICICLETAS'], [undefined, 'VENTAS_ACCESORIOS']]) {
      await base([acc({ numero_serie: 'A01', stock_actual: 5 })]);
      R.olvidarRetenidas();
      const r = await VO.venderOperacion(operacion({ info: { dudosa: true } }), 'A01', 1, pedida);
      assert.strictEqual(r.dudosa, true);
      assert.strictEqual(R.ventaRetenida('A01').hoja, esperada, String(pedida));
    }
  }],

  ['la huella cambia con el id de la fila de STOCK; sin la columna es lo mismo que con la columna vacia; y sin quien es lo mismo que quien vacio', () => {
    const v = { op: 'OP-1', fecha: T, cantidad: 1, antes: 5, queda: 4, quien: 'Rafa' };
    const p = { stock_actual: '5', ultima_actualizacion: T };
    assert.match(VO.huella(v, p), /^[0-9a-f]{10}$/);
    assert.notStrictEqual(VO.huella(v, { ...p, id_operacion: 'OP-A' }), VO.huella(v, { ...p, id_operacion: 'OP-B' }), 'otro id en la fila: otra huella');
    assert.strictEqual(VO.huella(v, p), VO.huella(v, { ...p, id_operacion: '' }), 'sin la columna = con la columna vacia');
    assert.strictEqual(VO.huella({ ...v, quien: undefined }, p), VO.huella({ ...v, quien: '' }, p));
    assert.strictEqual(VO.huella({ ...v, quien: null }, p), VO.huella({ ...v, quien: '' }, p));
    assert.notStrictEqual(VO.huella({ ...v, quien: 'Rafa' }, p), VO.huella({ ...v, quien: 'Ana' }, p));
    assert.strictEqual(VO.huella(v, null), VO.huella(v, null));
  }],

  ['"Revisar" con la fila que tiene el id de la venta CON espacios de sobra: es prueba, se anota "ya estaba bajado" sin preguntar', async () => {
    await base([acc({ numero_serie: 'A01', stock_actual: 4 })]);
    await conIdEnStock(' OP-X00009 ');
    R.olvidarRetenidas();
    R.retenerVenta('A01', retenida('OP-X00009'));
    const res = await VO.resolverVenta('A01', 'Ana');
    assert.deepStrictEqual([res.r, res.auto], ['ya-bajo', 'id']);
    assert.strictEqual(retenidas('A01'), 0, 'resuelta');
  }],

  ['"Revisar" elige la venta por el sufijo de su operacion; dice el producto y quien la vendio (o "" si no se sabe); un producto que ya no esta, por su serie', async () => {
    await base([acc({ numero_serie: 'A01', stock_actual: 5 })]);
    R.olvidarRetenidas();
    R.retenerVenta('A01', retenida('OP-AAAAAA1', { fecha: '20-11-2026 09:00:00' }));
    R.retenerVenta('A01', retenida('OP-BBBBBB2', { quien: 'Rafa' }));
    const segunda = await VO.resolverVenta('A01', 'Ana', 'OP-BBBBBB2');
    assert.deepStrictEqual([segunda.r, segunda.v.op, segunda.quien, segunda.producto, segunda.suf], ['preguntar', 'OP-BBBBBB2', 'Rafa', 'Bell Casco Sport', 'BBBBB2']);
    const primera = await VO.resolverVenta('A01', 'Ana');
    assert.deepStrictEqual([primera.v.op, primera.quien], ['OP-AAAAAA1', ''], 'sin sufijo, la primera; sin quien, ""');
    R.retenerVenta('A77', retenida('OP-CCCCCC3'));
    const sinProducto = await VO.resolverVenta('A77', 'Ana');
    assert.deepStrictEqual([sinProducto.producto, sinProducto.opciones, sinProducto.actual], ['A77', ['c'], null], 'ya no esta en STOCK: se nombra por su serie');
    R.olvidarRetenidas();
  }],

  ['el "Bajar" que un admin ya dejo HECHO en la operacion no es un pedido pendiente', async () => {
    await base([acc({ numero_serie: 'A01', stock_actual: 5 })], { SESIONES: [sesionDeOp(rafa, { verificada: { hecho: true, por: 'Ana', n: 9, r: 'sin-tocar', p: { numero_serie: 'A01' } } })] });
    R.olvidarRetenidas();
    R.retenerVenta('A01', retenida('OP-X00001', { quien: 'Otro' }));
    const res = await VO.resolverVenta('A01', 'Ana');
    assert.deepStrictEqual([res.pedido, res.opciones], [null, ['b', 'y', 'c']]);
    assert.strictEqual(res.quien, 'Rafa', 'quien la vendio lo dice su operacion abierta antes que la venta retenida');
    R.olvidarRetenidas();
  }],

  ['cerrar sin tocar una venta cuyo producto ya no esta en STOCK anota su serie en la operacion', async () => {
    await base([acc({ numero_serie: 'A01', stock_actual: 5 })], { SESIONES: [sesionDeOp(rafa, {})] });
    R.olvidarRetenidas();
    R.retenerVenta('A09', retenida('OP-X00001'));
    const q = await VO.resolverVenta('A09', 'Ana');
    assert.deepStrictEqual(q.opciones, ['c']);
    const res = await VO.decidirVenta('A09', 'c', q.huella, 'Ana', q.suf);
    assert.deepStrictEqual([res.r, res.anotada, res.cerrar], ['sin-tocar', true, String(rafa.telegram_id)]);
    assert.deepStrictEqual(opEnSesion(rafa).verificada.p, { numero_serie: 'A09' });
  }],

  ['"Bajar" que no se pudo anotar en la operacion: "sin-anotar" (donde: operacion); y si el stock no salio, la operacion queda a verificar y lo retenido frena a todos', async () => {
    await base([acc({ numero_serie: 'A01', stock_actual: 5 })], { SESIONES: [sesionDeOp(rafa, {})] });
    R.olvidarRetenidas();
    R.retenerVenta('A01', retenida('OP-X00001', { abierta: true }));
    const q = await VO.resolverVenta('A01', 'Ana');
    assert.ok(q.opciones.includes('b'), q.opciones.join());
    const r1 = await conConsola(() => conAxios(fallaPut('SESIONES'), async () => {
      const r = await VO.decidirVenta('A01', 'b', q.huella, 'Ana', q.suf);
      assert.deepStrictEqual([r.r, r.donde], ['sin-anotar', 'operacion']);
    }));
    assert.ok(r1.error.length > 0);
    assert.strictEqual(R.ventaRetenida('A01').abierta, true, 'no se anoto: sigue como estaba');
    const r2 = await conConsola(() => conAxios(fallaPut('STOCK'), async () => {
      const r = await VO.decidirVenta('A01', 'b', q.huella, 'Ana', q.suf);
      assert.deepStrictEqual([r.r, r.donde, r.n], ['no', 'operacion', 5]);
    }));
    assert.ok(r2.error.length > 0);
    assert.strictEqual(R.ventaRetenida('A01').abierta, false, 'ya esta a verificar: frena a todos');
    assert.strictEqual(Number(sim.filas('STOCK')[0].stock_actual), 5);
    assert.deepStrictEqual([opEnSesion(rafa).dudosa, opEnSesion(rafa).verificada.hecho], [true, false]);
    R.olvidarRetenidas();
  }],

  ['"Bajar" con su renglon (y sin operacion abierta) cuyo stock no salio: "no", donde: renglon', async () => {
    await base([acc({ numero_serie: 'A01', stock_actual: 5 })], { VENTAS_ACCESORIOS: [renglon('A01')] });
    R.olvidarRetenidas();
    R.retenerVenta('A01', retenida(undefined));
    const q = await VO.resolverVenta('A01', 'Ana');
    assert.ok(q.opciones.includes('b'), q.opciones.join());
    await conConsola(() => conAxios(fallaPut('STOCK'), async () => {
      const r = await VO.decidirVenta('A01', 'b', q.huella, 'Ana', q.suf);
      assert.deepStrictEqual([r.r, r.donde], ['no', 'renglon']);
    }));
    assert.match(sim.filas('VENTAS_ACCESORIOS')[0].descripcion, /; bajar pedido por Ana: STOCK decía 5\)$/, 'el pedido quedo anotado en su renglon');
    R.olvidarRetenidas();
  }],
]);
