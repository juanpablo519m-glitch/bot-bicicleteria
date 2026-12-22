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
  ['escrita de cero, sin ninguna pregunta antes, cuando ya se vendió: lo dice, y no ofrece Confirmar', async () => {
    for (const d of [M, `${M} talle 17`, '1 Raleigh Mojave 2.0', 'B01', `${M} negra`, `${M} rodado 29`]) for (const pago of ['300000, efectivo', '300000, a convenir', '300000, 12, cuotas', '300, efectivo']) {
      const [q, otro, u] = await dos();
      await vende(otro);
      await q.toca('venta_rapida', 'vr_bici');
      await q.dice(con(d, pago));
      await unaSola(q, u, `${d}, ${pago}`);
    }
  }],
  ['...y con el nombre a medias no hay certeza: pregunta (nunca Confirmar de esa bici)', async () => {
    for (const d of ['la mojave 2.0', 'Raleigh Mojave negra']) for (const antes of [true, false]) {
      const [q, otro, u] = await dos();
      await q.toca('venta_rapida', 'vr_bici');
      if (antes) await q.dice(con(d, '300000, a convenir'));
      const b = antes && elDe(q, /Efectivo/);
      await vende(otro);
      if (antes) await q.tocaCrudo(b); else await q.dice(con(d, '300000, efectivo'));
      assert.match(q.texto(), /¿Cuál se lleva\?[^]*ya figura vendido o sin unidades/, d);
      assert.ok(!q.botones().includes('vr_ok'), d);
      await q.toca(elDe(q, /Es otra/));
      assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', ''], d);
    }
  }],
  ['...también con otra parecida a la venta (la que nombra justo es la vendida), y un accesorio que se terminó', async () => {
    let [q, otro, u] = await dos([bici(), bici({ numero_serie: 'B03', talle: 19 })]);
    await vende(otro);
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(`${M} talle 17`, '300000, efectivo'));
    await unaSola(q, u, 'la 17');
    await q.dice(con(M, '300000, efectivo'));   // (sin el talle, calza la que queda)
    assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', 'B03']);
    [q, , u] = await dos([bici(), acc({ stock_actual: 0 }), acc({ marca: 'Bell', modelo: 'Luz', numero_serie: 'A05' })]);
    await q.toca('venta_rapida', 'vr_acc');
    await q.dice('Ana, 2 Bell Casco Sport, 30000, efectivo');
    assert.match(q.texto(), /^❌ Sin stock: <b>Bell Casco Sport<\/b> \(A01\)/);
    assert.strictEqual(sesionDe(u).estado, 'VR_DATA');
  }],
  ['...pero otro modelo que no está cargado se vende igual, sin bajar el stock ("ya figura vendida" era de otra)', async () => {
    for (const d of ['Raleigh Scout', 'Trek Fuel']) {   // (otro talle, color, serie o número de modelo: pregunta; tests/venta-sin-stock)
      const [q, otro, u] = await dos();
      await q.toca('venta_rapida', 'vr_bici');
      await q.dice(con(d, '300000, a convenir'));
      const b = elDe(q, /Efectivo/);
      await vende(otro);
      for (const sigue of [() => q.tocaCrudo(b), async () => { await q.toca('venta_rapida', 'vr_bici'); await q.dice(con(d, '300000, efectivo')); }]) {   // (contestando, y escrita de cero)
        await sigue();
        assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', ''], d);
        assert.match(q.texto(), /No bajo el stock/, d);
      }
    }
  }],
  ['lo que no es una venta sigue contestando lo suyo, aunque esa bici ya se haya vendido', async () => {
    const [q, otro, u] = await dos();
    await vende(otro);
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(M, '300000, la devuelve'));
    assert.match(q.texto(), /^🤔 Parece una devolución/);
    await q.dice('Ana');
    assert.match(q.texto(), /^❌ Faltan datos/);
    assert.strictEqual(sesionDe(u).estado, 'VR_DATA');
  }],
  ['desde la ficha y con factura: se lo dice al mandar los datos, no recién al tocar Confirmar', async () => {
    const F = 'Ana, Calle 1, 12345678, B, 300000, ';
    for (const [boton, ...textos] of [['vrap_B01', 'Ana, efectivo', 'Ana, trueque', 'Ana, 280000, efectivo'], ['vender_B01', `${F}Efectivo`, `${F}trueque`, `${F}12`]]) for (const texto of textos) {
      const [q, otro, u] = await dos();
      await q.toca(boton);
      await vende(otro);
      await q.dice(texto);
      await unaSola(q, u, `${boton}: ${texto}`);
      assert.match(sesionDe(u).estado, /_DATA$/, texto);
    }
    const [q, otro, u] = await dos();   // (y si la venden mientras contesta una pregunta, al contestarla)
    await q.toca('vrap_B01');
    await q.dice('Ana, trueque');
    const b = elDe(q, /Efectivo/);
    await vende(otro);
    await q.tocaCrudo(b);
    await unaSola(q, u, 'la pregunta de la ficha');
  }],
  ['desde la ficha, si la fila ya no está, o hay otra con la misma serie a la venta, sigue como siempre', async () => {
    const { cache } = require('./ayudas');
    for (const cambia of [() => { cache.stock = cache.stock.filter(p => p.numero_serie !== 'B01'); }, () => { cache.stock.unshift({ ...cache.stock.find(p => p.numero_serie === 'B01'), stock_actual: 0 }); }]) {
      const [q, , u] = await dos();
      await q.toca('vrap_B01');
      cambia();
      await q.dice('Ana, efectivo');
      assert.strictEqual(sesionDe(u).estado, 'VRAP_CONF');
    }
    const [q, , u] = await dos([bici(), bici({ numero_serie: 'B03' })]);   // (y en el menú, la que eligió es la que queda, no la vendida con su misma serie)
    await q.toca('venta_rapida', 'vr_bici');
    await q.dice(con(M, '300000, efectivo'));
    const b = elDe(q, /n\.º B01/);
    cache.stock.unshift({ ...cache.stock.find(p => p.numero_serie === 'B01'), stock_actual: 0 });
    await q.tocaCrudo(b);
    assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', 'B01']);
    assert.match(q.texto(), /Bajo 1 de /);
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
  ['lo que sigue a la venta se vende igual: otra bici, la que queda de dos iguales, o "Es otra: registrala sin bajar el stock"', async () => {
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
    const ninguna = elDe(q, /Es otra/);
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
