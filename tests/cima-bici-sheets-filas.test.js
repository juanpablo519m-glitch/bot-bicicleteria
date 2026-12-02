'use strict';
// lib/sheets.js, CIMA DE STRYKER (01/12/2026): buscar y tocar UNA fila por su clave: leerFilaReal, escribirAparte (stock_antes en T), vaciarFila y reescribirCelda.
// Lo que estas pruebas fijan, que antes nadie miraba:
//  - la clave se compara sin espacios de mas (una celda " S-3 " es la fila S-3), en la planilla y en el cache;
//  - la fila correcta del cache es la que se actualiza (no la primera) y la que se saca es la primera si es la que era;
//  - si la fila ya no esta en la planilla, no se escribe nada; el rango que se limpia llega justo hasta la ultima columna del bot;
//  - una escritura que falla se anota en el registro con su etiqueta ([aparte], [celda]) y dice que no salio.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js cima-bici-sheets-filas
const { sim, assert, cache, conAxios, conConsola } = require('./ayudas');
const S = require('../lib/sheets');

const stock = (serie) => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', numero_serie: serie, stock_actual: 3, estado_unidad: 'disponible' });
const movimiento = (id) => ({ id_movimiento: id, tipo: 'entrada', estado: 'aprobando', id_producto: 'A01', numero_serie: 'A01', cantidad: 2 });
const COL_T = S.POR_POSICION.MOVIMIENTOS_PENDIENTES.stock_antes;
const puts = (hoja) => sim.llamadas.filter((l) => l.metodo === 'put' && decodeURIComponent(l.url).includes(`/values/${hoja}!`));

