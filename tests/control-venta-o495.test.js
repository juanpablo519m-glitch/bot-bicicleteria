'use strict';
// LO QUE QUEDABA DE LAS VENTAS ESCRITAS (23/12/2026, o495): con dos importes y un domicilio como "Pasaje del Taller 5", los botones de precio salen igual; en la ficha, los
// centavos pegados a "en efectivo" o "con tarjeta" no se pierden; y las reglas finas de los centavos y del domicilio que no tenian su prueba. Todo inventado.
const { sim, assert, cache, bici, cuadro, acc } = require('./ayudas');
const { controlar } = require('../lib/control-texto');
const { sinStock } = require('../lib/control-venta');

const poner = (stock = [bici(), acc()]) => { cache.stock = stock; return stock; };
const con = (estado, datos) => texto => controlar({ estado, datos, texto, stock: poner() });
const menu = con('VR_DATA', { tipo: 'accesorio' }), ficha = con('VRAP_DATA', { numero_serie: 'B01', precio: 300000 }), factura = con('VENTA_DATA', { numero_serie: 'B01' });
const botones = r => (r.opciones || []).map(o => o.boton);
const DOS = ['$300.000', '$280.000'], PRECIO = /¿Cuál es el precio\?/;

sim.correr([
  ['factura con dos importes: un domicilio con una palabra que en otro lado cambia el sentido no saca los botones de precio', () => {
    for (const calle of ['Calle 5', 'Pasaje del Taller 5', 'El Sábado 20', 'Pasaje No Me Olvides 3']) {
      for (const pago of ['300000 no 280000, efectivo', '300000 perdón 280000, efectivo']) {
        const t = `Ana, ${calle}, 20123456789, B, ${pago}`, r = factura(t);
        assert.match(r.decir, PRECIO, t);
        assert.deepStrictEqual(botones(r), DOS, t);
        assert.strictEqual(r.opciones[1].texto, `Ana, ${calle}, 20123456789, B, 280000, efectivo`);
      }
    }
  }],
  ['...pero una corrección o una pregunta en el domicilio, o algo raro en el nombre o el documento, se mira primero', () => {
    for (const antes of ['Ana, Calle 5 digo 7, 20123456789', 'Ana, Calle 5?, 20123456789', 'Ana no, Calle 5, 20123456789', 'Ana, Calle 5, 20123456789 anulado', 'anular Ana, Calle 5, 20123456789']) {
      const r = factura(`${antes}, B, 300000 no 280000, efectivo`);
      assert.match(r.decir, /^🤔 /, antes);
      assert.deepStrictEqual(botones(r).filter(b => b.startsWith('$')), [], antes);
    }
  }],
  ['dos importes y además una seña o algo que todavía no pasó: eso se pregunta primero, no se pierde al tocar el precio', () => {
    for (const r of [factura('Ana, Pasaje del Taller 5, 20123456789, B, 300000 no 280000 de seña, efectivo'), factura('Ana, Calle 1, 20123456789, B, 300000 no 280000 de seña, efectivo'), menu('Ana, Bell Casco Sport, 30000 no 28000, efectivo, seña')]) assert.match(r.decir, /Parece una seña/);
    assert.match(menu('Ana, Bell Casco Sport, 30000 no 28000, efectivo, mañana paga').decir, /todavía no pasó/);
  }],
  ['factura: un mail no se mira ("era@..." no es una corrección)', () => {
    assert.strictEqual(factura('Ana, Calle 5, 20123456789, B, 300000, efectivo, era@example.invalid').lectura, 'separado');
  }],
  ['ficha: los centavos pegados a la forma de pago van en el botón, con "en", "por" o "con" en el medio', () => {
    for (const t of ['son 14000,50 efectivo', 'son  $14000,50 efectivo', 'son  $14000,50, efectivo', '14.000,50 en efectivo', 'son 14000,50 por transferencia', '14000,50 en  efectivo']) {
      assert.deepStrictEqual(botones(ficha(`Ana, ${t}`)), ['$14.000,50', '$300.000 (el sugerido)'], t);
    }
    assert.ok(botones(ficha('Ana, 14000,50 con tarjeta')).includes('$14.000,50'));
  }],
  ['ficha: "15.000,12 en cuotas" siguen siendo las cuotas', () => {
    for (const t of ['15.000,12 cuotas', '15.000,12 en cuotas']) assert.ok(!botones(ficha(`Ana, ${t}`)).includes('$15.000,12'), t);
  }],
  ['ficha: un importe después de la forma de pago no se junta con lo que sigue a la coma', () => {
    assert.match(ficha('Ana, efectivo 14000,50').decir, /No entiendo «50»/);
  }],
  ['menú: donde va la descripción hay solo un importe, con "son" y los espacios que tenga', () => {
    for (const d of ['son  $2.5', 'son $15000', '$2.5', 'son 2.5', '1234']) assert.match(menu(`Ana, ${d}, 15000, efectivo`).decir, /dice solo «/, d);
  }],
  ['sin stock: lo que se le parece es de su clase (una bici, un cuadro o un accesorio)', () => {
    const otra = (de, o) => de({ numero_serie: 'X09', ...o }), nadie = { stock_actual: 0, estado_unidad: 'vendido' };
    for (const de of [bici, cuadro, acc]) {
      const vendida = de(nadie);
      poner([vendida, otra(de)]);
      assert.match(sinStock({ texto: 'x', lectura: '', elegida: {} }, vendida).decir, /A la venta se parecen:\n.*n\.º X09/, vendida.tipo);
    }
    const casco = acc(nadie);
    poner([casco, otra(bici, { marca: casco.marca, modelo: casco.modelo })]);
    assert.doesNotMatch(sinStock({ texto: 'x', lectura: '', elegida: {} }, casco).decir, /A la venta se parecen/);
  }],
]);
