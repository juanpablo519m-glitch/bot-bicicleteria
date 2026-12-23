'use strict';
// UNA UNIDAD PUESTA EN 0 A MANO EN LA PLANILLA MIENTRAS SE ESCRIBE LA VENTA (23/12/2026, o488). La planilla no guarda la hora de lo que se cambia a mano, asi que no se sabia que
// era reciente: "mojave 2.0 roja", "nueva" o "talle 19" llegaban a Confirmar "sin bajar el stock" (la misma bici, vendida dos veces). Ahora la charla se acuerda de las unidades
// parecidas que habia cuando escribio (datos.vistas) y, si alguna ya no esta a la venta, pregunta. Todo inventado.
const { sim, assert, persona, bici, acc, como, sesionDe, datosDe, cache, elDe } = require('./ayudas');
const { nuevasVistas } = require('../lib/venta-descripcion');

const VIEJA = { ultima_actualizacion: '01-10-2026 10:00:00' };
/** Alguien con "Registrar venta" abierta y ese stock (cargado hace tiempo). */
async function abre(STOCK, tipo = 'vr_bici') {
  const u = persona('operador');
  await sim.planilla({ STOCK, USUARIOS: [u, persona('administrador')], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [] });
  const q = como(u);
  await q.toca('venta_rapida', tipo);
  return { q, u };
}
/** La ponen en 0 a mano: la hora de la fila queda la de antes. */
const enCero = (i = 0) => Object.assign(cache.stock[i], { stock_actual: 0, estado_unidad: 'vendido' });
const pregunta = (q, u, que) => {
  assert.strictEqual(sesionDe(u).estado, 'VR_DATA', `${que}: ${q.texto()}`);
  assert.match(q.texto(), /¿Cuál se lleva\?/, que);
  assert.match(q.texto(), /Se parece a lo que ya figura vendido o sin unidades:\n• Raleigh Mojave 2\.0 · .*B01/, que);
};
const FRASES = ['Raleigh Mojave 2.0 nueva', 'Raleigh Mojave 2.0 roja', 'Raleigh Mojave 2.0 talle 19'];

sim.correr([
  ['lo que se acuerda: las parecidas a lo que dice la descripcion, una vez cada una, y nada si no hay ninguna nueva', async () => {
    await abre([bici(VIEJA), bici({ marca: 'Trek', modelo: 'Marlin 5', numero_serie: 'B02' })]);
    assert.deepStrictEqual(nuevasVistas({ tipo: 'bicicleta' }, 'Ana, mojave'), ['B01']);
    assert.deepStrictEqual(nuevasVistas({ tipo: 'bicicleta' }, 'Ana,, mojave'), ['B01'], 'una coma de mas');
    assert.deepStrictEqual(nuevasVistas({ tipo: 'bicicleta' }, 'Ana,  , mojave'), ['B01'], 'un campo con espacios');
    assert.deepStrictEqual(nuevasVistas({ tipo: 'bicicleta', vistas: ['B01'] }, 'Ana, marlin'), ['B01', 'B02']);
    assert.strictEqual(nuevasVistas({ tipo: 'bicicleta', vistas: ['B01'] }, 'Ana, mojave'), null, 'ya la tenia');
    assert.strictEqual(nuevasVistas({ tipo: 'bicicleta' }, 'Ana'), null, 'sin descripcion');
  }],
  ['la ponen en 0 mientras se le pregunta la forma de pago: no llega a Confirmar', async () => {
    for (const d of FRASES) {
      const { q, u } = await abre([bici(VIEJA)]);
      await q.dice(`Ana, ${d}, 15000, trueque`);
      assert.match(q.texto(), /¿Cómo pagó\?/);
      enCero();
      await q.tocaCrudo(elDe(q, /Efectivo/));
      pregunta(q, u, d);
    }
  }],
  ['la ponen en 0 con la pantalla de Confirmar abierta y toca Editar: tampoco', async () => {
    for (const d of FRASES) {
      const { q, u } = await abre([bici(VIEJA)]);
      await q.dice(`Ana, ${d}, 15000, efectivo`);
      await q.tocaCrudo(elDe(q, /B01/));
      assert.strictEqual(sesionDe(u).estado, 'VR_CONF');
      enCero();
      await q.toca('vr_edit');
      await q.dice(`Ana, ${d}, 15000, efectivo`);
      pregunta(q, u, d);
    }
  }],
  ['se acuerda aunque la primera vez no se haya entendido, sin perder los botones de la pregunta de antes', async () => {
    const { q, u } = await abre([bici(VIEJA)]);
    await q.dice('Ana, Bici cualquiera, 15000, trueque');
    const efectivo = elDe(q, /Efectivo/);
    await q.dice('Ana, Raleigh Mojave 2.0 roja, 15000, efectivo, son 3');
    assert.match(q.texto(), /No entiendo «son 3»/);
    assert.deepStrictEqual(datosDe(u).vistas, ['B01']);
    await q.tocaCrudo(efectivo);
    assert.match(q.texto(), /Bici cualquiera/);
    await q.toca('vr_edit');
    enCero();
    await q.dice('Ana, Raleigh Mojave 2.0 roja, 15000, efectivo');
    pregunta(q, u, 'despues de un no entiendo');
  }],
  ['tambien despues de "¿cuantas son?" (el rodado o la cantidad)', async () => {
    const { q, u } = await abre([acc({ ...VIEJA, marca: 'Kenda', modelo: 'Camara', numero_serie: 'A29', rodado: 29, stock_actual: 40 })], 'vr_acc');
    await q.dice('Ana, 29 Camara Kenda, 5000, efectivo');
    assert.match(q.texto(), /¿Cuántas son\?/);
    assert.deepStrictEqual(datosDe(u).vistas, ['A29']);
    await q.toca('vrcant_1');
    assert.strictEqual(sesionDe(u).estado, 'VR_CONF');
    assert.deepStrictEqual(datosDe(u).vistas, ['A29']);
  }],
  ['"Es otra" la registra igual: la decide el, no el bot', async () => {
    const { q, u } = await abre([bici(VIEJA)]);
    await q.dice('Ana, Raleigh Mojave 2.0 roja, 15000, trueque');
    enCero();
    await q.tocaCrudo(elDe(q, /Efectivo/));
    await q.tocaCrudo(elDe(q, /Es otra/));
    assert.strictEqual(sesionDe(u).estado, 'VR_CONF');
    assert.match(q.texto(), /No bajo el stock/);
  }],
  ['la que ya estaba en 0 hace tiempo no molesta, ni una que no se parece', async () => {
    const { q, u } = await abre([bici({ ...VIEJA, stock_actual: 0, estado_unidad: 'vendido' }), bici({ ...VIEJA, marca: 'Trek', modelo: 'Marlin 5', numero_serie: 'B02' })]);
    await q.dice('Ana, Trek Marlin 5, 15000, trueque');
    assert.deepStrictEqual(datosDe(u).vistas, ['B02']);
    enCero(1);
    await q.dice('Ana, Raleigh Mojave 2.0 roja, 15000, efectivo');
    assert.strictEqual(sesionDe(u).estado, 'VR_CONF');
  }],
]);
