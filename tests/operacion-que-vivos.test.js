'use strict';
// Que es cada operacion (lib/operacion-que.js): el "Sumar" de un producto existente se reconoce SOLO por un boton que EMPIEZA con movsum_. Puro; datos de mentira.
// Correr desde bot-node:  node tests/correr.js operacion-que-vivos
const assert = require('assert');
const { queEs } = require('../lib/operacion-que');

let ok = 0;
const t = (nombre, fn) => { fn(); ok++; console.log('  ok  ' + nombre); };
const nuevo = { cantidad: 3, referencia: 'F-1', marca: 'Kenda', modelo: 'Camara' };

t('un boton movsum_<serie> es la entrada de esa serie; uno que lo trae en el medio no lo es y queda el producto nuevo', () => {
  assert.strictEqual(queEs('MOV_NUEVO_CONF', nuevo, 'movsum_B01').que, 'la entrada de 3 de B01');
  assert.strictEqual(queEs('MOV_NUEVO_CONF', nuevo, 'movsum_B01~abc123').que, 'la entrada de 3 de B01');
  assert.strictEqual(queEs('MOV_NUEVO_CONF', nuevo, 'otro_movsum_B01').que, 'el producto nuevo Kenda Camara con su entrada de 3');
  assert.strictEqual(queEs('MOV_NUEVO_CONF', nuevo, '').que, 'el producto nuevo Kenda Camara con su entrada de 3');
});

console.log(`\n${ok} tests OK`);
