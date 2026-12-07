'use strict';
// lib/venta-retenidas.js: lo que dejaba escapar la mutacion (Stryker, 07/12/2026).
//  - la serie de un producto se compara en MINUSCULAS ("A01 " y "a01" son el mismo; dos series que solo coinciden en MAYUSCULAS -sigma final y sigma- son productos distintos);
//  - cuando se resuelve la ULTIMA venta retenida de un producto, su clave se libera (el producto queda libre y no queda una lista vacia por cada serie que paso).
// Puro: sin planilla ni Telegram. Correr desde bot-node:  node tests/correr.js sf-botnode-venta-retenidas
const assert = require('assert');
const R = require('../lib/venta-retenidas');

const venta = (o = {}) => ({ ts: 'x', cantidad: 1, antes: 5, queda: 4, ...o });
const pruebas = [
  ['la serie se compara sin mayusculas ni espacios de las puntas, y dos series distintas (sigma final y sigma) no se mezclan', () => {
    R.olvidarRetenidas();
    R.retenerVenta('xς', venta({ op: 'OP-1' }));
    R.retenerVenta('xσ', venta({ op: 'OP-2' }));
    assert.deepStrictEqual(R.ventasRetenidas('xς').map(v => v.op), ['OP-1']);
    assert.deepStrictEqual(R.ventasRetenidas('xσ').map(v => v.op), ['OP-2']);
    R.retenerVenta(' AB1 ', venta({ op: 'OP-3' }));
    assert.deepStrictEqual(R.ventasRetenidas('ab1').map(v => v.op), ['OP-3']);
    R.olvidarRetenidas();
  }],

  ['soltar la ultima venta de un producto libera su clave; si quedan otras, la lista sigue con ellas', () => {
    R.olvidarRetenidas();
    const a = venta({ op: 'OP-1' }), b = venta({ op: 'OP-2' });
    R.retenerVenta('Q01', a);
    R.retenerVenta('Q01', b);
    const borradas = [], borrar = Map.prototype.delete;
    Map.prototype.delete = function (k) { borradas.push(k); return borrar.call(this, k); };
    try {
      R.soltarVenta('Q01', R.ventasRetenidas('Q01')[0]);
      assert.deepStrictEqual(borradas, [], 'queda otra: la clave sigue');
      assert.strictEqual(R.ventasRetenidas('Q01').length, 1);
      R.soltarVenta('Q01', R.ventasRetenidas('Q01')[0]);
      assert.deepStrictEqual(borradas, ['q01'], 'no queda ninguna: la clave se libera');
    } finally { Map.prototype.delete = borrar; }
    assert.deepStrictEqual(R.ventasRetenidas('Q01'), []);
  }],
];

let ok = 0;
for (const [nombre, fn] of pruebas) {
  try { fn(); ok++; console.log('  ok  ' + nombre); } catch (e) { console.error(`  FALLO  ${nombre}\n    ${e.message}`); }
}
console.log(`\n${ok} tests OK${ok < pruebas.length ? `, ${pruebas.length - ok} FALLARON` : ''}`);
process.exit(ok === pruebas.length ? 0 : 1);
