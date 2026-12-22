'use strict';
// UN NUMERO O UNOS CENTAVOS QUE SE PERDIAN CALLADOS EN UNA VENTA (22/12/2026): "efectivo 2", "tarjeta, 2", "15000,12, cuotas", "14.000,50 efectivo", "14000.50". Se pregunta, se
// avisa o se ve; nunca se guarda otra cosa sin decirlo. Por el chat, con la planilla y el Telegram de mentira. Todo inventado.
const { sim, assert, persona, bici, acc, sesionDe, datosDe, como, elDe } = require('./ayudas');

const abrir = async (...toques) => { const u = persona('operador'); await sim.planilla({ STOCK: [bici({ precio_max: 300000.5 }), acc()], USUARIOS: [u, persona('administrador')] }); const q = como(u); await q.toca(...toques); return Object.assign(q, { u }); };
const venta = async (texto, tipo = 'vr_acc') => { const q = await abrir('venta_rapida', tipo); await q.dice(`Ana, ${texto}`); return q; };
const ficha = async texto => { const q = await abrir('vrap_A01'); await q.dice(`Ana, ${texto}`); return q; };
const FACTURA = 'Ana, Calle 1, 12345678, B, ';
const factura = async texto => { const q = await abrir('vender_B01'); await q.dice(FACTURA + texto); return q; };
const opciones = q => q.crudosConTexto().map(b => b.text).slice(0, -1);
const quedo = q => { const d = datosDe(q.u); return [sesionDe(q.u).estado, d.cantidad, String(d.precio), d.forma_pago]; };

