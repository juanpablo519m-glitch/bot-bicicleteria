'use strict';
// lib/reportes.js, TERCERA PARTE (23/11/2026, tanda Stryker B): lo REDUNDANTE que se sacó del código y la prueba que lo cuida. Antes parsePrecio tenía un
// "si no hay nada, 0" y dos caminos para la coma; activo, ventasDeFilas y el "ya mandé hoy" llevaban un '' de relleno. Nada de eso cambiaba lo que se
// contesta: acá queda escrito QUÉ se contesta, para que si algún día se cambia, falle una prueba. Sin red.
// Correr desde bot-node:  node tests/reportes-stryker-B.test.js
//
// Equivalentes que quedan (medidos el 23/11/2026: 98,7 %, 4 vivos; sin prueba posible; el porqué en tests/reportes-mutantes-1.test.js): 46:20, 56:29 y 80:27 (un renglon de
// relleno en lugar de [] se descarta solo, no tiene fecha ni tipo) y 57:92 (un '' de relleno en la clave de agrupar: los dos lados cambian igual).
const assert = require('assert');
const R = require('../lib/reportes');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };

t('parsePrecio: cada forma de la planilla da su numero (puntos = miles, coma = decimal) y lo que no es un numero da 0', () => {
  const casos = [
    ['$100.000', 100000], ['590000', 590000], ['1.145.000,50', 1145000.5], ['$ 1.145.000,50', 1145000.5],
    ['1.234', 1234], ['12,5', 12.5], [',5', 0.5], ['-1.500', -1500], ['-', 0], ['', 0], ['abc', 0], ['  ', 0], ['.', 0], [',', 0],
    [null, 0], [undefined, 0], [NaN, 0], [0, 0], [15000, 15000], [true, 0], ['3 cuotas', 3],
  ];
  for (const [entrada, esperado] of casos) assert.strictEqual(R.parsePrecio(entrada), esperado, `parsePrecio(${JSON.stringify(entrada)}) = ${R.parsePrecio(entrada)}`);
});

t('activo: solo con REPORTES_ACTIVOS=true (sin la variable, con otra cosa o vacia, no)', () => {
  const guardado = process.env.REPORTES_ACTIVOS;
  try {
    delete process.env.REPORTES_ACTIVOS;
    assert.strictEqual(R.activo(), false);
    for (const [v, esperado] of [['true', true], [' TRUE ', true], ['', false], ['undefined', false], ['null', false], ['false', false], ['1', false]]) {
      process.env.REPORTES_ACTIVOS = v;
      assert.strictEqual(R.activo(), esperado, JSON.stringify(v));
    }
  } finally { if (guardado === undefined) delete process.env.REPORTES_ACTIVOS; else process.env.REPORTES_ACTIVOS = guardado; }
});

t('ventasDeFilas: una fila sin fecha (vacia, null, sin la primera celda) no es de ningun dia y no entra', () => {
  const filas = [['fecha'], [], [null, 'x'], [undefined, 'y'], ['', 'z'], [0, 'w'], ['08-10-2026 10:00:00', 'ana', 'casco', '15000', 'efectivo', 'jp'], null];
  const v = R.ventasDeFilas(filas, '08-10-2026', 'accesorio');
  assert.deepStrictEqual(v, [{ tipo: 'accesorio', fecha: '08-10-2026 10:00:00', nombre: 'ana', descripcion: 'casco', precio: '15000', forma_pago: 'efectivo', operador: 'jp' }]);
  // y con las barras, que es como lo escribia la comparacion vieja
  assert.strictEqual(R.ventasDeFilas([['f'], ['08/10/2026 9:00', 'b']], '08-10-2026', 'bicicleta').length, 1);
});

t('ventasParaPandora: el precio va como NUMERO (la planilla es_AR lo da como texto: "1250,5", "$ 100.000"); lo ilegible o vacio, 0; lo demas queda igual', () => {
  const v = (precio) => ({ tipo: 'accesorio', fecha: '08-10-2026 10:00:00', nombre: 'ana', precio });
  assert.deepStrictEqual(R.ventasParaPandora([v('1250,5'), v('$ 100.000'), v('280000'), v(''), v(undefined), v('abc'), v('1.145.000,50')]).map((x) => x.precio), [1250.5, 100000, 280000, 0, 0, 0, 1145000.5]);
  assert.deepStrictEqual(R.ventasParaPandora([v('15000')]), [{ tipo: 'accesorio', fecha: '08-10-2026 10:00:00', nombre: 'ana', precio: 15000 }]);
  assert.deepStrictEqual(R.ventasParaPandora([]), []);
});

console.log(`\n${ok} tests OK`);
