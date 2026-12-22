'use strict';
// LA MISMA BICI Y DOS VENDEDORES (22/12/2026): uno esta cargando la venta desde el menu y, en cualquier momento de las preguntas, otro la vende. El primero nunca llega a un
// Confirmar de esa bici: se le dice que ya se vendio. Antes ofrecia Confirmar "sin bajar el stock" y quedaban dos ventas de una sola bici. Todo inventado.
const { sim, assert, persona, bici, acc, stockDe, sesionDe, datosDe, como, elDe, processUpdate } = require('./ayudas');

const OTRA = () => bici({ marca: 'Trek', modelo: 'Marlin 5', numero_serie: 'B02', talle: 18, color: 'Rojo', precio_max: 900000 });
async function dos(stock = [bici(), OTRA(), acc()]) {
  const a = persona('operador'), b = persona('operador');
  await sim.planilla({ STOCK: stock, USUARIOS: [a, b, persona('administrador')], VENTAS_BICICLETAS: [], FACTURAS: [] });
  return [como(a), como(b), a];
}
const vende = async (otro, serie = 'B01') => { await otro.toca(`vrap_${serie}`); await otro.dice('Beto, efectivo'); await otro.toca('vrap_ok'); };
const ventas = () => sim.filas('VENTAS_BICICLETAS').length;
const YA_NO = /^❌ Sin stock: <b>Raleigh Mojave 2\.0<\/b> \(B01\) ya figura vendida/;
/** Le dice que ya no esta, no hay Confirmar y, aunque toque uno, la venta es una sola. */
async function unaSola(q, u, donde) {
  assert.match(q.texto(), YA_NO, donde);
  assert.ok(!q.botones().includes('vr_ok'), donde);
  assert.notStrictEqual(sesionDe(u).estado, 'VR_CONF', donde);
  await processUpdate(sim.boton(q.id, 'vr_ok'));
  await sim.esperarRed();
  assert.deepStrictEqual([ventas(), stockDe('B01')], [1, 0], donde);
}
const con = (d, resto) => `Ana, ${d}, ${resto}`;
const M = 'Raleigh Mojave 2.0';

