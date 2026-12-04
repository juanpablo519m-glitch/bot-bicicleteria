'use strict';
// lib/marca.js, TURBO 2 (04/12/2026): ¿esta en esa fila la marca de la operacion? Stryker lo medio en 93,6 % (3 vivos); estas pruebas atrapan los tres:
//  - una celda id_operacion con SOLO espacios es un id vacio (la fila es de antes de la columna: se reconoce por la hora, no por un id que no tiene);
//  - el id de la fila se compara sin los espacios de las puntas (una celda con espacios de sobra sigue siendo SU marca);
//  - sin id en la fila, una hora igual NO prueba nada si la marca de la operacion quedo "pisada" (otra operacion leyo esa fila sin su marca: la hora puede ser de la otra).
// Todo inventado. Correr desde bot-node:  node tests/correr.js turbo2-marca
const { sim, assert } = require('./ayudas');
const { conId, tieneSuMarca } = require('../lib/marca');

const HORA = '20-11-2026 10:00:00';
const OP = (extra = {}) => ({ id: 'OP-PRUEBA', ts: HORA, ...extra });

sim.correr([
  ['una celda id_operacion con solo espacios no es un id: la fila se reconoce por la hora (la de la marca de la operacion)', () => {
    const fila = { id_operacion: '   ', ultima_actualizacion: HORA };
    assert.strictEqual(conId(fila), false);
    assert.strictEqual(tieneSuMarca(fila, OP()), true, 'sin id, la hora de su marca la reconoce');
    assert.strictEqual(tieneSuMarca({ ...fila, ultima_actualizacion: '20-11-2026 10:00:01' }, OP()), false, 'y otra hora no');
  }],

  ['el id de la fila se compara sin los espacios de las puntas: una celda con espacios de sobra sigue siendo SU marca (y la de otra operacion no)', () => {
    assert.strictEqual(tieneSuMarca({ id_operacion: ' OP-PRUEBA ', ultima_actualizacion: '' }, OP()), true);
    assert.strictEqual(tieneSuMarca({ id_operacion: ' OP-OTRA ', ultima_actualizacion: HORA }, OP()), false, 'con id, la hora no cuenta');
  }],

  ['sin id en la fila, la hora igual NO prueba nada si la marca quedo pisada; si no esta pisada, si', () => {
    const fila = { ultima_actualizacion: HORA };
    assert.strictEqual(tieneSuMarca(fila, OP({ stock: { marca: HORA, pisada: true } })), false);
    assert.strictEqual(tieneSuMarca(fila, OP({ stock: { marca: HORA, pisada: false } })), true);
    assert.strictEqual(tieneSuMarca(fila, OP()), true, 'sin stock anotado, la hora de la operacion');
  }],
]);
