'use strict';
// lib/control-venta.js: las reglas finas de lo que se escribe en una venta (22/12/2026): formas de pago, centavos, cuotas, cantidades corridas y datos para factura.
// Todo inventado.
const { sim, assert, cache, bici, acc } = require('./ayudas');
const { controlar } = require('../lib/control-texto');
const { formaConocida, sinStock } = require('../lib/control-venta');

const STOCK = [bici(), acc(), acc({ marca: 'Kenda', modelo: 'Cinta', numero_serie: 'A04', precio_max: '' }), acc({ marca: 'Shimano', modelo: '105', numero_serie: 'A05', precio_max: 90000 }),
  acc({ marca: 'Zefal', modelo: 'Parche', numero_serie: 'A06', precio_max: 5000 })];
const poner = (stock = STOCK) => { cache.stock = stock; return stock; };
const con = (estado, datos) => (texto, mas) => controlar({ estado, datos, texto, stock: poner(), ...mas });
const menu = con('VR_DATA', { tipo: 'accesorio' }), ficha = con('VRAP_DATA', { numero_serie: 'B01', precio: 300000 });
const factura = con('VENTA_DATA', { numero_serie: 'B01' }), datos = con('FACT_DATA', {});
const botones = r => (r.opciones || []).map(o => o.boton);
const decir = r => r.decir || '';
/** Ningun boton ofrece un precio. */
const sinPrecios = (r, que) => assert.ok(!botones(r).some(b => b.startsWith('$')), `${que}: ${botones(r)}`);
/** Una venta del menu con esa forma de pago (y lo que venga despues). */
const conForma = forma => menu(`Ana, Bell Casco Sport, 15000, ${forma}`);
/** El "no entiendo" de un numero que quedo suelto. */
const suelto = (r, cual) => assert.ok(decir(r).includes(`«${cual}»`), `${cual}: ${JSON.stringify(r)}`);
const sigue = (r, que) => assert.strictEqual(r.lectura, 'separado', `${que}: ${decir(r)}`);
const cuotasOUnidades = r => assert.match(decir(r), /¿Cuotas o unidades\?/);

