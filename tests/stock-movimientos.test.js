'use strict';
// lib/stock-movimientos.js (todo lo que mueve el stock de un producto: la fila por producto, escribir el stock y saber si salio, vender, trasladar, producto nuevo rechazado,
// serie automatica), pieza por pieza. (Que producto y cuantos dice una venta escrita a mano: venta-descripcion.test.js.) Planilla y Telegram de mentira (tests/simulador.js); todo inventado, ninguna clave.
// Correr desde bot-node:  node tests/correr.js stock-movimientos
const { sim, assert, axios, cache, bici, acc, cuadro, mov, persona, porSerie, stockDe, conAxios, conConsola } = require('./ayudas');
const M = require('../lib/stock-movimientos');

const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const espera = ms => new Promise(r => setTimeout(r, ms));
const fallaPut = (...hojas) => { const original = axios.put; return { put: (url, b, o) => (hojas.some(h => enHoja(url, h)) ? Promise.reject(rechazo()) : original(url, b, o)) }; };

let nTrf = 0;
/** Una operacion de traslado de mentira (lib/operacion.js): su hora y el id de su renglon, uno nuevo cada vez. */
const unaOp = () => { const trf = `TRF-${++nTrf}`; return { id: k => (k === 'ts' ? '01-10-2026 10:00:00' : trf), reintento: false }; };
sim.correr([
  ['cantidadEntera: solo un entero mayor a 0 (texto o numero); lo demas es null', () => {
    for (const bueno of ['3', 3, ' 7 ', '007']) assert.ok(M.cantidadEntera(bueno) > 0, String(bueno));
    assert.strictEqual(M.cantidadEntera('007'), 7);
    for (const malo of ['-3', 'tres', '2.7', '0', 0, '', '1e3', ' 3 x', null, undefined]) assert.strictEqual(M.cantidadEntera(malo), null, String(malo));
  }],

  ['disponible, mismaSerie, esUnidadUnica y hojaDeVentas', () => {
    assert.strictEqual(M.disponible({ stock_actual: '2', estado_unidad: 'disponible' }), true);
    assert.strictEqual(M.disponible({ stock_actual: '2' }), true, 'sin estado');
    for (const p of [{ stock_actual: '0' }, { stock_actual: '' }, { stock_actual: '2', estado_unidad: 'Vendido' }, { stock_actual: '2', estado_unidad: 'inactivo' }]) assert.strictEqual(M.disponible(p), false);
    assert.strictEqual(M.mismaSerie(' b01 ', 'B01'), true);
    assert.strictEqual(M.mismaSerie('B01', 'B02'), false);
    assert.strictEqual(M.mismaSerie(undefined, ''), true, 'dos vacios');
    assert.deepStrictEqual(['bicicleta', 'Cuadro', 'accesorio', '', undefined].map(tipo => M.esUnidadUnica({ tipo })), [true, true, false, false, false]);
    assert.deepStrictEqual(['bicicleta', 'cuadro', 'Bici', 'accesorio', undefined].map(tipo => M.hojaDeVentas({ tipo })), ['VENTAS_BICICLETAS', 'VENTAS_BICICLETAS', 'VENTAS_BICICLETAS', 'VENTAS_ACCESORIOS', 'VENTAS_ACCESORIOS']);
  }],

  ['enFila: de a una por producto, en orden, sin mezclar productos; una que falla no frena a las siguientes y el error le llega a quien la pidio', async () => {
    const orden = [];
    const a1 = M.enFila('A01', async () => { orden.push('a1-ini'); await espera(40); orden.push('a1-fin'); return 1; });
    const a2 = M.enFila(' a01 ', async () => { orden.push('a2-ini'); await espera(5); orden.push('a2-fin'); return 2; });   // la misma clave aunque cambien mayusculas y espacios
    const b1 = M.enFila('B01', async () => { orden.push('b1'); return 3; });
    assert.deepStrictEqual(await Promise.all([a1, a2, b1]), [1, 2, 3]);
    assert.deepStrictEqual(orden, ['a1-ini', 'b1', 'a1-fin', 'a2-ini', 'a2-fin']);
    await assert.rejects(M.enFila('A01', async () => { throw new Error('se cayo'); }), /se cayo/);
    assert.strictEqual(await M.enFila('A01', async () => 'sigue andando'), 'sigue andando');
    assert.strictEqual(await M.enFila(undefined, () => 'sin clave'), 'sin clave');
  }],

  ['escribirStock: sale; llega igual aunque falle la respuesta; no sale (el cache vuelve RESTANDO lo que se sumo, no al valor de antes); ni se puede comprobar (dudoso)', async () => {
    const aprobado = (stock) => sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: stock, ultima_actualizacion: 'antes' })] });
    // sale
    await aprobado(5);
    let prod = cache.stock[0];
    assert.strictEqual(await M.escribirStock(prod, 7, 'disponible', 'ahora'), 'ok');
    assert.deepStrictEqual([stockDe('A01'), prod.stock_actual, prod.ultima_actualizacion], [7, '7', 'ahora']);
    // llega igual: la respuesta se pierde pero la planilla quedo escrita
    await aprobado(5);
    prod = cache.stock[0];
    const original = axios.put;
    await conConsola(() => conAxios({ put: async (u, b, o) => { const r = await original(u, b, o); if (enHoja(u, 'STOCK')) throw rechazo(); return r; } }, async () => { assert.strictEqual(await M.escribirStock(prod, 7, 'disponible', 'ahora'), 'ok'); }));
    assert.strictEqual(stockDe('A01'), 7);
    // no sale: se RESTA lo sumado. Mientras tanto "algo" (una recarga) dejo el cache en 8: vuelve a 6 (8 - 2), no a 5
    await aprobado(5);
    prod = cache.stock[0];
    await conConsola(() => conAxios({ put: async (u, b, o) => { if (enHoja(u, 'STOCK')) { prod.stock_actual = '8'; throw rechazo(); } return original(u, b, o); } }, async () => { assert.strictEqual(await M.escribirStock(prod, 7, 'vendido', 'ahora'), 'no'); }));
    assert.deepStrictEqual([stockDe('A01'), prod.stock_actual, prod.estado_unidad, prod.ultima_actualizacion], [5, '6', 'disponible', 'antes']);
    // un cache sin stock cargado ('' = 0) tambien se deshace
    await aprobado('');
    prod = cache.stock[0];
    await conConsola(() => conAxios(fallaPut('STOCK'), async () => { assert.strictEqual(await M.escribirStock(prod, 2, 'disponible', 'ahora'), 'no'); }));
    assert.strictEqual(prod.stock_actual, '0');
    // no sale y la fila ya no esta en la planilla: no sale (vuelve)
    await aprobado(5);
    prod = cache.stock[0];
    sim.hojas.STOCK.splice(1, 1);
    await conConsola(async () => { assert.strictEqual(await M.escribirStock(prod, 7, 'disponible', 'ahora'), 'no'); });
    assert.strictEqual(prod.stock_actual, '5');
    // no sale y ni se puede leer: dudoso
    await aprobado(5);
    prod = cache.stock[0];
    const getOriginal = axios.get;
    await conConsola(() => conAxios({ ...fallaPut('STOCK'), get: (u, o) => (decodeURIComponent(u).includes('/values/STOCK!A:Z') ? Promise.reject(rechazo()) : getOriginal(u, o)) }, async () => { assert.strictEqual(await M.escribirStock(prod, 7, 'disponible', 'ahora'), 'dudoso'); }));
    assert.strictEqual(stockDe('A01'), 5);
  }],

  ['venderUnidades: baja la cantidad (el estado queda o pasa a "vendido" si llega a 0); si Google no escribe, dice que no y el stock del cache vuelve', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 }), acc({ numero_serie: 'A02', modelo: 'Luz', stock_actual: 2, estado_unidad: '' }), bici({ numero_serie: 'B01', stock_actual: 1 })] });
    const por = s => cache.stock.find(p => p.numero_serie === s);
    assert.deepStrictEqual(await M.venderUnidades(por('A01'), 3, 'ts'), { resultado: 'ok', queda: 2 });
    assert.deepStrictEqual([stockDe('A01'), porSerie().A01.estado_unidad], [2, 'disponible']);
    assert.deepStrictEqual(await M.venderUnidades(por('A02'), 1, 'ts'), { resultado: 'ok', queda: 1 });
    assert.strictEqual(porSerie().A02.estado_unidad, 'disponible', 'sin estado cargado queda "disponible"');
    assert.deepStrictEqual(await M.venderUnidades(por('B01'), 1, 'ts'), { resultado: 'ok', queda: 0 });
    assert.deepStrictEqual([stockDe('B01'), porSerie().B01.estado_unidad], [0, 'vendido']);
    await conConsola(() => conAxios(fallaPut('STOCK'), async () => { assert.deepStrictEqual(await M.venderUnidades(por('A01'), 1, 'ts'), { resultado: 'no', queda: 1 }); }));
    assert.deepStrictEqual([stockDe('A01'), por('A01').stock_actual], [2, '2']);
  }],

  ['trasladar: cambia la ubicacion y deja el renglon; sin producto, no escribe nada; si Google no escribe la ubicacion, RELEE: "no" y el cache vuelve, o sigue si llego igual, o "dudoso" si ni se puede leer; si no se puede anotar el renglon, "sin-historial"', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 }), acc({ numero_serie: ' A02 ', modelo: 'Luz', stock_actual: 3 })], HISTORIAL: [] });
    assert.strictEqual(await M.trasladar('A01', 'local', 'galpon', 7, 'Operador', unaOp()), 'ok');
    assert.strictEqual(porSerie().A01.ubicacion, 'galpon');
    const h = sim.filas('HISTORIAL');
    assert.deepStrictEqual(h.map(x => [x.tipo, x.estado, x.id_producto, String(x.cantidad), x.referencia_doc, String(x.telegram_id_operador), x.nombre_operador]), [['transferencia', 'realizado', 'A01', '5', 'local → galpon', '7', 'Operador']]);
    assert.strictEqual(await M.trasladar('NO-HAY', 'local', 'galpon', 7, 'Operador', unaOp()), 'sin-producto');
    assert.strictEqual(await M.trasladar(undefined, 'local', 'galpon', 7, 'Operador', unaOp()), 'sin-producto');
    await conConsola(() => conAxios(fallaPut('STOCK'), async () => { assert.strictEqual(await M.trasladar('A01', 'galpon', 'local', 7, 'Operador', unaOp()), 'no'); }));
    assert.deepStrictEqual([porSerie().A01.ubicacion, cache.stock[0].ubicacion], ['galpon', 'galpon'], 'sigue donde estaba, en la planilla y en el cache');
    assert.strictEqual(sim.filas('HISTORIAL').length, 1);
    const sinRenglon = unaOp();
    await conConsola(() => conAxios(fallaPut('HISTORIAL'), async () => { assert.strictEqual(await M.trasladar('A01', 'galpon', 'local', 7, 'Operador', sinRenglon), 'sin-historial'); }));
    assert.strictEqual(porSerie().A01.ubicacion, 'local', 'el traslado SI se hizo');
    assert.strictEqual(sim.filas('HISTORIAL').length, 1);
    // (ronda 7) la MISMA operacion de nuevo (Terminar): el renglon se anota UNA vez, con su id
    sinRenglon.reintento = true;
    assert.strictEqual(await M.trasladar('A01', 'galpon', 'local', 7, 'Operador', sinRenglon), 'ok');
    assert.strictEqual(await M.trasladar('A01', 'galpon', 'local', 7, 'Operador', sinRenglon), 'ok');
    assert.deepStrictEqual(sim.filas('HISTORIAL').map(x => x.id_movimiento).filter(x => x === sinRenglon.id('trf')).length, 1);
    sim.hojas.HISTORIAL.splice(2);   // (como estaba antes de terminarla)
    // la respuesta se pierde con el cambio hecho: relee, ve que llego y sigue (deja su renglon); no dice "sigue en el origen"
    const original = axios.put;
    await conConsola(() => conAxios({ put: async (u, b, o) => { const r = await original(u, b, o); if (enHoja(u, 'STOCK')) throw rechazo(); return r; } }, async () => { assert.strictEqual(await M.trasladar('A01', 'local', 'galpon', 7, 'Operador', unaOp()), 'ok'); }));
    assert.deepStrictEqual([porSerie().A01.ubicacion, cache.stock[0].ubicacion, sim.filas('HISTORIAL').length], ['galpon', 'galpon', 2]);
    // no sale y DESPUES ni se puede leer la planilla: "dudoso" (el cache queda como estaba)
    const getOriginal = axios.get;
    let cayo = false;
    const despuesCae = { put: () => { cayo = true; return Promise.reject(rechazo()); }, get: (u, o) => (cayo && decodeURIComponent(u).includes('/values/STOCK!A:Z') ? Promise.reject(rechazo()) : getOriginal(u, o)) };
    await conConsola(() => conAxios(despuesCae, async () => { assert.strictEqual(await M.trasladar('A01', 'galpon', 'local', 7, 'Operador', unaOp()), 'dudoso'); }));
    assert.deepStrictEqual([porSerie().A01.ubicacion, cache.stock[0].ubicacion, sim.filas('HISTORIAL').length], ['galpon', 'galpon', 2]);
    // ronda 4: lee la planilla ANTES (la cantidad del renglon es la real); si no puede, no hace nada
    await conConsola(() => conAxios({ get: () => Promise.reject(rechazo()) }, async () => { assert.strictEqual(await M.trasladar('A01', 'galpon', 'local', 7, 'Operador', unaOp()), 'sin-leer'); }));
    assert.strictEqual(porSerie().A01.ubicacion, 'galpon');
    // no sale y la fila desaparecio de la planilla en el medio: "no"
    await conConsola(() => conAxios({ put: () => { sim.hojas.STOCK.splice(1, 1); return Promise.reject(rechazo()); } }, async () => { assert.strictEqual(await M.trasladar('A01', 'galpon', 'local', 7, 'Operador', unaOp()), 'no'); }));
    assert.strictEqual(cache.stock[0].ubicacion, 'galpon');
    // ya no esta en la planilla (aunque el cache lo tenga): "sin-producto"
    assert.strictEqual(await M.trasladar('A01', 'galpon', 'local', 7, 'Operador', unaOp()), 'sin-producto');
  }],

  ['soltarProductoNuevo: null si no corresponde (producto de antes, con stock, con otro movimiento, tocado despues, que no esta); true si lo saca; false si no pudo', async () => {
    const t = '01-10-2026 10:00:00';
    const nuevo = (serie, o = {}) => acc({ numero_serie: serie, stock_actual: 0, estado_unidad: 'disponible', fecha_ingreso: t, ultima_actualizacion: t, ...o });
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [nuevo('A01'), nuevo('A02', { stock_actual: 4 }), nuevo('A03'), nuevo('A04', { ultima_actualizacion: 'despues' }), nuevo('A05', { fecha_ingreso: 'antes' }), nuevo('A06'), nuevo('A07')],
      MOVIMIENTOS_PENDIENTES: ['A01', 'A02', 'A03', 'A04', 'A05', 'A06'].map(s => mov({ id_movimiento: `M-${s}`, numero_serie: s, id_producto: s, fecha_creacion: t }))
        .concat([mov({ id_movimiento: 'M-OTRO', numero_serie: '', id_producto: 'A03', fecha_creacion: 'otro dia' }), mov({ id_movimiento: 'M-X', numero_serie: 'A99', id_producto: 'A99', fecha_creacion: t }), mov({ id_movimiento: 'M-S', numero_serie: '', id_producto: 'A07', fecha_creacion: t })]) });
    const de = id => cache.movimientos.find(m => m.id_movimiento === id);
    for (const id of ['M-A02', 'M-A03', 'M-A04', 'M-A05', 'M-X']) assert.strictEqual(await M.soltarProductoNuevo(de(id)), null, id);
    assert.deepStrictEqual(Object.keys(porSerie()).sort(), ['A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'A07']);
    assert.strictEqual(await M.soltarProductoNuevo(de('M-A01')), true);
    assert.strictEqual(await M.soltarProductoNuevo(de('M-S')), true, 'solo con id_producto tambien');
    assert.deepStrictEqual(Object.keys(porSerie()).sort(), ['A02', 'A03', 'A04', 'A05', 'A06']);
    const postOriginal = axios.post;
    await conConsola(() => conAxios({ post: (u, b, o) => (/values:batchClear/.test(u) ? Promise.reject(rechazo()) : postOriginal(u, b, o)) }, async () => { assert.strictEqual(await M.soltarProductoNuevo(de('M-A06')), false); }));
  }],

  ['serieAutomatica: la siguiente libre por tipo contando STOCK, movimientos y HISTORIAL (una serie de un producto que ya no esta no se reutiliza); si no se puede leer el HISTORIAL, con lo que hay en memoria', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')],
      STOCK: [bici({ numero_serie: 'B02' }), bici({ numero_serie: 'B03 ' }), cuadro({ numero_serie: 'C01' }), acc({ numero_serie: 'A01' }), acc({ numero_serie: 'BIC-054', tipo: 'otro' }), acc({ numero_serie: '' })],
      MOVIMIENTOS_PENDIENTES: [mov({ numero_serie: 'B07', id_producto: 'B07' }), mov({ id_movimiento: 'M2', numero_serie: '', id_producto: 'A09' })],
      HISTORIAL: [{ id_movimiento: 'H1', id_producto: 'B12', estado: 'rechazado' }, { id_movimiento: 'H2', id_producto: 'C04', estado: 'aprobado' }, { id_movimiento: 'H3', id_producto: '', estado: 'aprobado' }] });
    assert.strictEqual(await M.serieAutomatica('bicicleta'), 'B13', 'la B12 esta en el HISTORIAL');
    assert.strictEqual(await M.serieAutomatica('Cuadro'), 'C05');
    assert.strictEqual(await M.serieAutomatica('accesorio'), 'A10', 'la A09 esta en un movimiento que solo trae id_producto');
    assert.strictEqual(await M.serieAutomatica('otro'), 'P01', 'BIC-054 no es una serie numerada de "P"');
    assert.strictEqual(await M.serieAutomatica(undefined), 'P01');
    // sin poder leer el HISTORIAL: STOCK y movimientos
    const getOriginal = axios.get;
    await conAxios({ get: (u, o) => (decodeURIComponent(u).includes('/values/HISTORIAL!') ? Promise.reject(rechazo()) : getOriginal(u, o)) }, async () => {
      assert.strictEqual(await M.serieAutomatica('bicicleta'), 'B08');
    });
    // una planilla sin series: la primera
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [] });
    assert.strictEqual(await M.serieAutomatica('bicicleta'), 'B01');
  }],
]);
