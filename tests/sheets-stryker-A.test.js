'use strict';
// lib/sheets.js, QUINTA PARTE (23/11/2026, ola 7 "Stryker A" de bot-node): lo ultimo que se escapaba de Stryker en calcularPrecios, la busqueda del
// codigo EXACTO del catalogo. Si el codigo exacto "parece especial" (su ultimo tramo empieza con h: "ABC-H1") y hay otro MAS LARGO que no lo parece
// ("ABC-H1-29"), el exacto tiene que ganar igual: el atajo del exacto vale aunque despues, en los parecidos, perdiera. Sin el atajo (o con el atajo
// roto) los parecidos lo ordenan al reves y el bot cotizaria con el costo de OTRO producto. Planilla de mentira (tests/simulador.js); todo inventado.
// Correr desde bot-node:  node tests/correr.js sheets-stryker-A
const assert = require('assert');
const sim = require('./simulador');
const S = require('../lib/sheets');

sim.correr([
  ['el codigo exacto gana aunque parezca especial (ABC-H1) y haya otro mas largo que no (ABC-H1-29), esté donde esté en la lista', async () => {
    await sim.planilla({});
    const exacto = { codigo_proveedor: 'ABC-H1', costo: '1000', proveedor: 'Nadie', detalle_original: 'el exacto' };
    const largo = { codigo_proveedor: 'ABC-H1-29', costo: '2000', proveedor: 'Nadie', detalle_original: 'el largo' };
    for (const orden of [[exacto, largo], [largo, exacto]]) {
      S.cache._catalogo = orden;
      const r = S.calcularPrecios('abc-h1');            // (minusculas: el codigo se compara sin importar mayusculas)
      assert.strictEqual(r.codigo_usado, 'ABC-H1');
      assert.strictEqual(r.costo, 1000);
      assert.strictEqual(r.detalle, 'el exacto');
    }
  }],

  ['sin el exacto, entre los parecidos sigue ganando el no especial (el atajo no cambia esa regla)', async () => {
    await sim.planilla({});
    const especial = { codigo_proveedor: 'ABC-H1', costo: '1000', proveedor: 'Nadie', detalle_original: 'especial' };
    const normal = { codigo_proveedor: 'ABC-29', costo: '2000', proveedor: 'Nadie', detalle_original: 'normal' };
    S.cache._catalogo = [especial, normal];
    assert.strictEqual(S.calcularPrecios('abc').codigo_usado, 'ABC-29');
  }],
]);
