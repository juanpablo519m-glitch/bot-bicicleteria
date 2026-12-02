'use strict';
// lib/reportes.js, SEGUNDA PARTE (ola 5, 21/11/2026): lo unico que se escapaba de Stryker y tiene prueba -- agrupar variantes y contar modelos mirando la
// MINUSCULA, no la mayuscula (la "ß" y la "ss" son dos marcas distintas, pero en mayusculas se escriben igual). Puras, sin red.
// Correr desde bot-node:  node tests/reportes-mutantes-2.test.js
//
// Equivalentes que quedan (sin prueba posible; ya estan explicados en tests/reportes-mutantes-1.test.js): 19:61, 27:18, 27:30, 28:7, 29:7, 29:18, 47:20,
// 48:57, 57:29, 58:92, 81:27, 132:19, 132:30, 132:42 (todos son "relleno en lugar de ''", o un valor de arranque que nunca es el dia de hoy).
const assert = require('assert');
const R = require('../lib/reportes');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };
const item = (o) => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', rodado: '', talle: '', color: '', stock_actual: '0', stock_minimo: '2', ...o });

t('el stock bajo no junta dos marcas que solo se parecen en mayusculas ("ß" y "ss"): son dos variantes', () => {
  const bajos = R.stockBajo([item({ marca: 'ß' }), item({ marca: 'ss' })]);
  assert.deepStrictEqual(bajos.map((g) => g.marca).sort(), ['ss', 'ß']);   // (el orden entre las dos depende del idioma del sistema: no se mira)
});

t('el reporte cuenta como modelos distintos "ß" y "ss" (y como uno solo a los que solo cambian en mayusculas)', () => {
  const stock = ['ß', 'ss', 'SS'].map((marca) => item({ tipo: 'bicicleta', marca, modelo: 'Uno', stock_actual: '1', stock_minimo: '0' }));
  assert.ok(R.armarReporte(stock, [], 'd').includes('• Bicicletas: 3 uds (2 modelos)'));
});

console.log(`\n${ok} tests OK`);
