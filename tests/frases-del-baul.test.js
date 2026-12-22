'use strict';
// LAS FRASES SUELTAS QUE QUEDABAN ANOTADAS (22/12/2026; lo bajo de la auditoria "¿que entiende al reves?"), una por prueba y por el chat, con la planilla y el Telegram de
// mentira: una cantidad escrita atras, el nombre que falta, los centavos en el medio de otra pregunta, el mail corrido. Todo inventado.
const { sim, assert, persona, bici, acc, stockDe, sesionDe, datosDe, como, elDe } = require('./ayudas');

const STOCK = () => [bici(), bici({ marca: 'Trek', modelo: 'Marlin 5', numero_serie: 'B02', talle: 18, color: 'Rojo', precio_max: 900000 }), acc(),
  acc({ marca: 'Kenda', modelo: 'Cubierta 700', numero_serie: 'A02', stock_actual: 8, precio_max: 12000 }), acc({ marca: 'Kenda', modelo: 'Camara 29', numero_serie: 'A03', stock_actual: 8, precio_max: 8000 }),
  acc({ marca: 'Shimano', modelo: 'Pedal 9/16x2', numero_serie: 'A04', stock_actual: 6, precio_max: 9000 }), acc({ marca: 'Bell', modelo: 'Luz 2', numero_serie: 'A05', stock_actual: 6, precio_max: 9000 })];
const abrir = async (...toques) => { const u = persona('operador'); await sim.planilla({ STOCK: STOCK(), USUARIOS: [u, persona('administrador')] }); const q = como(u); await q.toca(...toques); return Object.assign(q, { u }); };
const venta = async (tipo, texto) => { const q = await abrir('venta_rapida', tipo); await q.dice(texto); return q; };
const opciones = q => q.crudosConTexto().map(b => b.text).slice(0, -1);   // (sin el Cancelar)
const bajo = q => { const { serie, cantidad, precio } = datosDe(q.u); return [sesionDe(q.u).estado, serie, cantidad, String(precio)]; };
const CUANTAS = /^❓ <b>¿Cuántas son\?<\/b>/;

