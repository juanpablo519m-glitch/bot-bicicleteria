'use strict';
// lib/serie-repetida.js, lo que dejaba escapar la mutacion (Stryker, 22/12/2026): que es un apodo, las filas que se nombran en el aviso, el boton que no es de un producto y los botones
// de volver al menu y de crear con serie nueva. Todo inventado.
// Correr desde bot-node:  node tests/correr.js serie-repetida-vivos
const { sim, assert, bici } = require('./ayudas');
const { conApodos, esApodo, porRepetida, cualEs, aCualSumar, mismoProducto } = require('../lib/serie-repetida');

const MENU = { text: '🏠 Menú', callback_data: 'main_menu' };
/** Dos filas de STOCK con la misma serie "B01", con su numero de fila en la planilla (_rowNum). */
const repetidas = (a = {}, b = {}) => conApodos([bici({ numero_serie: 'B01', modelo: 'Mojave', talle: '17', _rowNum: 5, ...a }), bici({ numero_serie: 'B01', modelo: 'Marlin', talle: '19', _rowNum: 12, ...b })]);

sim.correr([
  ['un apodo es la serie, un numeral y cuatro cifras hexadecimales AL FINAL; con algo despues, o con menos, no lo es', () => {
    for (const bueno of ['B01#a3f2', 'B01#0000', 'AB-9#ffff', 'x#09af']) assert.strictEqual(esApodo(bueno), true, bueno);
    for (const malo of ['B01', 'B01#a3f', 'B01#a3fg', 'B01#a3f2-X', 'B01#a3f2 ', '#a3f2 y mas', 'B01#A3F2x']) assert.strictEqual(esApodo(malo), false, malo);
  }],
  ['"B01" y "B01#a3f2" pueden ser el mismo producto; una serie con un numeral y cuatro cifras en el medio no se confunde con un apodo', () => {
    const filas = repetidas();
    assert.strictEqual(mismoProducto(filas, 'B01#a3f2', 'B01'), true);
    assert.strictEqual(mismoProducto(filas, 'b01', 'B01#a3f2'), true);
    assert.strictEqual(mismoProducto(filas, 'AB#1234-C', 'AB-C'), false, 'el numeral del medio es parte de la serie');
    assert.strictEqual(mismoProducto(filas, 'AB#1234-C', 'AB#1234-C'), true);
    assert.strictEqual(mismoProducto(filas, 'B02#a3f2', 'B01'), false);
  }],
  ['el aviso de la serie repetida nombra las filas con "y" antes de la ultima, tenga una o varias cifras', () => {
    assert.match(porRepetida(repetidas()), /\(filas 5 y 12\)/);
    assert.match(porRepetida(repetidas({ _rowNum: 12 }, { _rowNum: 130 })), /\(filas 12 y 130\)/);
    const tres = [...repetidas(), bici({ numero_serie: 'B01', serie_planilla: 'B01', _rowNum: 130 })];
    assert.match(porRepetida(tres), /\(filas 5, 12 y 130\)/);
    assert.match(porRepetida(repetidas({ _rowNum: 1 }, { _rowNum: 2 })), /\(filas 1 y 2\)/);
  }],
  ['un boton que no es de un producto, o con una serie que nadie repite, no pregunta nada', () => {
    const stock = repetidas();
    for (const boton of ['main_menu', 'stock', '', 'prod_', 'prod_B02', 'vender_ZZ9', 'prod_B01\nsobra']) assert.strictEqual(cualEs(boton, stock), null, boton);
    for (const que of ['prod', 'vgrp', 'grp', 'vender', 'vrap', 'foto', 'ficha', 'mt_pick', 'mp_pick', 't2_pick', 'movsum']) assert.ok(cualEs(`${que}_B01`, stock), que);
  }],
  ['dos filas iguales en todo no se distinguen: se dice que no se toco nada y queda solo el boton de volver al menu', () => {
    const iguales = conApodos([bici({ numero_serie: 'B01', _rowNum: 5 }), bici({ numero_serie: 'B01', _rowNum: 12 })]);
    const r = cualEs('vrap_B01', iguales);
    assert.match(r.texto, /^⚠️ No toqué nada: la serie <b>B01<\/b> está repetida en STOCK \(filas 5 y 12\) y no sé cuál es\. Dejá una sola con ese número en la planilla\.$/);
    assert.deepStrictEqual(r.botones, [[MENU]]);
  }],
  ['dos filas distintas ofrecen un boton por producto (el mismo boton) y el de volver al menu', () => {
    const r = cualEs('vrap_B01', repetidas());
    assert.deepStrictEqual(r.botones.map(f => f.map(b => b.callback_data)), [[`vrap_${repetidas()[0].numero_serie}`], [`vrap_${repetidas()[1].numero_serie}`], ['main_menu']]);
    assert.deepStrictEqual(r.botones.at(-1), [MENU]);
  }],
  ['al cargar una entrada con una serie repetida se puede sumar a un producto, crear uno con serie nueva o cancelar; a una bici (unidad unica) no se le suma', () => {
    const filas = repetidas();
    const r = aCualSumar(filas, 3, p => p.modelo === 'Marlin');
    assert.deepStrictEqual(r.botones.map(f => f.map(b => b.callback_data)), [[`movsum_${filas[0].numero_serie}`], ['movnew_auto'], ['main_menu']]);
    assert.match(r.botones[0][0].text, /^🔄 Sumar 3 a /);
    assert.deepStrictEqual(r.botones[1], [{ text: '➕ Crear con serie nueva (auto)', callback_data: 'movnew_auto' }]);
    assert.deepStrictEqual(r.botones[2], [{ text: '❌ Cancelar', callback_data: 'main_menu' }]);
    assert.match(r.texto, /^❓ Hay 2 productos con el número de serie <b>B01<\/b>\. ¿Cuál es\?/);
  }],
]);
