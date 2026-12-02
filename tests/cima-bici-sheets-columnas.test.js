'use strict';
// lib/sheets.js, CIMA DE STRYKER (01/12/2026): las columnas opcionales (id_operacion) que el bot escribe SOLO si la pestana las tiene, justo despues de las suyas.
//  - el titulo se reconoce aunque tenga espacios de mas (" id_operacion ": asi se tipea a mano);
//  - la lista de opcionales de una hoja puede tener MAS DE UNA: la segunda va en la columna que sigue a la primera (hoy cada hoja tiene una sola; la regla es general);
//  - una hoja SIN opcionales (HISTORIAL...) escribe exactamente sus titulos, ni una columna mas; una hoja sin su fila de titulos (vacia) tampoco rompe nada.
// Planilla de mentira, datos inventados. Correr desde bot-node:  node tests/correr.js cima-bici-sheets-columnas
const { sim, assert, conConsola, conAxios, cache } = require('./ayudas');
const S = require('../lib/sheets');
const cacheDe = (serie) => cache.stock.find((p) => p.numero_serie === serie);

const venta = (extra) => ({ fecha: '20-11-2026 10:00:00', nombre: 'Cliente de prueba', descripcion: 'Casco de prueba', precio: '15000', forma_pago: 'Efectivo', operador: 'Pablo', factura_realizada: 'FALSE', ...extra });
const base = () => sim.planilla({ USUARIOS: [], STOCK: [], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [] });
/** El rango A1 de la ultima escritura (PUT) a esa hoja. */
const rangoEscrito = (hoja) => {
  const puts = sim.llamadas.filter((l) => l.metodo === 'put' && decodeURIComponent(l.url).includes(`/values/${hoja}!`));
  return decodeURIComponent(puts[puts.length - 1].url).split('/values/')[1].split('?')[0];
};
/** Corre fn con una hoja que admite dos opcionales (id_operacion y otra) y deja todo como estaba. */
async function conDosOpcionales(hoja, fn) {
  const guardada = S.OPCIONALES[hoja];
  S.OPCIONALES[hoja] = ['id_operacion', 'otra'];
  try { return await fn(); } finally { S.OPCIONALES[hoja] = guardada; }
}

