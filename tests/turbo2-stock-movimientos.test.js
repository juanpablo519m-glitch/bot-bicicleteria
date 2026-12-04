'use strict';
// lib/stock-movimientos.js, TURBO 2 (04/12/2026): lo que mueve el stock de un producto. Stryker lo midio en 93,9 % (18 vivos); estas pruebas atrapan los que cambian lo que el bot hace:
//  - enFila: la tercera operacion de un producto espera a la SEGUNDA aunque la primera ya haya terminado (nada escribe el stock de un producto mientras otra suya esta en curso);
//  - leerProducto: sin serie (vacia, solo espacios, null) NO hay producto, aunque haya otro producto sin serie en STOCK (no se toma una fila "sin serie" como si fuera esa);
//  - escribirStock con una marca { ultima_actualizacion } sin id (sin la columna id_operacion): la hora SE ESCRIBE en la fila;
//  - escribirStock: si Google dijo que salio, es 'ok' sin volver a leer (si la lectura de comprobacion fallara, no pasa a 'dudoso');
//  - trasladar: el renglon de HISTORIAL queda con quien aprueba VACIO (el traslado es directo, no lo aprueba nadie).
// Los 8 vivos que quedan son EQUIVALENTES (cada uno, explicado):
//  - L22 `(p.estado_unidad || '')` -> `|| "Stryker was here!"`: con el estado vacio da un texto que tampoco es 'vendido' ni 'inactivo': el mismo resultado.
//  - L33 `.toLowerCase()` -> `.toUpperCase()`: la clave de la fila por producto solo se compara con la clave de otra llamada, las dos pasadas por lo mismo.
//  - L37 (tres: el bloque `{}`, la condicion `false` y sacar el `delete`): el borrado de `_filas` cuando la ultima operacion de un producto termino es SOLO limpieza de memoria (una promesa ya
//    cumplida en el mapa, o ninguna, da lo mismo al encadenar el siguiente trabajo). LO QUE SI SE NOTA -borrar la clave de una operacion que sigue pendiente: la condicion `true` y el `!==`-
//    lo atrapa el caso de la tercera operacion.
//  - L62 `!(k in real)` -> `true`: borra del cache TODAS las claves de la fila vieja y enseguida `Object.assign(p, real)` las vuelve a poner con lo que dice la planilla: el mismo objeto, los mismos valores.
//  - L151 `.catch(() => [])` -> `["Stryker was here"]`: un texto no tiene `id_producto` (undefined) y las series vacias se descartan: el mismo resultado.
//  - L153 `String(s || '')` -> `String(s || "Stryker was here!")`: ese texto empieza con "S" y los prefijos de serie son B, C, A y P: nunca coincide.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js turbo2-stock-movimientos
const { sim, assert, axios, cache, acc, persona, porSerie, conAxios, conConsola } = require('./ayudas');
const M = require('../lib/stock-movimientos');

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const T = '20-11-2026 10:00:00';

sim.correr([
  ['enFila: aunque la primera ya termino, una tercera operacion del producto espera a la SEGUNDA (que sigue en curso)', async () => {
    const orden = [];
    const primera = M.enFila('A01', async () => { orden.push('1-ini'); await espera(20); orden.push('1-fin'); });
    const segunda = M.enFila('A01', async () => { orden.push('2-ini'); await espera(80); orden.push('2-fin'); });
    await primera;
    await espera(30);   // (la segunda ya empezo y sigue corriendo)
    assert.deepStrictEqual(orden, ['1-ini', '1-fin', '2-ini']);
    const tercera = M.enFila('A01', async () => { orden.push('3-ini'); });
    await Promise.all([segunda, tercera]);
    assert.deepStrictEqual(orden, ['1-ini', '1-fin', '2-ini', '2-fin', '3-ini'], 'la tercera empezo recien cuando termino la segunda');
  }],

  ['leerProducto / productoReal: sin serie (vacia, solo espacios, null) no hay producto, aunque en STOCK haya otro SIN serie', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: '', marca: 'Bell', modelo: 'Timbre' }), acc({ numero_serie: 'A01' })] });
    for (const serie of ['', '   ', undefined, null]) {
      assert.deepStrictEqual(await M.leerProducto(serie), { p: null }, JSON.stringify(serie));
      assert.strictEqual(await M.productoReal(serie), null, JSON.stringify(serie));
    }
    assert.strictEqual((await M.productoReal(' a01 ')).numero_serie, 'A01', 'con serie, la fila de esa serie');
  }],

  ['escribirStock con una marca { ultima_actualizacion } sin id: la hora se escribe en la fila (y la que no trae id no escribe ninguno)', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: 'antes' })] });
    const prod = cache.stock[0];
    assert.strictEqual(await M.escribirStock(prod, 4, 'disponible', { ultima_actualizacion: T, id_operacion: '' }), 'ok');
    assert.deepStrictEqual([Number(porSerie().A01.stock_actual), porSerie().A01.ultima_actualizacion], [4, T]);
  }],

  ['escribirStock: si Google confirmo la escritura es "ok" sin volver a leer (aunque despues la planilla no se pueda leer)', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })] });
    const prod = cache.stock[0], original = axios.put;
    const resultado = await conConsola(() => conAxios({ put: async (u, b, o) => { const r = await original(u, b, o); if (decodeURIComponent(u).includes('/values/STOCK!')) sim.fallarLectura.add('STOCK'); return r; } },
      async () => { assert.strictEqual(await M.escribirStock(prod, 3, 'disponible', T), 'ok'); }));
    assert.strictEqual(Number(porSerie().A01.stock_actual), 3);
    assert.deepStrictEqual(resultado.error, [], 'sin errores en el registro');
  }],

  ['trasladar: el renglon de HISTORIAL queda SIN aprobador (el traslado es directo: nadie lo aprueba)', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [] });
    assert.strictEqual(await M.trasladar('A01', 'local', 'galpon', 7, 'Operador', { id: (k) => (k === 'ts' ? T : 'TRF-TURBO2'), reintento: false }), 'ok');
    const [h] = sim.filas('HISTORIAL');
    assert.deepStrictEqual([h.telegram_id_aprobador, h.nombre_aprobador, h.motivo_rechazo, h.notas_aprobador], ['', '', '', 'Traslado directo: no lleva aprobación']);
  }],
]);