sim.correr([
  ['"casco, 1, 15000, efectivo": el 1 es lo mismo que no decirlo', async () => {
    for (const [t, precio, forma] of [['casco sport bell, 1, 15000, efectivo', '15000', 'efectivo'], ['casco sport bell, x1, 15 mil, efectivo', '15000', 'efectivo'], ['un casco sport bell, 1, 15000, efectivo', '15000', 'efectivo'], ['casco sport bell, una, 15000, tarjeta 3 cuotas', '15000', 'tarjeta 3 cuotas']]) {
      const q = await venta(t);
      assert.deepStrictEqual([...quedo(q), datosDe(q.u).serie], ['VR_CONF', 1, precio, forma, 'A01'], t);
    }
    assert.match((await venta('2 casco sport bell, 1, 15000, efectivo')).texto(), /^🤔 No entiendo «1»: si es la cantidad/);   // (2 y 1: no se sabe)
    assert.match((await venta('casco sport bell, 1, 15000')).texto(), /^❌ Faltan datos/);
    assert.match((await venta('casco sport bell, 1, efectivo')).texto(), /\$1 no se parece al precio de lista/);   // (sin otro importe, el 1 es el precio)
    const q = await venta('casco sport bell, 1, 15000, 12, cuotas');
    await q.toca(elDe(q, /^2️⃣/));
    assert.deepStrictEqual(quedo(q), ['VR_CONF', 1, '15000', '12, cuotas']);
  }],
  ['"efectivo 2", "transferencia 2", "2 efectivo", "efectivo x2": la cantidad pegada a la forma de pago se avisa, en las tres ventas', async () => {
    for (const forma of ['efectivo 2', 'efectivo x2', 'efectivo x 2', 'transferencia 2', '2 efectivo', 'efectivo dos', 'efectivo 2 unidades']) {
      const no = new RegExp(`^🤔 No entiendo «${forma}»: `);
      for (const una of [() => venta(`casco sport bell, 30000, ${forma}`), () => ficha(forma), () => factura(`300000, ${forma}`)]) {
        const q = await una();
        assert.match(q.texto(), no, forma);
        assert.match(sesionDe(q.u).estado, /_DATA$/, forma);
      }
    }
    assert.match((await ficha('14000 efectivo 2')).texto(), /^🤔 No entiendo «14000 efectivo 2»: desde la ficha se vende una sola unidad/);
    for (const forma of ['efectivo 1', 'fiado 30 dias', 'cheque 30', 'mitad efectivo, mitad transferencia', 'cuenta dni', 'visa 3 cuotas', 'efectivo 65']) assert.strictEqual(quedo(await venta(`casco sport bell, 15000, ${forma}`))[0] === 'VR_CONF' || forma === 'efectivo 65', true, forma);
  }],
  ['"15000, usd 15", "dolares 50", "20 dolares": es el monto en dólares, no una cantidad; "efectivo 2" se sigue avisando', async () => {
    for (const forma of ['usd 15', 'dolares 50', 'dólares 20', '20 dolares', 'usd, 15']) {
      for (const [tipo, d] of [['vr_acc', 'casco sport bell'], ['vr_bici', 'Raleigh Mojave 2.0']]) assert.deepStrictEqual(quedo(await venta(`${d}, 15000, ${forma}`, tipo)), ['VR_CONF', 1, '15000', forma], forma);
      assert.deepStrictEqual(quedo(await ficha(forma)), ['VRAP_CONF', undefined, '15000', forma], forma);
      assert.doesNotMatch((await factura(`300000, ${forma}`)).texto(), /No entiendo/, forma);
    }
    assert.match((await venta('casco sport bell, 15000, efectivo 2')).texto(), /^🤔 No entiendo «efectivo 2»/);
  }],
  ['"30000, tarjeta, 2": ¿2 cuotas o 2 unidades?', async () => {
    for (const [forma, cuotas, sola] of [['tarjeta, 2', 'tarjeta 2 cuotas', 'tarjeta'], ['tarjeta 2', 'tarjeta 2 cuotas', 'tarjeta'], ['visa x2', 'visa 2 cuotas', 'visa'], ['tarjeta de credito, 5', 'tarjeta de credito 5 cuotas', 'tarjeta de credito']]) {
      const n = Number(/\d/.exec(forma)[0]), t = `casco sport bell, 30000, ${forma}`;
      let q = await venta(t);
      assert.match(q.texto(), /^❓ <b>¿Cuotas o unidades\?<\/b>/, t);
      assert.deepStrictEqual(opciones(q), [`${n} cuotas (una unidad)`, `${n} unidades`], t);
      await q.toca(elDe(q, /cuotas/));
      assert.deepStrictEqual(quedo(q), ['VR_CONF', 1, '30000', cuotas], t);
      q = await venta(t);
      await q.toca(elDe(q, /unidades/));
      assert.deepStrictEqual(quedo(q), ['VR_CONF', n, '30000', sola], t);
    }
    for (const [t, tipo] of [['casco sport bell, 15000, tarjeta, 6'], ['casco sport bell, 15000, tarjeta 3 cuotas'], ['casco sport bell, 15000, visa 3 sin interes'], ['2 casco sport bell, 30000, tarjeta, 3'], ['un casco sport bell, 15000, tarjeta, 3'], ['Raleigh Mojave 2.0, 300000, tarjeta, 3', 'vr_bici']]) assert.strictEqual(quedo(await venta(t, tipo))[0], 'VR_CONF', t);
    const q = await venta('casco sport bell, 30000, tarjeta 2, 28000');   // (con otro importe, primero cuál vale; y sigue preguntando el 2)
    assert.match(q.texto(), /¿Cuál es el precio\?/);
    await q.toca(elDe(q, /28\.000/));
    assert.match(q.texto(), /¿Cuotas o unidades\?/);
  }],
  ['"15000, 2, efectivo": si el 2 no son los centavos, es una cantidad y se avisa', async () => {
    for (const dos of ['2', 'dos', '2 unidades', '12']) {
      const q = await venta(`casco sport bell, 15000, ${dos}, efectivo`), otro = q.crudosConTexto().find(b => /^2️⃣/.test(b.text));
      if (otro) await q.tocaCrudo(otro.callback_data);
      assert.match(q.texto(), new RegExp(`^🤔 No entiendo «${dos}»: si es la cantidad, va adelante`), dos);
    }
    const q = await venta('casco sport bell, 15000, 12, tarjeta');   // (con la tarjeta son las cuotas)
    await q.toca(elDe(q, /^2️⃣/));
    assert.deepStrictEqual(quedo(q), ['VR_CONF', 1, '15000', '12, tarjeta']);
  }],
  ['desde la ficha, "15000,12, cuotas": cada botón dice qué es el 12, y no se pierde', async () => {
    const sin = 'cuotas sin interes';
    for (const [t, botones, ...eligen] of [
      ['15000,12, cuotas', ['$15.000,12', '$15.000 (el sugerido, 12 cuotas)'], [/,12$/, '15000.12', 'cuotas'], [/sugerido/, '15000', '12, cuotas']],
      [`14000,12, ${sin}`, ['$14.000,12', '$14.000 (12 cuotas)', '$15.000 (el sugerido, 12 cuotas)'], [/,12$/, '14000.12', sin], [/^\$14\.000 /, '14000', `12, ${sin}`], [/sugerido/, '15000', `12, ${sin}`]],
      ['15.000,18, sin interes, visa', ['$15.000,18', '$15.000 (el sugerido, 18 cuotas)'], [/sugerido/, '15000', '18, sin interes, visa']],
      ['15.000,50, tarjeta', ['$15.000,50', '$15.000 (el sugerido)'], [/sugerido/, '15000', 'tarjeta']],
    ]) for (const [boton, precio, forma] of eligen) {
      const q = await ficha(t);
      assert.deepStrictEqual(opciones(q), botones, t);
      await q.toca(elDe(q, boton));
      assert.deepStrictEqual(quedo(q), ['VRAP_CONF', undefined, precio, forma], t);
    }
    const u = persona('operador'), q = como(u);   // (sin precio sugerido)
    await sim.planilla({ STOCK: [acc({ precio_max: '' })], USUARIOS: [u] });
    await q.toca('vrap_A01');
    await q.dice('Ana, 15000,12, cuotas');
    assert.deepStrictEqual(opciones(q), ['$15.000,12', '$15.000 (12 cuotas)']);
  }],
  ['"14.000,50 efectivo" y "14000.50, efectivo": los centavos no se pierden', async () => {
    for (const t of ['14.000,50 efectivo', '14000,50 efectivo', '$14.000,50 efectivo', '14000.50, efectivo', '14.000.50, efectivo', '14000.50 efectivo', 'efectivo 14000.50', 'efectivo, 14000.5']) {
      const q = await ficha(t);
      assert.deepStrictEqual(opciones(q), ['$14.000,50', '$15.000 (el sugerido)'], t);
      await q.toca(elDe(q, /,50/));
      assert.deepStrictEqual(quedo(q), ['VRAP_CONF', undefined, '14000.5', 'efectivo'], t);
    }
    for (const t of ['14.000,50 efectivo', '14000.50, efectivo']) {
      const q = await venta(`casco sport bell, ${t}`);
      if (/No estoy seguro del monto/.test(q.texto())) await q.toca(elDe(q, /^1️⃣/));
      assert.deepStrictEqual([sesionDe(q.u).estado, Number(datosDe(q.u).precio), datosDe(q.u).forma_pago], ['VR_CONF', 14000.5, 'efectivo'], t);
      const f = await factura(`3${t}`);
      if (/No estoy seguro del monto/.test(f.texto())) await f.toca(elDe(f, /^1️⃣/));
      assert.deepStrictEqual([sesionDe(f.u).estado, Number(datosDe(f.u).precio), datosDe(f.u).forma_pago], ['VENTA_CONF', 314000.5, 'efectivo'], t);
    }
    assert.deepStrictEqual(quedo(await ficha('15.000,12 cuotas')), ['VRAP_CONF', undefined, '15000', '12 cuotas']);   // (pegado a las cuotas, son las cuotas)
    assert.match((await ficha('150,50 efectivo')).texto(), /^⚡|^❓|^🤔/);
  }],
  ['la pista del precio de la venta con factura dice los centavos, al abrirla y al editarla', async () => {
    const q = await abrir('vender_B01');
    assert.ok(q.texto().includes('(sugerido: $300.000,50)'));
    await q.dice(`${FACTURA}300000, Efectivo`);
    await q.toca('venta_edit');
    assert.ok(q.texto().includes('(sugerido: $300.000,50)'));
  }],
]);
