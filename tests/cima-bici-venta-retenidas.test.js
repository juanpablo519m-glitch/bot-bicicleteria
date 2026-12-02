'use strict';
// lib/venta-retenidas.js, 02/12/2026 (punto 6 del revisor de bot-node, sondas-r17b): DOS RENGLONES IDENTICOS de una venta a verificar y Google falla en la SEGUNDA escritura de "Bajar".
// El primero queda con el pedido («; bajar pedido por <admin>: STOCK decía N») y el segundo no: antes dejaban de ser iguales, el reintento daba "renglon-ambiguo" y el mensaje del primer
// fallo ("tocá Revisar venta de nuevo en un rato") no servia. Ahora:
//  - renglones que se distinguen SOLO por ese pedido son la misma venta: el reintento completa SOLO el que falta (el que ya lo tiene no se vuelve a escribir) y el stock no se toca hasta que
//    TODOS tienen el pedido (el stock solo cambia por decision de un admin con el numero a la vista);
//  - si se distinguen por otra cosa, o dos renglones tienen pedidos DISTINTOS, sigue siendo "renglon-ambiguo" (no se elige); y un renglon con una nota a mano despues de la marca no es la venta.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js cima-bici-venta-retenidas
const { sim, assert, cache, persona, acc, stockDe, como, conConsola, conAxios, axios, processUpdate } = require('./ayudas');
const { refreshCache, state, loadSheet } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { ventasRetenidas, olvidarRetenidas, verificarRenglon, renglonDe, anotarPedido } = require('../lib/venta-retenidas');
const { esEstaVenta } = require('../lib/alta-unica');

const T = '20-11-2026 10:00:00', VIEJA = '19-11-2026 09:00:00';
const base = (usuarios, extra = {}, stock = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA, ...stock })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
async function reinicio() {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}
const MARCA = 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)';
const conPedido = (por, n) => `Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4; bajar pedido por ${por}: STOCK decía ${n})`;
const VERIFICADA = 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)';
const RENGLON = { fecha: T, nombre: 'Ana', descripcion: MARCA, precio: '15000', forma_pago: 'Efectivo', operador: 'Rafa', factura_realizada: '' };
const boton = (A, a) => A.botones().find(x => x.startsWith(`vdec_${a}_`));
/** Falla (Google no contesta) el put numero `n` (1, 2...) a VENTAS_ACCESORIOS desde ahora; los demas van al simulador. Anota los rangos que se escribieron. */
const fallaElPut = (n, escritos) => {
  const put = axios.put; let i = 0;
  return { put: (url, b, ...r) => {
    if (!/values\/VENTAS_ACCESORIOS!/.test(decodeURIComponent(url))) return put(url, b, ...r);
    escritos.push(decodeURIComponent(url).split('/values/')[1].split('?')[0].split('!')[1]);
    return ++i === n ? Promise.reject(new Error('simulado')) : put(url, b, ...r);
  } };
};

