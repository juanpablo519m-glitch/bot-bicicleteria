'use strict';
// lib/sheets.js, CIMA DE STRYKER (01/12/2026): la columna id_operacion que el bot escribe SOLO si la pestana la tiene (su titulo justo despues de los de HEADERS) se escribe en CADA una de
// las cuatro hojas que la admiten: las dos de ventas, STOCK y COMPRAS. Las pruebas de la operacion anotada la miraban en VENTAS_ACCESORIOS, STOCK y COMPRAS; la de VENTAS_BICICLETAS
// (la venta de una bici) quedaba sin nadie que se diera cuenta si la lista se le vaciaba. Planilla y Telegram de mentira (tests/simulador.js); todo inventado.
// Correr desde bot-node:  node tests/correr.js cima-bici-sheets
const { sim, assert } = require('./ayudas');
const S = require('../lib/sheets');

const base = () => sim.planilla({ USUARIOS: [], STOCK: [], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [] });
/** Pone el titulo id_operacion justo despues de los de HEADERS de esa hoja y relee (asi el bot se entera de que la pestana la tiene). */
const conColumnaId = async (hoja) => { sim.hojas[hoja][0][S.HEADERS[hoja].length] = 'id_operacion'; await S.refreshCache(); };

sim.correr([
  ['VENTAS_BICICLETAS con la columna id_operacion en H: el alta de una venta de bici la escribe (y A..G como siempre)', async () => {
    await base();
    await conColumnaId('VENTAS_BICICLETAS');
    const ok = await S.appendRow('VENTAS_BICICLETAS', { fecha: '20-11-2026 10:00:00', nombre: 'Ana', descripcion: 'Bici de prueba', precio: '500000', forma_pago: 'Efectivo', operador: 'Pablo', factura_realizada: 'FALSE', id_operacion: 'OP-BICI-1' }, { esperar: true });
    assert.strictEqual(ok, true);
    assert.deepStrictEqual(sim.hojas.VENTAS_BICICLETAS[1].slice(0, 8), ['20-11-2026 10:00:00', 'Ana', 'Bici de prueba', '500000', 'Efectivo', 'Pablo', 'FALSE', 'OP-BICI-1']);
  }],

  ['VENTAS_BICICLETAS SIN la columna: la venta se escribe A..G y el id no se escribe en ningun lado', async () => {
    await base();
    await S.refreshCache();
    await S.appendRow('VENTAS_BICICLETAS', { fecha: '20-11-2026 10:00:00', nombre: 'Ana', descripcion: 'Bici de prueba', precio: '500000', forma_pago: 'Efectivo', operador: 'Pablo', factura_realizada: 'FALSE', id_operacion: 'OP-BICI-2' }, { esperar: true });
    assert.deepStrictEqual(sim.hojas.VENTAS_BICICLETAS[1].filter((c) => c !== ''), ['20-11-2026 10:00:00', 'Ana', 'Bici de prueba', '500000', 'Efectivo', 'Pablo', 'FALSE']);
    assert.ok(!sim.hojas.VENTAS_BICICLETAS[1].includes('OP-BICI-2'), 'el id no se escribe en ninguna columna');
  }],

  ['las cuatro hojas que admiten id_operacion lo escriben (ventas de bicis y de accesorios, STOCK y COMPRAS)', async () => {
    assert.deepStrictEqual(Object.keys(S.OPCIONALES).sort(), ['COMPRAS', 'STOCK', 'VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS']);
    for (const hoja of Object.keys(S.OPCIONALES)) assert.deepStrictEqual(S.OPCIONALES[hoja], ['id_operacion'], hoja);
  }],
]);
