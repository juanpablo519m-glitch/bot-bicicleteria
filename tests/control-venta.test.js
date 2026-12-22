'use strict';
// lib/control-venta.js: el importe, la forma de pago y la unidad de una venta escrita a mano; lo que no se sabe se pregunta con botones. Todo inventado.
const { sim, assert, cache, bici, acc } = require('./ayudas');
const { controlar } = require('../lib/control-texto');
const { formaConocida } = require('../lib/control-venta');

const STOCK = [bici(), bici({ marca: 'Trek', modelo: 'Marlin 5', numero_serie: 'B02', precio_max: 900000 }), bici({ marca: 'Trek', modelo: 'Marlin 7', numero_serie: 'B03', precio_max: 900000 }), acc(),
  acc({ marca: 'Kenda', modelo: 'Camara', numero_serie: 'A03', precio_max: 8000 }), acc({ marca: 'Kenda', modelo: 'Cinta', numero_serie: 'A04', precio_max: '' })];
const poner = (stock = STOCK) => { cache.stock = stock; return stock; };
const con = (estado, datos) => (texto, mas) => controlar({ estado, datos, texto, stock: poner(), ...mas });
const menu = con('VR_DATA', { tipo: 'accesorio' }), bicis = con('VR_DATA', { tipo: 'bicicleta' });
const ficha = con('VRAP_DATA', { numero_serie: 'B01', precio: 300000 }), sinPrecio = con('VRAP_DATA', { numero_serie: 'B01', precio: 0 });
const factura = con('VENTA_DATA', { numero_serie: 'B01' }), datos = con('FACT_DATA', {});
const botones = r => (r.opciones || []).map(o => o.boton);
const que = l => ({ serie: l.producto && l.producto.numero_serie, cantidad: l.cantidad });