sim.correr([
  ['el titulo de la columna opcional se reconoce con espacios de mas (" id_operacion ") y el id se escribe en su lugar', async () => {
    await base();
    sim.hojas.VENTAS_BICICLETAS[0][S.HEADERS.VENTAS_BICICLETAS.length] = '  id_operacion ';
    const ok = await S.appendRow('VENTAS_BICICLETAS', venta({ id_operacion: 'OP-ESPACIOS' }), { esperar: true });
    assert.strictEqual(ok, true);
    assert.strictEqual(sim.hojas.VENTAS_BICICLETAS[1][7], 'OP-ESPACIOS');
    assert.strictEqual(rangoEscrito('VENTAS_BICICLETAS'), 'VENTAS_BICICLETAS!A2:H2');
  }],

  ['al LEER, el titulo opcional con espacios de mas (" id_operacion ") tambien se reconoce: el id queda en su campo', async () => {
    await base();
    const T = S.HEADERS.STOCK.length;
    sim.hojas.STOCK[0][T] = ' id_operacion  ';
    sim.hojas.STOCK[1] = [...S.HEADERS.STOCK.map((h) => (h === 'numero_serie' ? 'SERIE-1' : '')), 'OP-LEIDA'];
    const filas = await S.loadSheet('STOCK');
    assert.strictEqual(filas.length, 1);
    assert.strictEqual(filas[0].id_operacion, 'OP-LEIDA');
    assert.deepStrictEqual(Object.keys(filas[0]).filter((k) => /operacion/.test(k)), ['id_operacion'], 'ni una propiedad con los espacios');
  }],

  ['upsertRow: la opcional que la pestana TIENE se escribe y queda en el cache; la que NO tiene, ni en la planilla ni en el cache', async () => {
    const stock = (serie) => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', numero_serie: serie, stock_actual: 3, estado_unidad: 'disponible' });
    await sim.planilla({ STOCK: [stock('S-CON')] });
    sim.hojas.STOCK[0][S.HEADERS.STOCK.length] = 'id_operacion';
    await S.refreshCache();
    assert.strictEqual(await S.upsertRow('STOCK', { numero_serie: 'S-CON', stock_actual: 2, id_operacion: 'OP-9' }, 'numero_serie', { esperar: true }), true);
    assert.strictEqual(cacheDe('S-CON').id_operacion, 'OP-9');
    assert.strictEqual(sim.hojas.STOCK[1][S.HEADERS.STOCK.length], 'OP-9');
    // la misma hoja, sin la columna: el cache no se queda con un dato que la planilla no tiene
    await sim.planilla({ STOCK: [stock('S-SIN')] });
    assert.strictEqual(await S.upsertRow('STOCK', { numero_serie: 'S-SIN', stock_actual: 2, id_operacion: 'OP-10' }, 'numero_serie', { esperar: true }), true);
    assert.ok(!('id_operacion' in cacheDe('S-SIN')));
    assert.strictEqual(Number(cacheDe('S-SIN').stock_actual), 2);
    // un dato que no es columna de nadie (ni opcional) el cache lo toma igual, como siempre
    await S.upsertRow('STOCK', { numero_serie: 'S-SIN', nota_interna: 'a mano' }, 'numero_serie', { esperar: true });
    assert.strictEqual(cacheDe('S-SIN').nota_interna, 'a mano');
    // y las hojas SIN opcionales (USUARIOS) siguen igual
    await sim.planilla({ USUARIOS: [{ telegram_id: 7, nombre: 'Prueba', rol: 'operador', activo: 'TRUE' }] });
    await S.upsertRow('USUARIOS', { telegram_id: 7, nombre: 'Prueba 2' }, 'telegram_id', { esperar: true });
    assert.strictEqual(cache.usuarios[0].nombre, 'Prueba 2');
  }],

  ['una hoja con solo los titulos (sin ninguna fila) se lee vacia', async () => {
    await base();
    assert.deepStrictEqual(await S.loadSheet('STOCK'), []);
  }],

  ['Google contesta values: [] (ni los titulos): cada hoja se lee vacia, sin tirar error; con y sin columnas opcionales (STOCK, VENTAS_*, COMPRAS) y sin ellas', async () => {
    await base();
    const hojas = ['STOCK', 'VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS', 'COMPRAS', 'USUARIOS', 'SESIONES', 'FACTURAS', 'MOVIMIENTOS_PENDIENTES', 'CATALOGO_PROVEEDORES'];
    for (const hoja of hojas) {
      const leidas = await conAxios({ get: async (url) => (url.includes(`/values/${hoja}!`) ? { data: { values: [] } } : { data: {} }) }, () => S.loadSheet(hoja));
      assert.deepStrictEqual(leidas, [], hoja);
    }
  }],

  ['lo que quedo sin titulos (values: []) no rompe la escritura: upsertRow escribe solo las columnas del bot (A..S) y el id opcional no va ni a la planilla ni al cache', async () => {
    const stock = (serie) => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', numero_serie: serie, stock_actual: 3, estado_unidad: 'disponible' });
    await sim.planilla({ STOCK: [stock('S-VACIO')] });
    await conAxios({ get: async () => ({ data: { values: [] } }) }, () => S.loadSheet('STOCK'));
    assert.strictEqual(await S.upsertRow('STOCK', { numero_serie: 'S-VACIO', stock_actual: 1, id_operacion: 'OP-X' }, 'numero_serie', { esperar: true }), true);
    assert.strictEqual(Number(sim.hojas.STOCK[1][S.HEADERS.STOCK.indexOf('stock_actual')]), 1);
    assert.ok(!sim.hojas.STOCK[1].includes('OP-X'), 'el id no se escribio');
    assert.ok(!('id_operacion' in cacheDe('S-VACIO')));
    assert.strictEqual(rangoEscrito('STOCK'), `STOCK!A2:${String.fromCharCode(64 + S.HEADERS.STOCK.length)}2`);
  }],

  ['bordes del titulo opcional: la palabra "undefined" (lo que daria un titulo que falta), una celda vacia, un numero o un titulo mas corto NO cuentan como la columna', async () => {
    for (const titulo of ['undefined', '', 0, 'id_operacion_otra', 'ID_OPERACION']) {
      await base();
      sim.hojas.VENTAS_ACCESORIOS[0][S.HEADERS.VENTAS_ACCESORIOS.length] = titulo;
      await S.appendRow('VENTAS_ACCESORIOS', venta({ id_operacion: 'OP-NO' }), { esperar: true });
      assert.strictEqual(rangoEscrito('VENTAS_ACCESORIOS'), 'VENTAS_ACCESORIOS!A2:G2', `titulo ${JSON.stringify(titulo)}`);
      assert.ok(!sim.hojas.VENTAS_ACCESORIOS[1].includes('OP-NO'));
    }
    // la fila de titulos mas corta que las columnas del bot (una pestana recortada)
    await base();
    sim.hojas.VENTAS_BICICLETAS[0].length = 3;
    await S.appendRow('VENTAS_BICICLETAS', venta({ id_operacion: 'OP-NO' }), { esperar: true });
    assert.strictEqual(rangoEscrito('VENTAS_BICICLETAS'), 'VENTAS_BICICLETAS!A2:G2');
  }],

  ['con DOS opcionales en una hoja, cada una va en SU columna (la segunda justo despues de la primera) y las dos se escriben', async () => {
    await base();
    await conDosOpcionales('VENTAS_ACCESORIOS', async () => {
      sim.hojas.VENTAS_ACCESORIOS[0][7] = 'id_operacion';
      sim.hojas.VENTAS_ACCESORIOS[0][8] = 'otra';
      await S.appendRow('VENTAS_ACCESORIOS', venta({ id_operacion: 'OP-UNO', otra: 'DATO-DOS' }), { esperar: true });
      assert.deepStrictEqual(sim.hojas.VENTAS_ACCESORIOS[1].slice(6, 9), ['FALSE', 'OP-UNO', 'DATO-DOS']);
      assert.strictEqual(rangoEscrito('VENTAS_ACCESORIOS'), 'VENTAS_ACCESORIOS!A2:I2');
    });
  }],

  ['con DOS opcionales y la pestana SOLO con la segunda, la primera (que no tiene) se manda null: Google no toca esa celda', async () => {
    await base();
    await conDosOpcionales('VENTAS_ACCESORIOS', async () => {
      sim.hojas.VENTAS_ACCESORIOS[0][8] = 'otra';
      await S.appendRow('VENTAS_ACCESORIOS', venta({ id_operacion: 'OP-NO-VA', otra: 'DATO-DOS' }), { esperar: true });
      const put = sim.llamadas.filter((l) => l.metodo === 'put' && l.url.includes('/values/VENTAS_ACCESORIOS!')).pop();
      assert.deepStrictEqual(put.body.values[0].slice(7), [null, 'DATO-DOS']);
      assert.strictEqual(sim.hojas.VENTAS_ACCESORIOS[1][8], 'DATO-DOS');
    });
  }],

  ['con DOS opcionales, la segunda puesta en OTRA columna no se lee y el aviso dice cual es la suya (la que sigue a la primera)', async () => {
    await base();
    await conDosOpcionales('VENTAS_BICICLETAS', async () => {
      const t = sim.hojas.VENTAS_BICICLETAS[0];
      t[7] = 'id_operacion'; t[8] = 'otra_cosa'; t[9] = 'otra';
      sim.hojas.VENTAS_BICICLETAS[1] = [...Array(7).fill('x'), 'OP-1', 'nada', 'DATO-EN-LUGAR-MALO'];
      let filas;
      const dicho = await conConsola(async () => { filas = await S.loadSheet('VENTAS_BICICLETAS'); });
      assert.strictEqual(filas[0].id_operacion, 'OP-1');
      assert.ok(!('otra' in filas[0]), 'la que esta en otra columna no se lee');
      assert.ok(!('null' in filas[0]), 'ni queda su dato bajo una propiedad "null"');
      assert.strictEqual(dicho.warn.length, 1);
      assert.match(dicho.warn[0], /tiene el titulo otra en la columna J: el bot la usa solo en I /);
    });
  }],

  ['una hoja SIN opcionales (HISTORIAL) se escribe con sus titulos justos, ni una columna mas', async () => {
    await base();
    await S.appendRow('HISTORIAL', { id_movimiento: 'M-1', tipo: 'entrada', estado: 'aprobado', cantidad: 1 }, { esperar: true });
    assert.strictEqual(rangoEscrito('HISTORIAL'), `HISTORIAL!A2:${String.fromCharCode(64 + S.HEADERS.HISTORIAL.length)}2`);
    const put = sim.llamadas.filter((l) => l.metodo === 'put' && l.url.includes('/values/HISTORIAL!')).pop();
    assert.strictEqual(put.body.values[0].length, S.HEADERS.HISTORIAL.length);
  }],

  ['una hoja con opcionales pero SIN fila de titulos (vacia) se escribe con sus titulos y sin la opcional', async () => {
    await base();
    sim.hojas.VENTAS_ACCESORIOS.length = 0;   // (ni la fila 1: Google no manda "values")
    const ok = await S.appendRow('VENTAS_ACCESORIOS', venta({ id_operacion: 'OP-VACIA' }), { esperar: true });
    assert.strictEqual(ok, true);
    assert.strictEqual(rangoEscrito('VENTAS_ACCESORIOS'), 'VENTAS_ACCESORIOS!A2:G2');
    assert.ok(!sim.hojas.VENTAS_ACCESORIOS[1].includes('OP-VACIA'));
  }],
]);
