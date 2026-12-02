'use strict';
// Pruebas de lib/utils.js que atrapan los mutantes que se escapaban de Stryker (ola 5, 21/11/2026): los bordes de fuzzy, las expresiones
// regulares de normalizarCampos, el recorte del modelo y la zona horaria de now(). Puras, sin red. Correr desde bot-node:  node tests/utils-mutantes-1.test.js
//
// Equivalentes (no se pueden atrapar, y por qué):
//  - utils.js:18 `?? ''` de estaActivo: con un usuario sin "activo", '' y cualquier otro texto que no sea un "no" dan lo mismo (activo).
//  - utils.js:35 `/\s+/` -> `/\s/` en fuzzy: la unica diferencia es una palabra vacia entre dos espacios, y levenshtein(q, '') = q.length, que
//    nunca es <= max(1, q.length/3) para q de 3 letras o mas (las de menos ya salieron antes).
const assert = require('assert');
const { now, fuzzy, normalizarCampos } = require('../lib/utils');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };

t('now() es la hora de Argentina (UTC-3) con dia-mes-anio y hora de 24: no la de la PC', () => {
  const RealDate = Date;
  const fijo = (iso) => { global.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [iso])); } }; };
  try {
    fijo('2026-01-01T02:30:05Z');           // en Buenos Aires todavia es 31/12 a la noche
    assert.strictEqual(now(), '31-12-2025 23:30:05');
    fijo('2026-07-04T15:07:09Z');
    assert.strictEqual(now(), '04-07-2026 12:07:09');
  } finally { global.Date = RealDate; }
});

t('fuzzy: una busqueda de exactamente 3 letras ya tolera un error de tipeo; una de 2, no', () => {
  assert.strictEqual(fuzzy('abc', 'abd'), true);    // 3 letras, 1 de distancia
  assert.strictEqual(fuzzy('ab', 'xb'), false);     // 2 letras: solo vale si esta contenido
});

t('fuzzy: la distancia permitida es un tercio de la busqueda (al menos 1) y se acepta justo en el limite', () => {
  assert.strictEqual(fuzzy('casco', 'cazco'), true);       // 5 letras -> 1 error, justo
  assert.strictEqual(fuzzy('casco', 'cazzo'), false);      // 2 errores: ya no
  assert.strictEqual(fuzzy('mojave', 'mojxxe'), true);     // 6 letras -> 2 errores, justo
  assert.strictEqual(fuzzy('mojave', 'mojxxx'), false);    // 3 errores: ya no
});

t('normalizarCampos recorta el modelo', () => {
  assert.deepStrictEqual(normalizarCampos({ modelo: '  Mojave  ' }), { modelo: 'Mojave', rodado: '', talle: '' });
  assert.deepStrictEqual(normalizarCampos({ modelo: '  Mojave R29  ' }), { modelo: 'Mojave', rodado: '29', talle: '' });
});

t('normalizarCampos: el rodado decimal se lee entero ("R27.50"), no se corta en el primer decimal', () => {
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Loki R27.50' }), { modelo: 'Loki', rodado: '27.50', talle: '' });
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Loki R27.5' }), { modelo: 'Loki', rodado: '27.5', talle: '' });
});

t('normalizarCampos: el talle en pulgadas solo cuenta al FINAL del modelo y se lee entero, con sus decimales', () => {
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Mojave 17" Pro' }), { modelo: 'Mojave 17" Pro', rodado: '', talle: '' });   // en el medio no
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Mojave 17"x' }), { modelo: 'Mojave 17"x', rodado: '', talle: '' });         // pegado a otra cosa, tampoco
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Mojave 17.5"' }), { modelo: 'Mojave', rodado: '', talle: '17.5' });
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Mojave 17.55"' }), { modelo: 'Mojave', rodado: '', talle: '17.55' });
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Mojave 19"' }), { modelo: 'Mojave', rodado: '', talle: '19' });
});

console.log(`\n${ok} tests OK`);
