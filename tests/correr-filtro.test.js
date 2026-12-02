'use strict';
// El filtro de tests/correr.js (`node tests/correr.js sheets` corre solo las suites con eso en el nombre). Hasta el 23/11/2026 se ignoraba
// cuando no venia --detalle (el renglon descartaba el primer argumento) y corria TODAS. Pura: no lanza ninguna suite. Correr desde bot-node:
//   node tests/correr.js correr-filtro
const assert = require('assert');
const { filtroDe, listarSuites } = require('./correr');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };

t('un filtro solo, sin --detalle, se respeta (antes se perdia)', () => {
  assert.strictEqual(filtroDe(['sheets-stryker-A']), 'sheets-stryker-A');
  assert.deepStrictEqual(listarSuites(filtroDe(['sheets-stryker-A'])), ['sheets-stryker-A.test.js']);
});

t('sin argumentos no hay filtro: corren todas', () => {
  assert.strictEqual(filtroDe([]), undefined);
  assert.ok(listarSuites(filtroDe([])).length > 1);
});

t('el filtro se ve junto a --cobertura, antes o despues de --detalle, y el archivo del detalle NO es el filtro', () => {
  assert.strictEqual(filtroDe(['--cobertura', 'handlers']), 'handlers');
  assert.strictEqual(filtroDe(['handlers', '--detalle', 'lib/handlers.js']), 'handlers');
  assert.strictEqual(filtroDe(['--detalle', 'lib/handlers.js', 'handlers']), 'handlers');
  assert.strictEqual(filtroDe(['--cobertura', '--detalle', 'lib/handlers.js']), undefined);
});

console.log(`\n${ok} tests OK`);