sim.correr([
  ['leerFilaReal: encuentra la fila aunque la celda tenga espacios de mas, y devuelve null si no esta (tambien con un campo que no existe)', async () => {
    await sim.planilla({ STOCK: [stock('S-1'), stock(' S-3 ')] });
    const f = await S.leerFilaReal('STOCK', 'numero_serie', ' S-3');
    assert.ok(f, 'la encontro');
    assert.strictEqual(f.numero_serie, ' S-3 ');
    assert.strictEqual(f._rowNum, 3);
    assert.strictEqual(await S.leerFilaReal('STOCK', 'numero_serie', 'S-9'), null);
    // un campo que ninguna fila tiene: ninguna coincide, ni siquiera con la clave "undefined"
    assert.strictEqual(await S.leerFilaReal('STOCK', 'campo_que_no_existe', 'undefined'), null);
  }],

  ['escribirAparte: stock_antes va en T de LA fila, y es esa fila (no la primera) la que se actualiza en el cache; la clave del cache con espacios de mas tambien', async () => {
    await sim.planilla({ MOVIMIENTOS_PENDIENTES: [movimiento('M1'), movimiento(' M2 ')] });
    assert.strictEqual(await S.escribirAparte('MOVIMIENTOS_PENDIENTES', 'id_movimiento', 'M2', 'stock_antes', 7), 'ok');
    assert.strictEqual(String(sim.hojas.MOVIMIENTOS_PENDIENTES[2][COL_T]), '7');
    assert.strictEqual(sim.hojas.MOVIMIENTOS_PENDIENTES[1][COL_T], undefined, 'la primera fila no se toca');
    assert.strictEqual(cache.movimientos[1].stock_antes, 7, 'el cache de M2');
    assert.ok(cache.movimientos[0].stock_antes !== 7, 'el cache de M1 queda como estaba');
  }],

  ['escribirAparte: si la fila ya no esta en la planilla no escribe nada y dice "no"', async () => {
    await sim.planilla({ MOVIMIENTOS_PENDIENTES: [movimiento('M1')] });
    sim.hojas.MOVIMIENTOS_PENDIENTES.length = 1;   // (alguien la borro a mano: queda solo el titulo)
    sim.llamadas.length = 0;
    assert.strictEqual(await S.escribirAparte('MOVIMIENTOS_PENDIENTES', 'id_movimiento', 'M1', 'stock_antes', 7), 'no');
    assert.strictEqual(puts('MOVIMIENTOS_PENDIENTES').length, 0, 'ninguna escritura');
    assert.ok(cache.movimientos[0].stock_antes !== 7);
  }],

  ['escribirAparte: una escritura que falla se anota con "[aparte]" (hoja, campo y motivo) y devuelve "no"', async () => {
    await sim.planilla({ MOVIMIENTOS_PENDIENTES: [movimiento('M1')] });
    let r;
    const dicho = await conConsola(() => conAxios({ put: async () => { throw new Error('se cayo Google'); } }, async () => { r = await S.escribirAparte('MOVIMIENTOS_PENDIENTES', 'id_movimiento', 'M1', 'stock_antes', 7); }));
    assert.strictEqual(r, 'no');
    assert.deepStrictEqual(dicho.error, ['[aparte] MOVIMIENTOS_PENDIENTES stock_antes se cayo Google']);
  }],

  ['vaciarFila: saca del cache la PRIMERA fila si es la que era, y limpia en la planilla justo hasta la ultima columna del bot', async () => {
    await sim.planilla({ STOCK: [stock('S-1'), stock('S-2')] });
    sim.llamadas.length = 0;
    assert.strictEqual(await S.vaciarFila('STOCK', 'numero_serie', 'S-1'), true);
    assert.deepStrictEqual(cache.stock.map((p) => p.numero_serie), ['S-2'], 'ya no esta en el cache');
    const limpieza = sim.llamadas.find((l) => l.metodo === 'post' && /values:batchClear$/.test(l.url));
    const ultima = String.fromCharCode(64 + S.HEADERS.STOCK.length);
    assert.deepStrictEqual(limpieza.body.ranges, [`STOCK!A2:${ultima}2`]);
    assert.strictEqual(sim.filas('STOCK').length, 1);
  }],

  ['vaciarFila: la clave del cache con espacios de mas (" S-1 ") tambien se encuentra', async () => {
    await sim.planilla({ STOCK: [stock('S-2'), stock(' S-1 ')] });
    assert.strictEqual(await S.vaciarFila('STOCK', 'numero_serie', 'S-1'), true);
    assert.deepStrictEqual(cache.stock.map((p) => p.numero_serie), ['S-2']);
  }],

  ['upsertRow con esperar: una SESION que ya no esta en la planilla se vuelve a escribir entera y dice true; una fila de otra hoja en el mismo caso dice false y no escribe', async () => {
    await sim.planilla({ SESIONES: [{ telegram_id: 77, estado: 'menu', datos: '{}', ts: '1' }], STOCK: [stock('S-1')] });
    sim.hojas.SESIONES.length = 1;   // (alguien borro la fila a mano: queda solo el titulo)
    sim.hojas.STOCK.length = 1;
    assert.strictEqual(await S.upsertRow('SESIONES', { telegram_id: 77, estado: 'otro' }, 'telegram_id', { esperar: true }), true);
    assert.strictEqual(String(sim.hojas.SESIONES[1][0]), '77');
    assert.strictEqual(sim.hojas.SESIONES[1][1], 'otro');
    const dicho = await conConsola(async () => {
      assert.strictEqual(await S.upsertRow('STOCK', { numero_serie: 'S-1', stock_actual: 1 }, 'numero_serie', { esperar: true }), false);
    });
    assert.deepStrictEqual(dicho.error, ['[upsert] STOCK: numero_serie=S-1 ya no está en la planilla, no se escribe']);
    assert.strictEqual(sim.hojas.STOCK.length, 1, 'no se escribio nada');
  }],

  ['reescribirCelda: si la escritura falla se anota con "[celda]" (hoja, campo y motivo) y devuelve false', async () => {
    await sim.planilla({ VENTAS_ACCESORIOS: [{ fecha: '20-11-2026 10:00:00', nombre: 'Cliente de prueba', descripcion: 'Casco', precio: '15000', forma_pago: 'Efectivo', operador: 'Pablo', factura_realizada: 'FALSE' }] });
    let r;
    const dicho = await conConsola(() => conAxios({ put: async () => { throw new Error('se cayo Google'); } }, async () => { r = await S.reescribirCelda('VENTAS_ACCESORIOS', (f) => f.nombre === 'Cliente de prueba', 'factura_realizada', () => 'TRUE'); }));
    assert.strictEqual(r, false);
    assert.deepStrictEqual(dicho.error, ['[celda] VENTAS_ACCESORIOS factura_realizada se cayo Google']);
    assert.strictEqual(sim.hojas.VENTAS_ACCESORIOS[1][6], 'FALSE', 'la celda quedo como estaba');
  }],
]);
