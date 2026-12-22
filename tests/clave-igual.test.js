'use strict';
// lib/clave-igual.js: la clave de /pandora-data y /reportes/vista, comparada en tiempo constante (21/12/2026, la auditoria de lo que se ve desde internet).
// Antes se comparaba con `!==`, que tarda distinto segun cuantas letras coinciden. Sin red. Todo inventado (ninguna clave de verdad).
// Correr desde bot-node:  node tests/correr.js clave-igual
const assert = require('assert');
const crypto = require('crypto');
const { claveIgual } = require('../lib/clave-igual');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };

t('la cabecera "Bearer <clave>" (o la clave pelada) con la clave del servicio entra; cualquier texto sirve, tambien el de varios bytes', () => {
  assert.strictEqual(claveIgual('Bearer clave-de-prueba', 'clave-de-prueba'), true);
  assert.strictEqual(claveIgual('clave-de-prueba', 'clave-de-prueba'), true);
  assert.strictEqual(claveIgual('Bearer con espacios y ñ', 'con espacios y ñ'), true);
});

t('otra clave NO entra: del mismo largo, mas corta, mas larga, con otras mayusculas', () => {
  assert.strictEqual(claveIgual('Bearer clave-de-pruebb', 'clave-de-prueba'), false, 'mismo largo, otro ultimo caracter');
  assert.strictEqual(claveIgual('Bearer clave-de-prueb', 'clave-de-prueba'), false, 'mas corta (timingSafeEqual tira con largos distintos: no tiene que llegar)');
  assert.strictEqual(claveIgual('Bearer clave-de-pruebaa', 'clave-de-prueba'), false, 'mas larga');
  assert.strictEqual(claveIgual('Bearer CLAVE-DE-PRUEBA', 'clave-de-prueba'), false, 'distingue mayusculas');
});

t('el "Bearer " se saca UNA vez y solo del principio', () => {
  assert.strictEqual(claveIgual('Bearer Bearer clave-de-prueba', 'clave-de-prueba'), false, 'dos prefijos: no se sacan los dos');
  assert.strictEqual(claveIgual('Bearer Bearer clave-de-prueba', 'Bearer clave-de-prueba'), true, 'el segundo es parte de la clave');
  assert.strictEqual(claveIgual('x Bearer clave-de-prueba', 'x clave-de-prueba'), false, 'uno en el medio no se saca');
  assert.strictEqual(claveIgual('bearer clave-de-prueba', 'clave-de-prueba'), false);
  assert.strictEqual(claveIgual('Basic  clave-de-prueba', 'clave-de-prueba'), false, 'otro esquema del mismo largo que Bearer');
});

t('sin clave del servicio nunca entra nadie (ni con la cabecera vacia, ni con el texto "undefined" de una variable sin definir)', () => {
  for (const secreto of [undefined, null, '']) {
    assert.strictEqual(claveIgual('Bearer ', secreto), false);
    assert.strictEqual(claveIgual('Bearer undefined', secreto), false);
    assert.strictEqual(claveIgual('', secreto), false);
    assert.strictEqual(claveIgual(undefined, secreto), false);
  }
});

t('sin cabecera, o con una que no es un texto, no entra (y no tira)', () => {
  for (const cabecera of [undefined, null, '', 'Bearer ', 7, {}, ['Bearer clave-de-prueba']]) assert.strictEqual(claveIgual(cabecera, 'clave-de-prueba'), false, String(cabecera));
});

t('compara con crypto.timingSafeEqual (tiempo constante) y solo cuando los largos coinciden', () => {
  const real = crypto.timingSafeEqual, vistos = [];
  crypto.timingSafeEqual = (a, b) => { vistos.push([a.toString(), b.toString()]); return real(a, b); };
  try {
    assert.strictEqual(claveIgual('Bearer clave-de-prueba', 'clave-de-prueba'), true);
    assert.strictEqual(claveIgual('Bearer clave-de-pruebb', 'clave-de-prueba'), false);
    assert.strictEqual(claveIgual('Bearer corta', 'clave-de-prueba'), false);
  } finally { crypto.timingSafeEqual = real; }
  assert.deepStrictEqual(vistos, [['clave-de-prueba', 'clave-de-prueba'], ['clave-de-pruebb', 'clave-de-prueba']], 'los dos del mismo largo, uno por uno; el de otro largo ni se compara');
});

console.log(`\n${ok} tests OK`);
