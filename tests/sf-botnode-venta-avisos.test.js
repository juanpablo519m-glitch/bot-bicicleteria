'use strict';
// lib/venta-avisos.js: lo que dejaba escapar la mutacion (Stryker, 07/12/2026). Cuando "Revisar venta" resolvio pero no encontro su renglon ni su operacion, el aviso empieza con
// "✅ Anotado:" cambiado a "✅ <Mayuscula>" SOLO si el texto EMPIEZA con eso: un "✅ Anotado: " que aparezca mas adelante (en el nombre de la serie, que se escribe a mano) no se toca.
// Puro: sin planilla ni Telegram. Correr desde bot-node:  node tests/correr.js sf-botnode-venta-avisos
const assert = require('assert');
const V = require('../lib/venta-avisos');

const v = { ts: 'x', cantidad: 1, antes: 5, queda: 4 };
const pruebas = [
  ['sin renglon ni operacion: lo que empieza con "✅ Anotado:" pasa a "✅ Ya..." y se aclara que no quedo escrito', () => {
    const r = V.ventaResuelta({ r: 'ya-bajo', v, actual: 4, anotada: null }, 'A01');
    assert.ok(r.texto.startsWith('✅ Ya estaba bajado; no toqué <b>A01</b> (sigue en 4).\n(No encontré su renglón en VENTAS ni su operación: no quedó escrito en ningún lado.)\n'), r.texto);
  }],

  ['un "✅ Anotado: " que NO esta al principio (viene en el nombre de la serie) no se toca', () => {
    const r = V.ventaResuelta({ r: 'ya-bajo', v, actual: 4, anotada: null, auto: 'id' }, 'ZZ ✅ Anotado: q');
    assert.ok(r.texto.startsWith('✅ Verificado por su id: la fila de <b>ZZ ✅ Anotado: q</b> tiene la marca de esa venta'), r.texto);
    assert.ok(!r.texto.includes('✅ Q'), r.texto);
  }],
];
let fallas = 0;
for (const [nombre, fn] of pruebas) { try { fn(); } catch (e) { fallas++; console.error('  FALLO ', nombre, '\n   ', e.message); } }
if (fallas) { console.error(`${fallas} FALLARON`); process.exit(1); }
console.log(`${pruebas.length} tests OK`);
