'use strict';
// lib/stock-movimientos.js, lo que dejaba escapar la mutacion (Stryker, 22/12/2026): la serie con espacios de los dos lados y el producto sin serie (no se lee la planilla ni se la nombra).
// Planilla de mentira; todo inventado.
// Correr desde bot-node:  node tests/correr.js stock-movimientos-vivos
const { sim, assert, cache, bici, persona, conConsola } = require('./ayudas');
const M = require('../lib/stock-movimientos');

sim.correr([
  ['dos series son la misma aunque tengan espacios o mayusculas de cualquier lado', () => {
    assert.strictEqual(M.mismaSerie('B01', ' b01 '), true);
    assert.strictEqual(M.mismaSerie(' B01', 'b01 '), true);
    assert.strictEqual(M.mismaSerie('B01', ' B02 '), false);
  }],
  ['leerProducto con una serie escrita con espacios encuentra el producto que ya estaba en el cache y lo deja en su lugar', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [bici({ numero_serie: 'B01', stock_actual: '3' })] });
    const delCache = cache.stock.find(s => s.numero_serie === 'B01');
    const cuantos = cache.stock.length;
    const { p } = await M.leerProducto(' B01 ');
    assert.strictEqual(p, delCache, 'el mismo objeto del cache, no uno nuevo');
    assert.strictEqual(cache.stock.length, cuantos);
  }],
  ['leerProducto de un producto sin serie (vacia, solo espacios o ni escrita) no lee la planilla: no hay producto, aunque Google este caido', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [bici({ numero_serie: 'B01' })] });
    sim.fallarLectura.add('STOCK');
    try {
      await conConsola(async () => {
        for (const serie of ['', '   ', undefined, null, 0, false]) assert.deepStrictEqual(await M.leerProducto(serie), { p: null }, String(serie));
        assert.deepStrictEqual(await M.leerProducto('B01'), { falla: 'sin-leer' }, 'con una serie de verdad si se lee, y Google esta caido');
      });
    } finally { sim.fallarLectura.delete('STOCK'); }
  }],
]);