sim.correr([
  ['"bell casco sport 2": pregunta si el 2 es la cantidad, y baja las que diga', async () => {
    const q = await venta('vr_acc', 'Ana, bell casco sport 2, 30000, efectivo');
    assert.match(q.texto(), CUANTAS);
    assert.deepStrictEqual(opciones(q), ['2 unidades', '1 (el 2 es una medida)']);
    await q.toca(elDe(q, /^2 unidades/));
    assert.deepStrictEqual(bajo(q), ['VR_CONF', 'A01', 2, '30000']);
    await q.toca('vr_ok');
    assert.strictEqual(stockDe('A01'), 3);
  }],
  ['...y si es una medida, pregunta cuál se lleva y baja una', async () => {
    const q = await venta('vr_acc', 'Ana, bell casco sport 2, 15000, efectivo');
    await q.toca(elDe(q, /es una medida/));
    assert.match(q.texto(), /¿Cuál se lleva\?/);
    await q.toca(elDe(q, /Bell Casco Sport/));
    assert.deepStrictEqual(bajo(q), ['VR_CONF', 'A01', 1, '15000']);
  }],
  ['"camara kenda 29x3" con el total escrito: pregunta si son 3 y no cambia el total', async () => {
    const q = await venta('vr_acc', 'Ana, camara kenda 29x3, 24000, efectivo');
    assert.match(q.texto(), CUANTAS);
    await q.toca(elDe(q, /^3 unidades/));
    assert.deepStrictEqual(bajo(q), ['VR_CONF', 'A03', 3, '24000']);
  }],
  ['el número que es del producto no se pregunta: "Luz 2", "9/16x2", "talle 2", "kit de 2", una bici', async () => {
    for (const [tipo, d, serie] of [['vr_acc', 'Bell Luz 2', 'A05'], ['vr_acc', 'Shimano Pedal 9/16x2', 'A04'], ['vr_bici', 'Trek Marlin 5', 'B02']]) {
      const q = await venta(tipo, `Ana, ${d}, 9000, efectivo`);
      assert.deepStrictEqual(bajo(q).slice(0, 3), ['VR_CONF', serie, 1], d);
    }
    for (const [tipo, d] of [['vr_acc', 'casco sport bell talle 2'], ['vr_acc', 'casco sport bell kit de 2'], ['vr_bici', 'Raleigh Mojave 2']]) assert.match((await venta(tipo, `Ana, ${d}, 15000, efectivo`)).texto(), /¿Cuál se lleva\?/, d);
    assert.strictEqual((await venta('vr_acc', 'Ana, portaequipaje negro 2, 15000, efectivo')).texto().includes('No bajo el stock'), true);   // (de lo que no hay no baja nada)
  }],
  ['falta el nombre ("casco sport bell, 2, 15000, efectivo"): lo dice, no arma una venta de "2"', async () => {
    for (const [t, que] of [['casco sport bell, 2, 15000, efectivo', '2'], ['ana, 3, 8000 cada una, efectivo', '3'], ['ana, dos, 8000, efectivo', 'dos'], ['ana, x 3, 8000, efectivo', 'x 3'], ['ana, 3 unidades, 8000, efectivo', '3 unidades'],
      ['casco sport bell, son 12.500,50, efectivo', 'son 12.500']]) {
      const q = await venta('vr_acc', t);
      assert.match(q.texto(), new RegExp(`^🤔 No entiendo qué se lleva: donde va la descripción dice solo «${que}»\\. <b>No guardé nada\\.</b>`), t);
      assert.deepStrictEqual([q.botones(), sesionDe(q.u).estado], [['main_menu'], 'VR_DATA'], t);
      assert.ok(!q.texto().includes('2 3'), t);
    }
  }],
  ['...pero un número de serie que es solo cifras se vende', async () => {
    const u = persona('operador');
    await sim.planilla({ STOCK: [acc({ numero_serie: '10045' })], USUARIOS: [u] });
    const q = como(u);
    await q.toca('venta_rapida', 'vr_acc');
    await q.dice('Ana, 10045, 15000, efectivo');
    assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', '10045']);
  }],
  ['desde la ficha (baja una sola), una cantidad escrita no se pierde callada', async () => {
    for (const t of ['casco sport bell, 2, 15000, efectivo', 'Ana, 2 unidades, efectivo', 'Ana, 15000, x3, efectivo', 'Ana, dos, efectivo', 'Ana, 2']) {
      const q = await abrir('vrap_A01');
      await q.dice(t);
      assert.match(q.texto(), /^🤔 No entiendo «(?:2|2 unidades|x3|dos)»: desde la ficha se vende una sola unidad \(para varias, 💰 Registrar venta\)\. <b>No guardé nada\.<\/b>/, t);
      assert.strictEqual(sesionDe(q.u).estado, 'VRAP_DATA');
    }
    for (const [t, forma] of [['Ana, 1, efectivo', '1, efectivo'], ['Ana, tarjeta, 3', 'tarjeta, 3'], ['Ana, tarjeta, 3 cuotas', 'tarjeta, 3 cuotas'], ['Ana, 15000, efectivo', 'efectivo'],
      ['Ana, 3, tarjeta', '3, tarjeta'], ['Ana, 12, sin interes, visa', '12, sin interes, visa'], ['Ana, 15.000,50, efectivo', '50, efectivo']]) {
      const q = await abrir('vrap_A01');
      await q.dice(t);
      assert.deepStrictEqual([sesionDe(q.u).estado, datosDe(q.u).forma_pago], ['VRAP_CONF', forma], t);
    }
    const q = await abrir('vrap_A01');   // (el 20 son los centavos: lo que se pregunta es el precio)
    await q.dice('Ana, 150.000,20, efectivo');
    assert.match(q.texto(), /¿Cuál es el precio\?/);
    await q.toca(elDe(q, /150\.000/));   // (y al elegirlo, el 20 que quedó no pasa a ser una cantidad)
    assert.deepStrictEqual([sesionDe(q.u).estado, String(datosDe(q.u).precio), datosDe(q.u).forma_pago], ['VRAP_CONF', '150000', '20, efectivo']);
    await q.toca('vrap_A01');
    await q.dice('Ana, 6, pagos con visa');
    assert.match(q.texto(), /¿Cómo pagó\?/);
  }],
  ['"son 12.500,50" es el precio con sus centavos', async () => {
    const q = await venta('vr_acc', 'Ana, casco sport bell, son 12.500,50, efectivo');
    assert.match(q.texto(), /No estoy seguro del monto/);
    await q.toca(q.botones().find(b => b.startsWith('monto_junto_')));
    assert.deepStrictEqual(bajo(q), ['VR_CONF', 'A01', 1, '12500.50']);
    for (const [escrito, precio] of [['son 12500', '12500'], ['Son $ 12.500', '12500'], ['son 12 mil', '12000']]) assert.deepStrictEqual(bajo(await venta('vr_acc', `Ana, casco sport bell, ${escrito}, efectivo`)), ['VR_CONF', 'A01', 1, precio], escrito);
  }],
  ['"son 3" en un campo que no es el suyo es una cantidad que no se sabe dónde va: se pregunta, nunca se pierde callada', async () => {
    for (const [t, son] of [['Ana, casco sport bell, 30000, efectivo, son 3', 'son 3'], ['Ana, casco sport bell, 30000, son 2, efectivo', 'son 2'], ['Ana, casco sport bell, son 2, 15000, efectivo', 'son 2'],
      ['Ana, son 2, casco sport bell, 30000, efectivo', 'son 2'], ['son 2 cascos, casco sport bell, 15000, efectivo', 'son 2 cascos'], ['Ana, casco sport bell, 15000 cada uno, son 2, efectivo', 'son 2'],
      ['Ana, casco sport bell, 30000, efectivo, Son dos', 'Son dos'], ['Ana, casco sport bell, son 3 de 15000, efectivo', 'son 3 de 15000']]) {
      const q = await venta('vr_acc', t);
      assert.match(q.texto(), new RegExp(`^🤔 No entiendo «${son}»: si es la cantidad, va adelante de la descripción`), t);
      assert.deepStrictEqual([q.botones(), sesionDe(q.u).estado], [['main_menu'], 'VR_DATA'], t);
    }
    for (const t of ['Ana, efectivo, son 2', 'Ana, son 2, efectivo']) {
      const q = await abrir('vrap_A01');
      await q.dice(t);
      assert.match(q.texto(), /^🤔 No entiendo «son 2»: desde la ficha se vende una sola unidad/, t);
      assert.strictEqual(sesionDe(q.u).estado, 'VRAP_DATA', t);
    }
    const q = await abrir('vender_B01');
    await q.dice('Ana, Calle 1, 12345678, B, 300000, Efectivo, son 2');
    assert.match(q.texto(), /^🤔 No entiendo «son 2»: en una venta con factura se vende una sola unidad/);
    assert.strictEqual(sesionDe(q.u).estado, 'VENTA_DATA');
  }],
  ['...y un "son 14000" es un importe: igual al precio no molesta, distinto se pregunta', async () => {
    assert.deepStrictEqual(bajo(await venta('vr_acc', 'Ana, 2 casco sport bell, 15000 cada uno, son 30000, efectivo')), ['VR_CONF', 'A01', 2, '30000']);
    const q = await venta('vr_acc', 'Ana, casco sport bell, 15000, son 14000, efectivo');
    assert.deepStrictEqual(opciones(q), ['$15.000', '$14.000']);
    await q.toca(elDe(q, /14\.000/));
    assert.deepStrictEqual([...bajo(q), datosDe(q.u).forma_pago], ['VR_CONF', 'A01', 1, '14000', 'efectivo']);
  }],
  ['"15 mil" donde va qué se lleva es plata, no 15 unidades', async () => {
    for (const d of ['son 15 mil', '15 mil', 'quince lucas', 'son 3 mil', '15 mil casco sport bell', '3k']) {
      const q = await venta('vr_acc', `Ana, ${d}, 15000, efectivo`);
      assert.match(q.texto(), new RegExp(`^🤔 No entiendo qué se lleva: donde va la descripción hay un importe \\(«${d}»\\)`), d);
      assert.strictEqual(sesionDe(q.u).estado, 'VR_DATA', d);
    }
  }],
  ['"8000 cada uno" con "talle 5", "de 2 colores" o "kit de 3": ese número no se ofrece como cantidad; lo que se pregunta es cuántas son', async () => {
    for (const d of ['casco sport bell talle 5', 'casco sport bell de 2 colores', 'casco sport bell nro 4']) {
      const q = await venta('vr_acc', `Ana, ${d}, 15000 cada uno, efectivo`);
      assert.match(q.texto(), /no dice cuántas/, d);
      assert.deepStrictEqual(opciones(q), ['1 unidad'], d);
    }
  }],
  ['"cubierta kenda 700 25" no elige sola la 700: el 25 no lo explica', async () => {
    for (const d of ['cubierta kenda 700 25', 'cubierta kenda 700 28']) assert.match((await venta('vr_acc', `Ana, ${d}, 12000, efectivo`)).texto(), /¿Cuál se lleva\?/, d);
    for (const d of ['cubierta kenda 700', 'camara kenda 29 r29']) assert.strictEqual(bajo(await venta('vr_acc', `Ana, ${d}, 12000, efectivo`))[0], 'VR_CONF', d);
  }],
  ['...pero un año, un modelo o un talle que no es una medida de la pieza va a Confirmar, como siempre', async () => {
    const u = persona('operador');
    for (const [d, serie] of [['remera fox ranger 2024 talle 42', 'A08'], ['cassette shimano hg50 32', 'A09'], ['zapatilla shimano rc100 talle 42', 'A07'], ['zapatilla shimano rc100 42', 'A07']]) {
      await sim.planilla({ STOCK: [acc({ marca: 'Shimano', modelo: 'Zapatilla RC100', numero_serie: 'A07' }), acc({ marca: 'Fox', modelo: 'Remera Ranger 2024', numero_serie: 'A08' }), acc({ marca: 'Shimano', modelo: 'Cassette HG50', numero_serie: 'A09' })], USUARIOS: [u] });
      const q = como(u);
      await q.toca('venta_rapida', 'vr_acc');
      await q.dice(`Ana, ${d}, 15000, efectivo`);
      assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie, datosDe(u).cantidad], ['VR_CONF', serie, 1], d);
    }
  }],
  ['"Juan anular la venta" pregunta; un apellido (Cancela, Borrelli) no', async () => {
    for (const n of ['Juan anular la venta', 'Juan borrar', 'Ana cancelar todo', 'Ana nota de credito', 'Juan cancela la venta', 'Ana eliminarla']) assert.match((await venta('vr_acc', `${n}, casco sport bell, 15000, efectivo`)).texto(), /borrar o anular/, n);
    for (const n of ['Juan Cancela', 'María Cancela López', 'Ana Borrelli', 'Juan Borra']) assert.strictEqual(datosDe((await venta('vr_acc', `${n}, casco sport bell, 15000, efectivo`)).u).nombre, n);
  }],
  ['una duda contestada no se vuelve a preguntar si en el medio hubo centavos (en las dos ventas que los preguntan)', async () => {
    for (const [toques, t] of [[['venta_rapida', 'vr_acc'], 'Ana no se cual, casco sport bell, 15000, 12, cuotas'], [['vender_B01'], 'Ana no se cual, Calle 1, 12345678, B, 300000, 12, cuotas']]) {
      const q = await abrir(...toques);
      await q.dice(t);
      assert.match(q.texto(), /Dice que no/, t);
      await q.toca(elDe(q, /Es así: seguir/));
      assert.match(q.texto(), /No estoy seguro del monto/, t);
      await q.toca(q.botones().find(b => b.startsWith('monto_suelto_')));
      assert.match(q.texto(), /Confirmar venta/, t);
    }
  }],
  ['la bici que vendió otro mientras se preguntaba cuál era: dice que ya no está, no "la cantidad"', async () => {
    const q = await venta('vr_bici', 'Ana, Raleigh Mojave 2.0 talle 19, 300000, efectivo'), boton = elDe(q, /Raleigh Mojave/), otro = persona('operador');
    sim.filas('USUARIOS');
    const { cache } = require('./ayudas');
    cache.usuarios.push(otro);
    const o = como(otro);
    await o.toca('vrap_B01'); await o.dice('Beto, efectivo'); await o.toca('vrap_ok');
    assert.strictEqual(stockDe('B01'), 0);
    await q.tocaCrudo(boton);
    assert.match(q.texto(), /^❌ Sin stock: <b>Raleigh Mojave 2\.0<\/b> \(B01\) ya figura vendida/);
    assert.ok(!q.botones().includes('vr_ok'));
    assert.strictEqual(sim.filas('VENTAS_BICICLETAS').length, 1);
  }],
  ['"Tarjeta, 3 cuotas, juan@example.invalid, 1155667788": el mail es el mail y el teléfono, el teléfono', async () => {
    const con = async (resto) => { const q = await abrir('vender_B01'); await q.dice(`Ana, Calle 1, 12345678, B, 300000, ${resto}`); const d = datosDe(q.u); return [d.forma_pago, d.mail, d.telefono]; };
    assert.deepStrictEqual(await con('Tarjeta, 3 cuotas, juan@example.invalid'), ['Tarjeta, 3 cuotas', 'juan@example.invalid', '']);
    assert.deepStrictEqual(await con('Tarjeta, 3 cuotas, juan@example.invalid, 1155667788'), ['Tarjeta, 3 cuotas', 'juan@example.invalid', '1155667788']);
    assert.deepStrictEqual(await con('Tarjeta, 3 cuotas, , 1155667788'), ['Tarjeta, 3 cuotas', '', '1155667788']);
    assert.deepStrictEqual(await con('Tarjeta, 3 cuotas, 1155667788'), ['Tarjeta, 3 cuotas', '', '1155667788']);
    assert.deepStrictEqual(await con('Tarjeta, 3 cuotas'), ['Tarjeta, 3 cuotas', '', '']);
    assert.deepStrictEqual(await con('Tarjeta, juan@example.invalid, 1155667788'), ['Tarjeta', 'juan@example.invalid', '1155667788']);
    assert.deepStrictEqual(await con('Tarjeta, , 1155667788'), ['Tarjeta', '', '1155667788']);
    // en cualquier orden, y todo lo demas es la forma de pago
    assert.deepStrictEqual(await con('Tarjeta, 3 cuotas, sin interes, juan@example.invalid'), ['Tarjeta, 3 cuotas, sin interes', 'juan@example.invalid', '']);
    assert.deepStrictEqual(await con('Tarjeta, 3 cuotas, sin interes, juan@example.invalid, 1155667788'), ['Tarjeta, 3 cuotas, sin interes', 'juan@example.invalid', '1155667788']);
    assert.deepStrictEqual(await con('Tarjeta, 3 cuotas, 1155667788, juan@example.invalid'), ['Tarjeta, 3 cuotas', 'juan@example.invalid', '1155667788']);
    assert.deepStrictEqual(await con('Tarjeta, 3 cuotas, sin interes, 1155667788'), ['Tarjeta, 3 cuotas, sin interes', '', '1155667788']);
    assert.deepStrictEqual(await con('Efectivo, 1155667788, juan@example.invalid'), ['Efectivo', 'juan@example.invalid', '1155667788']);
    assert.deepStrictEqual(await con('Tarjeta, 3, cuotas, juan@example.invalid'), ['Tarjeta, 3, cuotas', 'juan@example.invalid', '']);
    assert.deepStrictEqual(await con('Tarjeta, 3 cuotas, tel 1155667788'), ['Tarjeta, 3 cuotas', '', 'tel 1155667788']);
  }],
  ['"pago pendiente" como referencia de un producto nuevo se puede dejar con su botón (cerrado: ya no pasaba)', async () => {
    const q = await abrir('movimiento', 'mov_nuevo');
    await q.dice('accesorio, Fox, Guante, 9000, 1, , M, Negro, , 2, pago pendiente');
    assert.match(q.texto(), /leí «pendiente»/);
    await q.toca(elDe(q, /Es así: seguir/));
    assert.deepStrictEqual([sesionDe(q.u).estado, datosDe(q.u).referencia], ['MOV_NUEVO_CONF', 'pago pendiente']);
  }],
]);