sim.correr([
  ['las formas de pago que se conocen, sin una palabra de más', () => {
    for (const f of ['Efectivo', 'tarjeta 3 cuotas', 'mitad efectivo, mitad transferencia', 'Mercado Pago', 'débito', 'echeq a 30 días', 'cuenta DNI', 'ef', 'ef.', 'efec', 'efect', 'tarj', 'tarj. 3 cuotas', 'trans', 'transfer', 'deb', 'cred', 'fiado', 'cta cte', 'cta. cte.', 'cuenta corriente']) assert.ok(formaConocida(f), f);
    for (const f of ['', 'trueque', 'efectivo creo', 'mitad y mitad', 'tarjeta 90 cuotas', 'efectivo de Beto']) assert.ok(!formaConocida(f), f);
  }],
  ['una venta normal sigue de largo, con su unidad y su precio en cifras', () => {
    const r = menu('Ana, 2 Bell Casco Sport, 30 mil, efectivo');
    assert.deepStrictEqual([r.texto, r.lectura, que(r.leida)], ['Ana, 2 Bell Casco Sport, 30000, efectivo', 'separado', { serie: 'A01', cantidad: 2 }]);
    assert.strictEqual(menu('Ana, Bell Casco Sport x 3, 15000 cada uno, tarjeta 3 cuotas').texto, 'Ana, 3 Bell Casco Sport, 45000, tarjeta 3 cuotas');
    assert.strictEqual(menu('Ana, 2 Bell Casco Sport, gratisx c/u, efectivo').texto, 'Ana, 2 Bell Casco Sport, gratisx c/u, efectivo');
  }],
  ['los centavos, lo que falta y un precio que no es un precio los pregunta el formulario', () => {
    for (const t of ['Ana, Bell Casco Sport, 15000,50, efectivo', 'Ana, Bell Casco Sport, 15000', 'Ana, Bell Casco Sport, barato, efectivo']) assert.deepStrictEqual(menu(t), { texto: t });
  }],
  ['otro importe en la forma de pago: se pregunta cuál vale; el mismo se saca', () => {
    const r = bicis('Ana, Raleigh Mojave 2.0, 300000, efectivo 280 mil');
    assert.match(r.decir, /¿Cuál es el precio\?.*Hay otro importe en la forma de pago/s);
    assert.deepStrictEqual(botones(r), ['$300.000', '$280.000']);
    assert.strictEqual(bicis(r.opciones[1].texto, { elegida: r.opciones[1], lectura: 'separado' }).texto, 'Ana, Raleigh Mojave 2.0, 280000, efectivo');
    assert.strictEqual(bicis('Ana, Raleigh Mojave 2.0, 300000, efectivo 300000').texto, 'Ana, Raleigh Mojave 2.0, 300000, efectivo');
  }],
  ['un "300000 no 280000" pregunta cuál vale, si lo demás se entiende', () => {
    assert.deepStrictEqual(botones(bicis('Ana, Raleigh Mojave 2.0, 300000 no 280000, efectivo')), ['$300.000', '$280.000']);
    for (const t of ['Ana, Raleigh Mojave 2.0, 300000, no pagó', 'Ana, no lleva la Mojave, 300000 no 280000, efectivo', 'Ana, Raleigh Mojave 2.0, 300000 no 280000, trueque']) assert.match(bicis(t).decir, /^🤔 /, t);
    const r = factura('Ana, Calle 1, 12345678, B, 300000 perdón 280000, efectivo');
    assert.deepStrictEqual(r.opciones.map(o => o.texto), ['Ana, Calle 1, 12345678, B, 300000, efectivo', 'Ana, Calle 1, 12345678, B, 280000, efectivo']);
  }],
  ['una forma de pago desconocida o vacía se pregunta; "como la escribí" la deja', () => {
    const r = menu('Ana, Bell Casco Sport, 15000, trueque');
    assert.match(r.decir, /¿Cómo pagó\?.*No conozco «trueque»/s);
    assert.deepStrictEqual(botones(r), ['💵 Efectivo', '🏦 Transferencia', '💳 Tarjeta', '📱 Mercado Pago', '✍️ Dejarla como la escribí']);
    assert.strictEqual(menu(r.opciones[4].texto, { elegida: r.opciones[4] }).texto, 'Ana, Bell Casco Sport, 15000, trueque');
    const vacia = menu('Ana, Bell Casco Sport, 15000, 15000');
    assert.match(vacia.decir, /Falta la forma de pago\./);
    assert.strictEqual(vacia.opciones.length, 4);
  }],
  ['un precio dicho en miles se pregunta; elegido, no se vuelve a preguntar', () => {
    const r = menu('Ana, Bell Casco Sport, 15, efectivo');
    assert.match(r.decir, /\$15 no se parece al precio de lista de Bell Casco Sport \(\$15\.000\)/);
    assert.deepStrictEqual(botones(r), ['$15', '$15.000']);
    assert.deepStrictEqual(botones(menu('Ana, Bell Casco Sport, 14, efectivo')), ['$14', '$14.000', '$15.000 (el de lista)']);
    assert.strictEqual(menu(r.opciones[0].texto, { elegida: r.opciones[0] }).texto, 'Ana, Bell Casco Sport, 15, efectivo');
    assert.strictEqual(menu('Ana, Kenda Cinta, 15, efectivo').texto, 'Ana, Kenda Cinta, 15, efectivo');   // (sin precio de lista no hay con que comparar)
  }],
  ['la unidad que no calza se elige; "ninguna" no baja stock', () => {
    const r = bicis('Ana, Raleigh Mojave 2.0 talle 19, 300000, efectivo');
    assert.match(r.decir, /¿Cuál se lleva\?.*no calza justo/s);
    assert.deepStrictEqual(botones(r).length, 2);
    assert.match(botones(r)[0], /^Raleigh Mojave 2\.0 · Talle .* · n\.º B01$/);
    assert.deepStrictEqual(que(bicis(r.opciones[0].texto, { elegida: r.opciones[0] }).leida), { serie: 'B01', cantidad: 1 });
    assert.deepStrictEqual(que(bicis(r.opciones[1].texto, { elegida: r.opciones[1] }).leida), { serie: null, cantidad: 1 });
    const dos = menu('Ana, 2 Kenda Camara Roja, 16000, efectivo', { elegida: { serie: '' } });
    assert.deepStrictEqual(que(dos.leida), { serie: null, cantidad: 2 });
  }],
  ['varias que calzan se eligen (hasta 8, y se dice si hay más); una elegida que ya no está se vuelve a preguntar', () => {
    const muchas = n => poner(Array.from({ length: n }, (_, i) => bici({ numero_serie: `M${i}` })));
    const leer = (n, elegida) => controlar({ estado: 'VR_DATA', datos: { tipo: 'bicicleta' }, texto: 'Ana, Raleigh Mojave 2.0, 300000, efectivo', stock: muchas(n), elegida });
    assert.match(leer(2).decir, /hay 2 que calzan\.\nTocá/);
    assert.match(leer(9).decir, /hay 9 que calzan\. Te muestro 8: si no está, escribí el número de serie\./);
    assert.strictEqual(leer(9).opciones.length, 9);
    assert.strictEqual(leer(2, { serie: 'M9' }).opciones.length, 3);
  }],
  ['"cuatro o cinco" no es una cantidad: se dice', () => {
    for (const t of ['cuatro o cinco Bell Casco Sport', '2 a 3 Bell Casco Sport']) assert.ok(menu(`Ana, ${t}, 15000, efectivo`).decir.startsWith(`🤔 No entiendo la cantidad de «${t}». <b>No guardé nada.</b>`), t);
  }],
  ['"8000 cada una" sin decir cuántas: se pregunta, con el número que haya y con 1', () => {
    const tocar = o => menu(o.texto, { elegida: o, lectura: o.lectura });
    for (const d of ['Kenda Camara 29x3', 'Kenda Camara 29 por 3', 'Kenda Camara 29 (3)']) for (const cada of ['cada una', 'cada uno', 'c/u', 'por unidad', 'la unidad']) {
      const r = menu(`Ana, ${d}, 8000 ${cada}, efectivo`);
      assert.match(r.decir, /^❓ <b>¿Cuántas son\?<\/b>/, d);
      assert.deepStrictEqual(r.opciones.map(o => [o.boton, o.texto]), [['3 unidades', 'Ana, 3 Kenda Camara 29, 24000, efectivo'], ['1 (el 3 es una medida)', `Ana, ${d}, 8000, efectivo`]], d);
    }
    const r = menu('Ana, Kenda Camara <Roja>, 8000 cada una, efectivo');
    assert.strictEqual(r.decir, '❓ <b>¿Cuántas son?</b>\n\nEscribiste «8000 cada una» y no dice cuántas. Si es una sola, tocá 1; si son más, escribí los datos de nuevo con la cantidad adelante (ej: <code>2 Kenda Camara &lt;Roja&gt;</code>).');
    assert.deepStrictEqual(r.opciones.map(o => [o.boton, o.texto]), [['1 unidad', 'Ana, Kenda Camara <Roja>, 8000, efectivo']]);
    assert.deepStrictEqual(que(tocar(menu('Ana, Kenda Camara Roja, 8000 cada una, efectivo').opciones[0]).leida), { serie: 'A03', cantidad: 1 });
    for (const [d, precio] of [['2 Kenda Camara Roja', 16000], ['1 Kenda Camara Roja', 8000], ['una Kenda Camara Roja', 8000], ['Kenda Camara Roja x 1', 8000], ['Kenda Camara Roja x 3', 24000], ['Kenda Camara Roja 2 unidades', 16000]]) {
      const x = menu(`Ana, ${d}, 8000 c/u, efectivo`);
      assert.ok(x.leida && x.texto.endsWith(`, ${precio}, efectivo`), `${d}: ${x.decir || x.texto}`);
    }
    assert.ok(!/¿Cuántas son/.test(menu('Ana, Kenda Camara 29 x 1, 8000 c/u, efectivo').decir));
    assert.ok(menu('Ana, Kenda Camara Roja, 8000, efectivo').leida);   // (sin "cada una" sigue de largo)
    assert.deepStrictEqual(menu('Ana, Kenda Camara Roja, barato cada una, efectivo'), { texto: 'Ana, Kenda Camara Roja, barato cada una, efectivo' });
  }],
  ['una cantidad que puede ser una medida se pregunta, y manda lo que tocó', () => {
    const r = menu('Ana, Kenda Camara x 8, 8000 cada una, efectivo');
    assert.match(r.decir, /^❓ <b>¿Cuántas son\?<\/b>\n\nEn «Kenda Camara x 8» el 8 puede ser la cantidad o una medida\./);
    assert.deepStrictEqual(botones(r), ['8 unidades', '1 (el 8 es una medida)']);
    assert.deepStrictEqual(r.opciones.map(o => o.texto), ['Ana, 8 Kenda Camara, 64000, efectivo', 'Ana, Kenda Camara x 8, 8000, efectivo']);
    const tocar = o => menu(o.texto, { elegida: o, lectura: o.lectura });
    assert.deepStrictEqual(que(tocar(r.opciones[0]).leida), { serie: 'A03', cantidad: 8 });
    const una = tocar(r.opciones[1]);                 // (el 8 no es de esa cámara: se confirma cuál es)
    assert.match(una.decir, /¿Cuál se lleva\?/);
    assert.deepStrictEqual(que(tocar(una.opciones[0]).leida), { serie: 'A03', cantidad: 1 });
    assert.deepStrictEqual(que(tocar(una.opciones[1]).leida), { serie: null, cantidad: 1 });
    const doce = menu('Ana, Kenda Camara x 12, 96000, efectivo');   // (12 también es un rodado: ya contestó, no se vuelve a preguntar)
    assert.deepStrictEqual(que(tocar(doce.opciones[0]).leida), { serie: 'A03', cantidad: 12 });
    const tres = menu('Ana, Kenda Camara 29 x 3, 8000 cada una, efectivo');   // (el 29 es la medida; el 3, no se sabe)
    assert.deepStrictEqual(tres.opciones.map(o => [o.boton, o.texto]), [['3 unidades', 'Ana, 3 Kenda Camara 29, 24000, efectivo'], ['1 (el 3 es una medida)', 'Ana, Kenda Camara 29 x 3, 8000, efectivo']]);
    assert.deepStrictEqual(menu('Ana, Kenda Camara x 8, barato, efectivo'), { texto: 'Ana, Kenda Camara x 8, barato, efectivo' });
  }],
  ['"300000 no 280000" también se pregunta con un nombre que se parece a una duda', () => {
    assert.deepStrictEqual(botones(bicis('Juan del taller, Raleigh Mojave 2.0, 300000 no 280000, efectivo')), ['$300.000', '$280.000']);
  }],
  ['un producto que no hay sigue (la vista dice que no baja stock)', () => {
    assert.deepStrictEqual(que(menu('Ana, Portaequipaje, 9000, efectivo').leida), { serie: null, cantidad: 1 });
  }],
  ['la venta desde la ficha: el precio es el sugerido; otro importe se pregunta', () => {
    assert.deepStrictEqual(ficha('Ana, efectivo'), { precio: 300000, texto: 'Ana, efectivo' });
    assert.deepStrictEqual(ficha('Ana'), { texto: 'Ana' });
    // (22/12/2026) una cantidad antes de la forma de pago se perdia adentro de ella; las cuotas y un importe no son una cantidad
    for (const t of ['Ana, 2, efectivo', 'Ana, 300000, 60 unidades, efectivo', 'Ana, 3', 'Ana, 3, , cuotas']) assert.match(ficha(t).noEntiendo || ficha(t).decir, /desde la ficha se vende una sola unidad/, t);
    for (const [t, forma] of [['Ana, 1, efectivo', '1, efectivo'], ['Ana, 12, cuotas', '12, cuotas'], ['Ana, 61, efectivo', '61, efectivo'], ['Ana, tarjeta, 3', 'tarjeta, 3'], ['Ana, tarjeta, 3, cuotas', 'tarjeta, 3, cuotas']]) {
      const r = ficha(t);
      assert.ok(!/una sola unidad/.test(r.decir || ''), t);
      if (!r.opciones) assert.strictEqual(r.texto, `Ana, ${forma}`, t);
    }
    assert.match(ficha('Ana, no pagó').decir, /Dice que no/);
    const r = ficha('Ana, 280000, efectivo');
    assert.deepStrictEqual(botones(r), ['$280.000', '$300.000 (el sugerido)']);
    assert.strictEqual(ficha(r.opciones[0].texto, { elegida: r.opciones[0] }).precio, 280000);
    assert.strictEqual(ficha('Ana, 300 mil, efectivo').precio, 300000);
    assert.strictEqual(sinPrecio('Ana, 280000, efectivo').precio, 280000);
    assert.deepStrictEqual(botones(sinPrecio('Ana, 280000, 290000, efectivo')), ['$280.000', '$290.000']);
    const f = sinPrecio('Ana, 280000, trueque');
    assert.deepStrictEqual([f.opciones[0].precio, f.opciones[0].texto], [280000, 'Ana, Efectivo']);
  }],
  ['la venta con factura: una normal queda igual, y lo que sobra o no se entiende se dice', () => {
    const t = 'Ana Perez, El Sábado 123, 12345678, B, 280000, efectivo, ana@example.invalid, 1155550000';
    assert.deepStrictEqual(factura(t), { texto: t, lectura: 'separado' });
    assert.strictEqual(factura('Ana, Calle 1, 12345678, B, 280 mil, efectivo').texto, 'Ana, Calle 1, 12345678, B, 280000, efectivo');
    assert.strictEqual(factura('Ana, Calle 1, 12345678, B, 280,000, efectivo 280000').texto, 'Ana, Calle 1, 12345678, B, 280000, efectivo, ');
    assert.match(factura(`${t}, algo más`).decir, /No entiendo qué es «algo más», que sobra al final/);
    assert.match(factura('Ana, Calle 1, 12345678 o 87654321, B, 280000, efectivo').decir, /No entiendo el DNI o CUIT «12345678 o 87654321»/);
    assert.match(factura('Ana, Calle 1 digo 2, 12345678, B, 280000, efectivo').decir, /corrección/);
    for (const mal of ['Ana, Calle 1, 12345678, B', 'Ana, Calle 1, 12345678, B, 280000,50, efectivo', 'Ana, Calle 1, 12345678, B, barata, efectivo']) assert.deepStrictEqual(factura(mal), { texto: mal });
  }],
  ['la venta con factura pregunta el precio y la forma de pago igual que la rápida', () => {
    const sin = factura('Perez, Ana, Calle 1, 12345678, B, 280000');   // (con la coma del nombre la cuenta de campos da, y falta la forma de pago)
    assert.match(sin.decir, /Falta la forma de pago\./);
    assert.strictEqual(sin.opciones[0].texto, 'Perez, Ana, Calle 1, 12345678, B, 280000, Efectivo, ');
    const r = factura('Ana, Calle 1, 12345678, B, 300000, efectivo 280000');
    assert.deepStrictEqual(botones(r), ['$300.000', '$280.000']);
    assert.strictEqual(factura(r.opciones[1].texto, { elegida: r.opciones[1], lectura: 'separado' }).texto, 'Ana, Calle 1, 12345678, B, 280000, efectivo, ');
    assert.strictEqual(botones(factura('Ana, Calle 1, 12345678, B, 300000, trueque')).length, 5);
    assert.strictEqual(factura('Ana, Calle 1, 12345678, B, 300000, mitad efectivo y trueque').opciones[0].texto, 'Ana, Calle 1, 12345678, B, 300000, Efectivo, ');
    assert.deepStrictEqual(botones(factura('Ana, Calle 1, 12345678, B, 300, efectivo')), ['$300', '$300.000']);
    assert.strictEqual(controlar({ estado: 'VENTA_DATA', datos: { numero_serie: 'X' }, texto: 'Ana, Calle 1, 12345678, B, 300, efectivo', stock: [] }).texto, 'Ana, Calle 1, 12345678, B, 300, efectivo');
  }],
  ['los datos de factura: el precio queda en cifras; lo que sobra, un documento raro o una pregunta se dicen', () => {
    assert.strictEqual(datos('Ana, Calle 1, 12345678, B, Mojave, 280 mil').texto, 'Ana, Calle 1, 12345678, B, Mojave, 280000');
    assert.match(datos('Ana, Calle 1, 12345678, B, Mojave, 280000, ana@example.invalid, 1155550000, x').decir, /sobra al final/);
    assert.strictEqual(datos('Ana, Calle 1, 12345678, B, Mojave, son 280 mil').texto, 'Ana, Calle 1, 12345678, B, Mojave, 280000');
    for (const t of ['son 2, 280000', '280000, son 2', '280000, ana@example.invalid, son 2']) assert.match(datos(`Ana, Calle 1, 12345678, B, Mojave, ${t}`).decir, /No entiendo «son 2»: si es la cantidad, va en la descripción/, t);
    assert.match(datos('Ana, ¿qué calle?,12345678, B, Mojave, 280000').decir, /pregunta/);
    assert.deepStrictEqual(datos('Ana'), { texto: 'Ana' });
  }],
]);
