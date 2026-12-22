'use strict';
// lib/factura-texto.js, lo que dejaba escapar la mutacion (Stryker, 22/12/2026): los renglones que no son un producto, la cantidad en letras, la coma de los centavos o el rodado,
// la pieza escrita adelante, la marca sin modelo con muchas unidades y la lista de una sola coma. Todo inventado.
// Correr desde bot-node:  node tests/correr.js factura-texto-vivos
const { sim, assert } = require('./ayudas');
const { leerRenglon, recibirLista } = require('../lib/factura-texto');

const SIN_CANTIDAD = 'no entendí la cantidad: va un número entero, sin coma (ej: 3)';
const lee = linea => { const { producto: p, ilegible = '', raro = '' } = leerRenglon(linea); return [p ? [p.cantidad, p.precio_unitario, p.rodado] : null, ilegible, raro]; };
/** Lo que se le contesta a quien carga la lista: cada llamada a decir y a guardar. */
const cargar = async texto => {
  const dicho = [], guardado = [];
  await recibirLista(texto, { decir: async (t, b) => { dicho.push([t, b]); }, guardar: async (estado, datos) => { guardado.push([estado, datos]); } });
  return { dicho, guardado };
};

sim.correr([
  ['un renglon de totales, impuestos o envio no es un producto: se dice, en singular y en plural', () => {
    for (const palabra of ['subtotal', 'sub total', 'subtotales', 'total', 'totales', 'iva', 'i.v.a', 'descuento', 'descuentos', 'dto', 'dtos', 'bonificación', 'bonificaciones', 'bonificacion',
      'percepción', 'percepciones', 'recargo', 'recargos', 'redondeo', 'redondeos', 'neto', 'netos', 'gravado', 'gravados', 'importe', 'importes', 'seña', 'señas', 'flete', 'fletes',
      'envío', 'envíos', 'envio', 'envios']) {
      assert.deepStrictEqual(lee(`${palabra}, Fox, 2, 9000`), [null, `${palabra} no es un producto: sacá ese renglón (si es la marca, poné el tipo adelante)`, ''], palabra);
    }
    assert.strictEqual(leerRenglon('Totalmente, Fox, 2, 9000').producto?.marca, 'Totalmente', 'una marca que arranca igual si es un producto');
  }],
  ['una cantidad escrita en letras o con una x, pegada o separada, no es una descripcion: se pide en cifras', () => {
    for (const cantidad of ['x10', 'x 12', 'X3', 'x3u', 'x3 u', 'x3 un', 'una', 'uno', 'un', 'dos', 'tres', 'veinte', 'media docena', 'una docena', 'dos docenas', 'una caja', 'tres cajas', 'dos pares',
      'un par', 'cinco unidades', 'diez u', 'dos  cajas', 'una caja.', 'x2 cajas']) {
      assert.deepStrictEqual(lee(`accesorio, Bell, Casco, ${cantidad}, 9000`), [null, SIN_CANTIDAD, ''], cantidad);
    }
  }],
  ['"15000,26 " con un espacio de mas al final sigue siendo dudoso (centavos o rodado) y "150000 ,26" en una bici es el rodado: los espacios de adentro y del final no cuentan', () => {
    assert.deepStrictEqual(lee('accesorio, Kenda, Cubierta, 2, 15000,26 ')[1], 'no sé si 26 son los centavos o el rodado: con un espacio adelante (15000, 26) es el rodado; con una coma al final (15000,26,) son centavos');
    assert.deepStrictEqual(lee('accesorio, Kenda, Cubierta, 2, 15000,26')[1], 'no sé si 26 son los centavos o el rodado: con un espacio adelante (15000, 26) es el rodado; con una coma al final (15000,26,) son centavos');
    assert.deepStrictEqual(lee('bicicleta,Raleigh,Scout,2,150000 ,26'), [[2, '150000', '26'], '', '']);
    assert.deepStrictEqual(lee('bicicleta,Raleigh,Scout,2,150000,26'), [[2, '150000', '26'], '', '']);
  }],
  ['una pieza escrita en la descripcion, no adelante, no se toma por el tipo que falta', () => {
    assert.match(lee('Kenda, Uno, Cadena, 2, 15000')[1], /^no conozco el tipo «Kenda»/);
    assert.match(lee('Kenda, Cubierta, 2, 15000')[1], /^no conozco el tipo «Cubierta»/);
    assert.match(lee('Cubierta, Kenda, 2, 15000')[1], /^no conozco el tipo «Cubierta»/);
  }],
  ['una marca sin modelo con muchas unidades pregunta por la marca sola, sin espacios de mas', () => {
    assert.strictEqual(lee('bicicleta, Raleigh, , 600, 9000')[2], 'falta el modelo; ¿600 unidades de Raleigh?');
    assert.strictEqual(lee('bicicleta, , Scout, 600, 9000')[2], '¿600 unidades de Scout?');
    assert.strictEqual(lee('bicicleta, Raleigh, Scout, 600, 9000')[2], '¿600 unidades de Raleigh Scout?');
  }],
  ['una lista donde ningun renglon llega a tres datos no se lee; con uno de tres datos se pregunta cual falta', async () => {
    const sola = await cargar('accesorio, Bell\nhola, que tal');
    assert.deepStrictEqual(sola.guardado, []);
    assert.strictEqual(sola.dicho.length, 1);
    assert.match(sola.dicho[0][0], /^❌ No pude leer los productos\./);
    const tres = await cargar('accesorio, Bell, Casco');
    assert.deepStrictEqual(tres.guardado, [['FACT_PROV_DUDA', { productos: [{ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 1, precio_unitario: '0', rodado: '' }] }]]);
    assert.match(tres.dicho[0][0], /^❓ <b>Hay 1 renglón\(es\) que no me cierran:<\/b>\n\n• accesorio, Bell, Casco\n {3}👉 no tiene precio: lo leí como 1 u\. x \$0/);
    const mezcla = await cargar('accesorio, Bell\naccesorio, Bell, Casco');   // (con uno que no se entiende: se corrige, no se da por bueno)
    assert.deepStrictEqual(mezcla.guardado, [['FACT_PROV_TEXT', {}]]);
    assert.match(mezcla.dicho[0][0], /^❌ <b>Hay 2 renglón\(es\)/);
  }],
]);