sim.correr([
  ['DOS renglones identicos y la 2.a escritura del pedido falla: el stock NO se toca; el reintento NO es ambiguo, escribe SOLO el renglon que falta y recien ahi baja y deja los DOS verificados', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON, { ...RENGLON }] });
    await reinicio();
    await A.toca('vver_A01');
    const primeros = [];
    await conConsola(() => conAxios(fallaElPut(2, primeros), () => A.toca(boton(A, 'b'))));
    assert.deepStrictEqual(primeros.length, 2, 'se intento escribir los dos');
    assert.strictEqual(stockDe('A01'), 5, 'el stock no se toco');
    assert.deepStrictEqual(ventas().map(f => f.descripcion), [conPedido(ad.nombre, 5), MARCA], 'el primero quedo con el pedido y el segundo no');
    // el reintento: reconoce los dos renglones como la misma venta (no "renglon-ambiguo") y vuelve a ofrecer decidir
    await A.toca('vver_A01');
    assert.doesNotMatch(A.texto(), /más de un renglón marcado/, A.texto());
    assert.ok(boton(A, 'b'), `ofrece bajar de nuevo: ${A.botones()} // ${A.texto()}`);
    assert.strictEqual(stockDe('A01'), 5, 'mirar no toca el stock');
    const segundos = [];
    await conAxios(fallaElPut(0, segundos), () => A.toca(boton(A, 'b')));
    assert.strictEqual(segundos[0], 'C3', 'primero el renglon que FALTABA (el 2.o de la planilla, fila 3); el que ya tenia el pedido no se vuelve a escribir antes');
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion)], [4, [VERIFICADA, VERIFICADA]]);
    await reinicio();
    assert.strictEqual(ventasRetenidas('A01').length, 0, 'un reinicio no la vuelve a retener');
  }],

  ['el reintento con el que quedo SEGUNDO ya anotado y el primero sin pedido (el orden al reves) tambien se reconoce; con tres iguales y la ultima sin pedido, igual', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON }, { ...RENGLON, descripcion: conPedido(ad.nombre, 5) }, { ...RENGLON, descripcion: conPedido(ad.nombre, 5) }, { ...RENGLON }] });
    await reinicio();
    await A.toca('vver_A01');
    assert.doesNotMatch(A.texto(), /más de un renglón marcado/, A.texto());
    const escritos = [];
    await conAxios(fallaElPut(0, escritos), () => A.toca(boton(A, 'b')));
    assert.deepStrictEqual(escritos.slice(0, 2), ['C2', 'C5'], 'solo los dos que no tenian el pedido (filas 2 y 5)');
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion)], [4, [VERIFICADA, VERIFICADA, VERIFICADA, VERIFICADA]]);
  }],

  ['si lo que los distingue es OTRA cosa (el precio, el cliente...), sigue siendo "renglon-ambiguo": no se elige ni se toca nada, y el mensaje lo dice', async () => {
    const ad = persona('administrador'), A = como(ad);
    for (const otro of [{ precio: '16000' }, { nombre: 'Beto' }, { fecha: '20-11-2026 10:00:00 ' }]) {
      await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: conPedido(ad.nombre, 5) }, { ...RENGLON, ...otro }] });
      await reinicio();
      await A.toca('vver_A01');
      assert.match(A.texto(), /más de un renglón marcado de <b>A01<\/b>|más de un renglón marcado de A01/, `${JSON.stringify(otro)}: ${A.texto()}`);
      assert.strictEqual(stockDe('A01'), 5);
    }
  }],

  ['el pedido que se descuenta es solo el DE LA MARCA, al final: con cualquier numero (varias cifras, decimales, negativo) y con espacios o saltos despues; si la descripcion es OTRA, o el mismo texto aparece antes de la marca, no se juntan', async () => {
    const ad = persona('administrador'), A = como(ad);
    const marca = (n) => `(⚠️ verificar stock: A01, 1 de ${n} a 4)`;
    const pedido = (n) => `(⚠️ verificar stock: A01, 1 de ${n} a 4; bajar pedido por ${ad.nombre}: STOCK decía ${n})`;
    // juntos: el mismo texto, uno con su pedido (otro numero de cifras, con decimal, con espacios y salto al final) y otro sin
    for (const n of ['15', '5.5', '5.55', '125']) {
      await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: `Bell Casco Sport ${pedido(n)} \n` }, { ...RENGLON, descripcion: `Bell Casco Sport ${marca(n)} \n` }] }, { stock_actual: n });
      await reinicio();
      await A.toca('vver_A01');
      assert.doesNotMatch(A.texto(), /más de un renglón marcado/, `con ${n}: ${A.texto()}`);
    }
    // NO juntos: lo que cambia es otra parte de la descripcion
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: conPedido(ad.nombre, 5) }, { ...RENGLON, descripcion: MARCA.replace('Casco Sport', 'Casco Rojo') }] });
    await reinicio();
    await A.toca('vver_A01');
    assert.match(A.texto(), /más de un renglón marcado/, 'distinta descripcion: ' + A.texto());
    // el texto del pedido mas arriba en la descripcion (editado a mano) no se descuenta: solo el de la marca
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: `Bell; bajar pedido por Yo: STOCK decía 1) ${MARCA.replace('Bell Casco Sport ', '')}` }, { ...RENGLON, descripcion: `Bell) ${MARCA.replace('Bell Casco Sport ', '')}` }] });
    await reinicio();
    await A.toca('vver_A01');
    assert.match(A.texto(), /más de un renglón marcado/, 'el pedido de antes de la marca: ' + A.texto());
  }],

  ['sacarMarca: dos renglones identicos y la 2.a escritura de «stock verificado» falla (el stock YA bajo): el reintento ofrece anotarlo y deja los DOS verificados, sin volver a bajar', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON, { ...RENGLON }] });
    await reinicio();
    await A.toca('vver_A01');
    const escritos = [];
    await conConsola(() => conAxios(fallaElPut(4, escritos), () => A.toca(boton(A, 'b'))));
    assert.strictEqual(stockDe('A01'), 4, 'el stock bajo (el pedido estaba anotado en los dos)');
    assert.deepStrictEqual(ventas().map(f => f.descripcion), [VERIFICADA, conPedido(ad.nombre, 5)], 'el primero verificado, el segundo no');
    await A.toca('vver_A01');
    assert.doesNotMatch(A.texto(), /más de un renglón marcado/, A.texto());
    assert.ok(boton(A, 'a'), `ofrece anotarlo: ${A.botones()}`);
    await A.toca(boton(A, 'a'));
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), ventasRetenidas('A01').length], [4, [VERIFICADA, VERIFICADA], 0]);
  }],

  ['verificarRenglon (la decision de un admin ante dos candidatos iguales): si la 2.a escritura falla, el reintento reconoce al verificado y al que sigue marcado como la misma venta y escribe SOLO el que falta', async () => {
    const ad = persona('administrador');
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON, { ...RENGLON }] });
    const esEsta = esEstaVenta('OP-vr', T, 'Rafa', 'Ana', 'Bell Casco Sport');
    const suya = { ...RENGLON };   // (la fila propia, sin numero: "Si, ya esta")
    const escritos = [];
    assert.strictEqual(await conAxios(fallaElPut(2, escritos), () => verificarRenglon('VENTAS_ACCESORIOS', suya, esEsta, 'bajo')), false);
    assert.deepStrictEqual(ventas().map(f => f.descripcion), [VERIFICADA, MARCA]);
    const otra = [];
    assert.strictEqual(await conAxios(fallaElPut(0, otra), () => verificarRenglon('VENTAS_ACCESORIOS', suya, esEsta, 'bajo')), true);
    assert.deepStrictEqual([ventas().map(f => f.descripcion), otra], [[VERIFICADA, VERIFICADA], ['C3']], 'solo el que faltaba');
    // ya estan todos: no hay nada que escribir
    const nada = [];
    assert.strictEqual(await conAxios(fallaElPut(0, nada), () => verificarRenglon('VENTAS_ACCESORIOS', suya, esEsta, 'bajo')), true);
    assert.deepStrictEqual(nada, []);
  }],

  ['verificarRenglon: un renglon SIN marca (otra venta igual) no se junta con el marcado ni con el verificado: no se elige y no se escribe nada; con la hoja de FACTURAS, igual', async () => {
    const ad = persona('administrador');
    const esEsta = esEstaVenta('OP-vr', T, 'Rafa', 'Ana', 'Bell Casco Sport');
    for (const otros of [[MARCA, 'Bell Casco Sport'], [VERIFICADA, 'Bell Casco Sport'], [`${MARCA} nota`, MARCA]]) {
      await base([ad], { VENTAS_ACCESORIOS: otros.map(d => ({ ...RENGLON, descripcion: d })) });
      const escritos = [];
      assert.strictEqual(await conAxios(fallaElPut(0, escritos), () => verificarRenglon('VENTAS_ACCESORIOS', { ...RENGLON }, esEsta, 'bajo')), false, otros.join(' | '));
      assert.deepStrictEqual(escritos, [], 'no se escribe nada');
    }
    // la marca de «verificado» es la del FINAL de la descripcion: una nota despues no cuenta como marca (y un texto igual a "(marcada)" escrito a mano tampoco la iguala)
    await base([ad], { VENTAS_ACCESORIOS: [`Bell Casco Sport (stock verificado por admin: x) nota`, 'Bell Casco Sport (marcada) nota'].map(d => ({ ...RENGLON, descripcion: d })) });
    const sinNada = [];
    assert.strictEqual(await conAxios(fallaElPut(0, sinNada), () => verificarRenglon('VENTAS_ACCESORIOS', { ...RENGLON }, esEsta, 'bajo')), false);
    assert.deepStrictEqual(sinNada, []);
    // (FACTURAS: su descripcion es descripcion_producto)
    const factura = d => ({ id_factura: 'FAC-X', nombre: 'Ana', dni_cuit: '1', descripcion_producto: d, precio_venta: '15000' });
    await base([ad], { FACTURAS: [factura(MARCA), factura(MARCA)] });
    const esFactura = f => String(f.id_factura).trim() === 'FAC-X';
    assert.strictEqual(await conAxios(fallaElPut(0, []), () => verificarRenglon('FACTURAS', factura(MARCA), esFactura, 'bajo')), true);
    assert.deepStrictEqual(sim.filas('FACTURAS').map(f => f.descripcion_producto), [VERIFICADA, VERIFICADA]);
  }],

  ['renglonDe: el renglon de ESA venta es el de su producto, de su id (con la columna, recortado) o, sin id, de su hora y cantidad; los de otro producto, otro id u otra cantidad no cuentan', async () => {
    const ad = persona('administrador');
    const marcaDe = (serie, cant, desc = 'Bell Casco Sport') => `${desc} (⚠️ verificar stock: ${serie}, ${cant} de 5 a ${5 - cant})`;
    const v = { fecha: T, cantidad: 1, quien: 'Rafa', hoja: 'VENTAS_ACCESORIOS' };
    // otro PRODUCTO de la misma hora y cantidad: no es la venta
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: marcaDe('A02', 1, 'Bell Casco Rojo') }, { ...RENGLON, descripcion: MARCA }] });
    let ren = await renglonDe('A01', v);
    assert.strictEqual(ren.filas.length, 1, 'solo el de A01');
    assert.strictEqual(ren.fila._rowNum, 3);
    // sin id: la misma hora pero OTRA cantidad no es la venta
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: marcaDe('A01', 2) }, { ...RENGLON, descripcion: MARCA }] });
    ren = await renglonDe('A01', v);
    assert.strictEqual(ren.fila._rowNum, 3, 'el de cantidad 1');
    // con la columna id_operacion: manda el id (recortado), no la hora ni la cantidad
    const conId = async (...ids) => {
      await base([ad], { VENTAS_ACCESORIOS: ids.map(() => ({ ...RENGLON })) });
      sim.hojas.VENTAS_ACCESORIOS[0][7] = 'id_operacion';
      ids.forEach((id, i) => { sim.hojas.VENTAS_ACCESORIOS[i + 1][7] = id; });
    };
    await conId('OP-2', 'OP-1');
    ren = await renglonDe('A01', { ...v, op: 'OP-1' });
    assert.strictEqual(ren.filas.length, 1);
    assert.strictEqual(ren.fila._rowNum, 3, 'el del id OP-1, no el primero con la misma hora');
    await conId('  OP-1 ');
    ren = await renglonDe('A01', { ...v, op: 'OP-1' });
    assert.ok(ren && ren.fila, 'el id con espacios se reconoce');
    await conId('OP-9');
    assert.strictEqual(await renglonDe('A01', { ...v, op: 'OP-1' }), null, 'con la columna, un id de otra venta no es esta (aunque la hora y la cantidad sean iguales)');
    // dos distintos de la misma hora: desempata el operador, comparado sin espacios
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, operador: ' Lucas ' }, { ...RENGLON, nombre: 'Beto', operador: 'Rafa' }] });
    ren = await renglonDe('A01', { ...v, quien: 'Lucas' });
    assert.strictEqual(ren.fila._rowNum, 2, 'el de Lucas aunque la celda tenga espacios');
  }],

  ['anotarPedido escribe en el renglon por su NUMERO y solo si sigue siendo el mismo: con otro numero (le movieron las filas) no escribe, aunque haya uno igual en otro lado', async () => {
    const ad = persona('administrador');
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON] });
    const leida = (await loadSheet('VENTAS_ACCESORIOS'))[0];
    const escritos = [];
    const movida = { ...leida, _rowNum: 9 };
    assert.strictEqual(await conAxios(fallaElPut(0, escritos), () => anotarPedido({ hoja: 'VENTAS_ACCESORIOS', fila: movida, filas: [movida] }, ad.nombre, 5)), false);
    assert.deepStrictEqual([escritos, ventas()[0].descripcion], [[], MARCA], 'no se escribio nada');
    assert.strictEqual(await anotarPedido({ hoja: 'VENTAS_ACCESORIOS', fila: leida, filas: [leida] }, ad.nombre, 5), true);
    assert.strictEqual(ventas()[0].descripcion, conPedido(ad.nombre, 5));
  }],

  ['dos renglones DISTINTOS de la misma hora: desempata quien la vendio (el de su operador); si el operador no es de ninguno, sigue ambiguo', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, operador: 'Rafa' }, { ...RENGLON, nombre: 'Beto', operador: 'Lucas' }] });
    await reinicio();   // (la venta retenida es la del ultimo renglon leido: la de Lucas)
    await A.toca('vver_A01');
    assert.doesNotMatch(A.texto(), /más de un renglón marcado/, A.texto());
    const escritos = [];
    await conAxios(fallaElPut(0, escritos), () => A.toca(boton(A, 'b')));
    assert.ok(escritos.every(e => e === 'C3'), `solo el de Lucas (fila 3): ${escritos}`);
    assert.deepStrictEqual(ventas().map(f => f.descripcion), [MARCA, VERIFICADA]);
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, operador: 'Rafa' }, { ...RENGLON, nombre: 'Beto', operador: 'Rafa' }] });
    await reinicio();
    await A.toca('vver_A01');
    assert.match(A.texto(), /más de un renglón marcado/, 'dos del mismo operador: ' + A.texto());
  }],

  ['dos renglones con pedidos DISTINTOS (otro admin, otro numero) NO se juntan: ambiguo, no se elige cual vale', async () => {
    const ad = persona('administrador'), A = como(ad);
    for (const [a, b] of [[conPedido('Otro Admin', 5), conPedido(ad.nombre, 5)], [conPedido(ad.nombre, 4), conPedido(ad.nombre, 5)]]) {
      await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: a }, { ...RENGLON, descripcion: b }] });
      await reinicio();
      await A.toca('vver_A01');
      assert.match(A.texto(), /más de un renglón marcado/, A.texto());
      assert.strictEqual(stockDe('A01'), 5);
    }
  }],

  ['un renglon con una NOTA A MANO despues de la marca (con o sin pedido) no es la venta: no se junta con el otro, y no se le escribe nada', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: conPedido(ad.nombre, 5) }, { ...RENGLON, descripcion: `${MARCA} se la lleva el sabado` }, { ...RENGLON, descripcion: `${conPedido(ad.nombre, 5)} nota` }] });
    await reinicio();
    await A.toca('vver_A01');
    assert.doesNotMatch(A.texto(), /más de un renglón marcado/, A.texto());
    const escritos = [];
    await conAxios(fallaElPut(0, escritos), () => A.toca(boton(A, 'b')));
    assert.deepStrictEqual(ventas().map(f => f.descripcion).slice(1), [`${MARCA} se la lleva el sabado`, `${conPedido(ad.nombre, 5)} nota`], 'los de la nota quedan como estaban');
    assert.strictEqual(ventas()[0].descripcion, VERIFICADA);
    assert.ok(escritos.every(e => e === 'C2'), escritos.join());
  }],
]);
