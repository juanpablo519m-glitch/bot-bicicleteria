'use strict';
// lib/compras.js, LA FÁBRICA DE STRYKER (07/12/2026, revisión del grupo bot-node): la marca de `let yaEstan = []` decía que un texto de relleno nunca
// coincide con una fila nueva ("su cantidad queda vacía contra la '1'"), pero con la cantidad en espacios sí coincide y la fila no se escribía.
// Primera carga (no es reintento): el producto se escribe. Correr: cd bot-node && node tests/correr.js sf-botnode-compras-espacios
const { sim, assert } = require('./ayudas');
const { guardarCompras } = require('../lib/compras');
const TS = '20-11-2026 10:00:00';
const operacion = (extra = {}) => ({ idOp: 'OP-PRUEBA', reintento: false, id: (k) => ({ ts: TS })[k], info: () => ({}), ...extra });
sim.correr([
  ['un producto con todo vacio y cantidad de espacios SE ESCRIBE (primera carga, no reintento)', async () => {
    await sim.planilla({ USUARIOS: [], STOCK: [], COMPRAS: [] });
    const r = await guardarCompras(operacion(), { productos: [{ tipo: '', marca: '', modelo: '', cantidad: ' ', rodado: '' }], ubicacion: '', driveUrl: '' });
    assert.deepStrictEqual([r, sim.filas('COMPRAS').length], ['ok', 1]);
  }],
]);
