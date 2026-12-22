'use strict';
// lib/cantidades.js, lo que dejaba escapar la mutacion (Stryker, 22/12/2026): la cantidad que se pide de nuevo cuando no hay nada, y la cantidad con coma partida por el separador
// del renglon ("2,5" que quedo "2" y "5"). Todo inventado.
// Correr desde bot-node:  node tests/correr.js cantidades-vivos
const { sim, assert } = require('./ayudas');
const { leerCantidad, cantidadPartida } = require('../lib/cantidades');

sim.correr([
  ['sin nada escrito, o con algo que no es un numero, no hay cantidad', () => {
    for (const v of [undefined, null, '', '   ', 'undefined', 'null', 'tres', 'Stryker was here!']) assert.strictEqual(leerCantidad(v), null, String(v));
    assert.strictEqual(leerCantidad(' 3 u. '), 3);
  }],
  ['una cantidad con coma que el renglon partio ("2,5" en ", 2,5,") se nota por el espacio de adelante, con cualquier cantidad de cifras o de espacios', () => {
    assert.strictEqual(cantidadPartida([' 2', '5'], 0), true);
    assert.strictEqual(cantidadPartida(['  2', '5'], 0), true, 'dos espacios');
    assert.strictEqual(cantidadPartida([' 12', '5'], 0), true, 'dos cifras');
    assert.strictEqual(cantidadPartida([' 12', '50 '], 0), true, 'los centavos con un espacio atras');
    assert.strictEqual(cantidadPartida(['x', ' 2', '5'], 1), true, 'en otro lugar del renglon');
  }],
  ['lo que no tiene el espacio adelante, o no es solo un numero, no es una cantidad partida', () => {
    assert.strictEqual(cantidadPartida(['2', '5'], 0), false, 'sin espacio adelante: es el 2 y el 5 de dos campos');
    assert.strictEqual(cantidadPartida(['dos 2', '5'], 0), false, 'un numero al final de una palabra');
    assert.strictEqual(cantidadPartida(['a 2', '5'], 0), false);
    assert.strictEqual(cantidadPartida([' 2 x', '5'], 0), false);
    assert.strictEqual(cantidadPartida([' 2', '123'], 0), false, 'mas de dos cifras detras no son centavos');
    assert.strictEqual(cantidadPartida([' 2', '5 x'], 0), false);
    assert.strictEqual(cantidadPartida([' 2'], 0), false, 'sin campo que siga');
  }],
]);