sim.correr([
  ['cada forma de pago se conoce tambien escrita sola, abreviada o en singular', () => {
    for (const f of ['transf', 'transferencia', 'deposito', 'mercadopago', '1 cuota', 'master', 'dolar', 'tarjeta, son 1 cuota', 'echeq a 60 dias']) assert.ok(formaConocida(f), f);
  }],
  ['elegir Mercado Pago lo escribe', () => {
    const r = conForma('trueque');
    assert.strictEqual(r.opciones[3].texto, 'Ana, Bell Casco Sport, 15000, Mercado Pago');
  }],
  ['solo el precio pierde su "son": una calle que se llama asi queda como se escribio', () => {
    assert.strictEqual(factura('Ana, Son 1500, 12345678, B, son 300000, efectivo').texto, 'Ana, Son 1500, 12345678, B, 300000, efectivo');
  }],

  ['un solo importe y algo que cambia el sentido: no hay precio que elegir', () => {
    const r = menu('Ana, Bell Casco Sport, 15000, efectivo, no pagó');
    assert.match(decir(r), /^🤔 /);
    sinPrecios(r, 'no pago');
  }],
  ['dos importes con la correccion en el medio: los botones dejan solo la forma de pago, y se dice cuantos hay', () => {
    for (const t of ['efectivo, perdón eran 280000', 'efectivo, perdón, 280000']) {
      const r = menu(`Ana, Bell Casco Sport, 300000, ${t}`);
      assert.match(decir(r), /Escribiste 2 importes y no sé cuál vale\./, t);
      assert.deepStrictEqual(r.opciones.map(o => o.texto), ['Ana, Bell Casco Sport, 300000, efectivo', 'Ana, Bell Casco Sport, 280000, efectivo'], t);
    }
  }],

  ['"cada uno" es por la cantidad solo si el campo es el precio y nada mas', () => {
    assert.strictEqual(menu('Ana, 2 Bell Casco Sport, 15000c/u, efectivo').texto, 'Ana, 2 Bell Casco Sport, 30000, efectivo');
    for (const t of ['Ana, 2 Bell Casco Sport, 15000 cada uno en total, efectivo', 'Ana, 2 Bell Casco Sport, precio\n15000 cada uno, efectivo']) assert.deepStrictEqual(menu(t), { texto: t }, t);
  }],
  ['dicho en miles: justo la decima parte del de lista no se pregunta; la lista es por la cantidad', () => {
    sigue(menu('Ana, Zefal Parche, 500, efectivo'), 'la decima parte justa');
    const r = menu('Ana, 2 Bell Casco Sport, 999, efectivo');
    assert.match(decir(r), /\$999 no se parece al precio de lista de Bell Casco Sport \(\$30\.000\)/);
  }],
  ['el boton del precio deja escrito ese precio', () => {
    const r = menu('Ana, Bell Casco Sport, 15, efectivo');
    assert.strictEqual(r.opciones[1].texto, 'Ana, Bell Casco Sport, 15000, efectivo');
    const f = factura('Ana, Calle 1, 12345678, B, 300, efectivo');
    assert.deepStrictEqual(botones(f), ['$300', '$300.000']);
    assert.strictEqual(f.opciones[1].texto, 'Ana, Calle 1, 12345678, B, 300000, efectivo, ');
  }],
  ['en la factura, "dicho en miles" se compara con la unidad que se vende, no con otra', () => {
    const sinLista = con('VENTA_DATA', { numero_serie: 'A04' });
    sigue(sinLista('Ana, Calle 1, 12345678, B, 300, efectivo'), 'sin precio de lista');
  }],

  ['sin stock y nada parecido: se dice eso y como se sigue, sin mas', () => {
    poner([bici({ stock_actual: 0, estado_unidad: 'vendido' })]);
    const r = sinStock({ texto: 'x', lectura: 'separado', elegida: {} }, cache.stock[0]);
    assert.strictEqual(r.decir, '❌ Sin stock: <b>Raleigh Mojave 2.0</b> (B01) ya figura vendida o sin unidades. No registré ninguna venta.\n🔎 Talle 17 · Negro · R29 · n.º B01\n\nSi hay más, cargá la reposición y volvé a escribirla.');
  }],
  ['justo 8 que calzan: se muestran las 8, sin avisar que hay mas', () => {
    const ocho = Array.from({ length: 8 }, (_, i) => bici({ numero_serie: `M${i}` }));
    const r = controlar({ estado: 'VR_DATA', datos: { tipo: 'bicicleta' }, texto: 'Ana, Raleigh Mojave 2.0, 300000, efectivo', stock: poner(ocho) });
    assert.strictEqual(r.opciones.length, 9);
    assert.ok(!decir(r).includes('Te muestro'));
  }],

  ['donde va la descripcion no puede haber solo un importe, este escrito como este', () => {
    for (const d of ['15.000', 'son  15.000', '$ 15.000']) assert.match(decir(menu(`Ana, ${d}, 15000, efectivo`)), /dice solo «/, d);
  }],
  ['un numero que es el modelo de un producto ("105") no es "solo un numero": se pregunta cual', () => {
    const r = menu('Ana, 105, 90000, efectivo');
    assert.match(decir(r), /¿Cuál se lleva\?/);
    assert.match(botones(r)[0], /Shimano 105/);
  }],

  ['"x 3" o "3 unidades" antes de la tarjeta son una cantidad, no las cuotas', () => {
    for (const x of ['x 3', '3 unidades']) suelto(conForma(`${x}, tarjeta`), x);
  }],
  ['un numero despues de "1 cuota", "en 1 pago", "tarj", "cred" o "master" son las cuotas', () => {
    for (const f of ['1 cuota, 12', 'efectivo en 1 pago, 12', 'tarj, 12', 'cred, 12', 'master, 12']) sigue(conForma(f), f);
    sigue(conForma('dolar, 15'), 'dolar');
  }],
  ['dos cifras son centavos solo despues de un importe entero y limpio; si no, son una cantidad', () => {
    for (const antes of ['14000.50', '14000.5', '15', 'son 15000', '15000 pesos']) suelto(conForma(`${antes}, 30`), '30');
  }],
  ['dos palabras de pago y un numero siguen siendo una cantidad', () => {
    suelto(conForma('2 pesos efectivo'), '2 pesos efectivo');
  }],

  ['"cuotas o unidades": se pregunta con la tarjeta escrita entera o abreviada', () => {
    for (const f of ['tarjeta 2', 'tarj 2', 'cred 2', 'master 2']) cuotasOUnidades(conForma(f));
  }],
  ['"tarjeta x 2": la opcion de 2 unidades deja la tarjeta sin la x', () => {
    const r = conForma('tarjeta x 2');
    cuotasOUnidades(r);
    assert.strictEqual(r.opciones[1].texto, 'Ana, 2 Bell Casco Sport, 15000, tarjeta');
  }],
  ['si ya dice cuotas, pagos o interes, no se pregunta', () => {
    for (const f of ['tarjeta 1 cuota, 2', 'visa 1 pago, 2', 'tarjeta sin interes, 2']) sigue(conForma(f), f);
  }],
  ['una palabra de mas en otro renglon de la forma de pago no se pierde al preguntar', () => {
    assert.match(decir(conForma('paga\ntarjeta 2')), /¿Cómo pagó\?/);
  }],

  ['los centavos pegados a la forma de pago se separan, con o sin espacios, "$", "son" o millones', () => {
    for (const t of ['Ana,14000,50 efectivo', 'Ana, $ 14000,50 efectivo', 'Ana, 1.400.000,50 efectivo', 'Ana, son 14000,50 efectivo', 'Ana, son  14000,50 efectivo']) {
      const r = ficha(t);
      assert.match(decir(r), /¿Cuál es el precio\?/, t);
      assert.ok(r.opciones.every(o => !/50 efectivo/.test(o.texto)), `${t}: ${JSON.stringify(r.opciones)}`);
    }
    // Sin nombre, los centavos quedan sueltos y se pide escribirlo de nuevo (no se guarda nada). (Con "son" adelante pasaba lo mismo hasta el 23/12/2026: o478)
    suelto(ficha('15000,50 efectivo'), '50');
  }],
  ['lo que sigue a los centavos queda separado por una coma y un solo espacio', () => {
    assert.deepStrictEqual(menu('Ana, Bell Casco Sport, 14000,50  efectivo'), { texto: 'Ana, Bell Casco Sport, 14000,50, efectivo' });
  }],
  ['hasta 36 cuotas:"15000,36, visa" ofrece el entero con sus cuotas', () => {
    assert.ok(botones(ficha('Ana, 15000,36, visa')).includes('$15.000 (36 cuotas)'));
  }],
  ['desde la ficha, un precio distinto del sugerido se dice; un campo vacio no queda en lo escrito', () => {
    assert.match(decir(ficha('Ana, 280000, efectivo')), /Escribiste un importe distinto del precio sugerido\./);
    assert.strictEqual(ficha('Ana,, efectivo').texto, 'Ana, efectivo');
  }],

  ['un campo vacio en la venta del menu no corre los demas', () => {
    sigue(menu('Ana, Bell Casco Sport, , 15000, efectivo'), 'campo vacio');
  }],
  ['un numero grande en el nombre (un DNI) no corre el precio', () => {
    for (const p of ['1', '15']) assert.match(decir(menu(`Ana 40123456, Bell Casco Sport, ${p}, efectivo`)), new RegExp(`\\$${p} no se parece`), p);
  }],
  ['una palabra de pago en la descripcion ("Casco Naranja") no es la forma de pago', () => {
    const t = 'Ana, Casco Naranja, 15000, 2, trueque';
    assert.deepStrictEqual(menu(t), { texto: t });
    assert.match(decir(menu('Ana, Casco Naranja, 15000, trueque')), /¿Cómo pagó\?/);
    // Con los importes ya leidos, ese "2" no se toma como una cantidad por el "Naranja" de la descripcion: se pregunta como pago.
    assert.match(decir(menu(t, { lectura: 'separado' })), /¿Cómo pagó\?/);
  }],

  ['factura: los botones de otro importe salen aunque el nombre diga "taller"', () => {
    const r = factura('Juan del Taller, Calle 1, 12345678, B, 300000 perdón 280000, efectivo');
    assert.strictEqual(r.opciones && r.opciones.length, 2, decir(r));
  }],
  ['factura: si el domicilio trae una corrección, o el documento algo raro, no se ofrecen botones de precio', () => {
    for (const t of ['Ana, Calle 1 digo 5, 12345678, B, 300000 perdón 280000, efectivo', 'Ana, Calle 1, 12345678 anulado, B, 300000 perdón 280000, efectivo']) {
      const r = factura(t);
      assert.match(decir(r), /^🤔 /, t);
      sinPrecios(r, t);
    }
  }],
  ['factura: "sin cargo" en el precio o en el documento cambia el sentido', () => {
    assert.match(decir(factura('Ana, Calle 1, 12345678, B, 300000 sin cargo, efectivo')), /sin cargo/);
    const r = factura('Ana, Calle 1, 12345678 sin cargo, B, 300000, efectivo');
    assert.match(decir(r), /^🤔 /);
    assert.ok(!decir(r).includes('DNI o CUIT'), decir(r));
  }],
  ['una razon social que empieza con "Son Dos" no es una cantidad suelta', () => {
    sigue(factura('Son Dos SRL, Calle 1, 30-12345678-9, A, 300000, efectivo'), 'venta con factura');
    const t = 'Son Dos SRL, Calle 1, 30-12345678-9, A, Mojave, 300000';
    assert.strictEqual(datos(t).texto, t);
  }],
  ['factura: otro importe en la forma de pago se dice, y la forma de varias partes queda junta', () => {
    assert.match(decir(factura('Ana, Calle 1, 12345678, B, 300000, efectivo 280 mil')), /Hay otro importe en la forma de pago\./);
    assert.strictEqual(factura('Ana, Calle 1, 12345678, B, 300000, tarjeta, 300000, 3 cuotas').texto, 'Ana, Calle 1, 12345678, B, 300000, tarjeta  3 cuotas, ');
  }],
  ['el documento puede llevar su "DNI" pegado, con dos puntos o con espacios; con otra letra, no', () => {
    for (const doc of ['DNI: 12345678', 'DNI12345678', '20 12345678 9']) sigue(factura(`Ana, Calle 1, ${doc}, B, 300000, efectivo`), doc);
    suelto(factura('Ana, Calle 1, DNIx 12345678, B, 300000, efectivo'), 'DNIx 12345678');
  }],
  ['una coma de mas al final de los datos para factura no sobra', () => {
    const t = 'Ana, Calle 1, 12345678, B, Mojave, 300000, ana@example.invalid, 1155551234,';
    assert.deepStrictEqual(Object.keys(datos(t)), ['texto']);
  }],
]);
