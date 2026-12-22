'use strict';
// lib/stock-movimientos.js: lo que dejaba escapar la mutacion (Stryker, 07/12/2026). leerProducto pone en el cache lo que dice la planilla SOBRE EL MISMO objeto del
// producto: los campos que la planilla ya no tiene se sacan, y los que tiene se actualizan sin cambiarles el lugar (el objeto que otro ya tenia en la mano sigue siendo
// el mismo, con sus campos en el mismo orden).
// Planilla de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js sf-botnode-stock-movimientos
const { sim, assert, cache, acc, persona } = require('./ayudas');
const { leerProducto, enFila } = require('../lib/stock-movimientos');

sim.correr([
  ['leerProducto: el producto del cache se actualiza en su lugar (mismo objeto, mismo orden de campos), con lo de la planilla, y sin los campos que la planilla ya no tiene', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
    const viejo = Object.fromEntries(Object.entries(cache.stock[0]).reverse());   // (los mismos campos, en otro orden)
    viejo.stock_actual = '99';
    viejo.id_operacion = 'OP-vieja';   // (una columna que la planilla ya no tiene)
    cache.stock[0] = viejo;
    const ordenViejo = Object.keys(viejo).filter(k => k !== 'id_operacion');
    const { p } = await leerProducto('A01');
    assert.strictEqual(p, viejo, 'es el MISMO objeto del cache');
    assert.strictEqual(p.stock_actual, '5', 'con lo que dice la planilla');
    assert.ok(!('id_operacion' in p), 'sin el campo que la planilla ya no tiene');
    assert.deepStrictEqual(Object.keys(p), ordenViejo, 'los campos siguen en su lugar');
  }],

  ['enFila: la fila de un producto se identifica por su serie en MINUSCULAS ("A01 " y "a01" son la misma; dos series que solo coinciden en MAYUSCULAS -sigma final y sigma- son productos distintos y no se esperan)', async () => {
    const orden = [];
    const lento = enFila('xς', async () => { await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); orden.push('lento'); });
    const rapido = enFila('xσ', async () => { orden.push('rapido'); });
    await Promise.all([lento, rapido]);
    assert.deepStrictEqual(orden, ['rapido', 'lento'], 'otro producto: no espera');
    const mismo = [];
    const a = enFila(' Y01 ', async () => { await new Promise(r => setImmediate(r)); mismo.push('a'); });
    const b = enFila('y01', async () => { mismo.push('b'); });
    await Promise.all([a, b]);
    assert.deepStrictEqual(mismo, ['a', 'b'], 'el mismo producto: espera');
  }],

  ['enFila libera la clave del producto cuando termina su ultima operacion (no queda una promesa vieja por cada serie que paso), pero NO la de una que sigue pendiente', async () => {
    const borradas = [], borrar = Map.prototype.delete;
    Map.prototype.delete = function (k) { borradas.push(k); return borrar.call(this, k); };
    try {
      await enFila('Z01', async () => 1);
      await new Promise(r => setImmediate(r));
      assert.deepStrictEqual(borradas, ['z01'], 'una sola operacion: se libera');
      borradas.length = 0;
      let suelta;
      const primera = enFila('Z02', () => new Promise(r => { suelta = r; }));
      const segunda = enFila('Z02', async () => 2);
      await new Promise(r => setImmediate(r));
      suelta();
      await Promise.all([primera, segunda]);
      await new Promise(r => setImmediate(r));
      assert.deepStrictEqual(borradas, ['z02'], 'dos encadenadas: se libera UNA vez, al terminar la ultima');
    } finally { Map.prototype.delete = borrar; }
  }],
]);
