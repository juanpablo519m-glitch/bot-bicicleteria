'use strict';
// lib/usuario-alta.js, lo que dejaba escapar la mutacion (Stryker, 22/12/2026): lo que sobra se lista separado por comas, el ID es solo cifras de punta a punta y el nombre lleva
// al menos una letra y ninguna cifra. Todo inventado.
// Correr desde bot-node:  node tests/correr.js usuario-alta-vivos
const { sim, assert } = require('./ayudas');
const { leerAlta } = require('../lib/usuario-alta');

const alta = t => leerAlta(t, id => id === '7');

sim.correr([
  ['lo que sobra se nombra entero, separado por comas; lo que falta se dice aparte', () => {
    assert.match(alta('123,Ana,operador,no,mas').texto, /^❌ Sobra «no, mas»\. Formato:/);
    assert.match(alta('123,Ana,operador,no').texto, /^❌ Sobra «no»\./);
    assert.match(alta('123,Ana').texto, /^❌ Faltan datos\./);
    assert.match(alta('').texto, /^❌ Faltan datos\./);
    assert.deepStrictEqual(alta('123,Ana,operador'), { alta: { id: '123', nombre: 'Ana', rol: 'operador' } });
  }],
  ['el ID va solo en cifras, de punta a punta: con letras antes, en el medio o despues, no es un ID', () => {
    for (const id of ['x123', '12x3', '123x', '1 2', '-5', '', '12.5']) assert.match(alta(`${id},Ana,operador`).texto, /^❌ El ID va en números y sin nada más: /, id);
    assert.strictEqual(alta('0123,Ana,operador').alta?.id, '0123');
  }],
  ['el nombre lleva al menos una letra y ninguna cifra, de punta a punta; una sola letra o con espacios y guiones, esta bien', () => {
    for (const nombre of ['Ana1', '1Ana', 'An1a', 'Ana 2', '12', '--', '.', '3 Ana 4']) assert.match(alta(`123,${nombre},operador`).texto, /^❌ No entiendo el nombre /, nombre);
    for (const nombre of ['A', 'Ana', 'Ana María', 'Ana-Luz', 'Ñandú', 'Ana M.']) assert.strictEqual(alta(`123,${nombre},operador`).alta?.nombre, nombre, nombre);
  }],
]);