sim.correr([
  ['cada pregunta, contestada después de que otro la vendió: "ya figura vendida", sin Confirmar', async () => {
    for (const [donde, texto, boton] of [
      ['la forma de pago', con(M, '300000, a convenir'), /Efectivo/], ['la forma, dejada como la escribió', con(M, '300000, a convenir'), /Dejarla como la escribí/],
      ['los centavos: junto', con(M, '300000, 12, cuotas'), /^1️⃣/], ['los centavos: suelto', con(M, '300000, 12, cuotas'), /^2️⃣/],
      ['el precio raro', con(M, '300, efectivo'), /^\$300\.000/], ['dos importes', con(M, '300000, efectivo 280000'), /^\$280\.000/], ['una corrección', con(M, '300000 no 280000, efectivo'), /^\$280\.000/],
      ['una duda', `Ana no se cual, ${M}, 300000, efectivo`, /Es así: seguir/], ['cuántas', con(M, '300000 cada una, efectivo'), /^1 unidad/], ['cuál se lleva', con(`${M} talle 19`, '300000, efectivo'), /Raleigh/],
      ['la forma, sin que calce justo', con(`${M} talle 19`, '300000, a convenir'), /Efectivo/],
    ]) {
      const [q, otro, u] = await dos();
      await q.toca('venta_rapida', 'vr_bici');
      await q.dice(texto);
      const b = elDe(q, boton);
      await vende(otro);
      await q.tocaCrudo(b);
      await unaSola(q, u, donde);
    }
  }],
  ['entre una pregunta y la siguiente también', async () => {
    const [q, otro, u] = await dos();
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(`Ana no se cual, ${M}, 300000, 12, cuotas`);
    await q.tocaCrudo(elDe(q, /Es así: seguir/));
    assert.match(q.texto(), /No estoy seguro del monto/);
    const b = elDe(q, /^2️⃣/);
    await vende(otro);
    await q.tocaCrudo(b);
    await unaSola(q, u, 'la segunda pregunta');
  }],
  ['si en vez de tocar el botón la escribe de nuevo, o desde ✏️ Editar', async () => {
    let [q, otro, u] = await dos();
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(M, '300000, a convenir'));
    await vende(otro);
    await q.dice(con(M, '300000, efectivo'));
    await unaSola(q, u, 'escrita de nuevo');
    [q, otro, u] = await dos();
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(M, '300000, efectivo'));
    await q.toca('vr_edit');
    await vende(otro);
    await q.dice(con(M, '290000, efectivo'));
    await unaSola(q, u, 'editada');
  }],
  ['con los dos en Confirmar, uno después del otro o a la vez, se vende una', async () => {
    for (const aLaVez of [false, true]) {
      const [q, otro] = await dos();
      await q.toca('venta_rapida', 'vr_bici');
      await q.dice(con(M, '300000, efectivo'));
      await otro.toca('vrap_B01');
      await otro.dice('Beto, efectivo');
      const toques = [[otro.id, 'vrap_ok'], [q.id, 'vr_ok']].map(([id, x]) => () => processUpdate(sim.boton(id, x)));
      if (aLaVez) await Promise.all(toques.map(f => f())); else for (const f of toques) await f();
      await sim.esperarRed();
      assert.deepStrictEqual([ventas(), stockDe('B01')], [1, 0]);
    }
  }],
  ['lo que sigue a la venta se vende igual: otra bici, la que queda de dos iguales, o "Ninguna: no bajes el stock"', async () => {
    let [q, otro, u] = await dos();
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(M, '300000, a convenir'));
    await vende(otro);
    await q.dice(con('Trek Marlin 5', '900000, efectivo'));
    assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', 'B02']);
    [q, otro, u] = await dos([bici(), bici({ numero_serie: 'B03' })]);
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(M, '300000, a convenir'));
    const b = elDe(q, /Efectivo/);
    await vende(otro);
    await q.tocaCrudo(b);
    assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', 'B03']);
    [q, otro, u] = await dos([bici(), bici({ numero_serie: 'B03' })]);
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(M, '300000, a convenir'));
    await vende(otro);
    await q.dice(con(M, '300000, efectivo'));
    assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', 'B03']);
    [q, otro, u] = await dos();
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(`${M} talle 19`, '300000, efectivo'));
    const ninguna = elDe(q, /Ninguna/);
    await vende(otro);
    await q.tocaCrudo(ninguna);
    assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', '']);
  }],
  ['hay dos que calzan y elige justo la que otro acaba de vender: se le dice, no se le cambia callado por la otra', async () => {
    const [q, otro, u] = await dos([bici(), bici({ numero_serie: 'B03' })]);
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(M, '300000, efectivo'));
    assert.match(q.texto(), /¿Cuál se lleva\?/);
    const b = elDe(q, /n\.º B01/);
    await vende(otro);
    await q.tocaCrudo(b);
    await unaSola(q, u, 'la elegida');
    assert.strictEqual(stockDe('B03'), 1);
  }],
  ['un accesorio que otro terminó mientras se preguntaba si el número era la cantidad o el rodado', async () => {
    const [q, otro, u] = await dos([bici(), acc({ marca: 'Kenda', modelo: 'Camara', numero_serie: 'A03', rodado: 1, stock_actual: 1 })]);
    await q.toca('venta_rapida', 'vr_acc');
    await q.dice('Ana, 1 Kenda Camara, 8000, efectivo');
    assert.match(q.texto(), /el rodado de/);
    await vende(otro, 'A03');
    await q.dice('Ana, Kenda Camara, 8000, efectivo');
    assert.match(q.texto(), /^❌ Sin stock: <b>Kenda Camara<\/b> \(A03\)/);
    assert.strictEqual(sesionDe(u).estado, 'VR_DATA');
  }],
  ['si la fila ya no está en la planilla, no se rompe: sigue y dice que no baja el stock', async () => {
    const [q, , u] = await dos();
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(M, '300000, a convenir'));
    const { cache } = require('./ayudas');
    cache.stock = cache.stock.filter(p => p.numero_serie !== 'B01');
    await q.tocaCrudo(elDe(q, /Efectivo/));
    assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', '']);
    assert.match(q.texto(), /No bajo el stock/);
  }],
]);
