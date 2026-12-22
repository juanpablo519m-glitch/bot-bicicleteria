'use strict';
// lib/texto-dicho.js: que dice una frase escrita a mano (cerrar, lo que cambia el sentido, los numeros como se hablan). Todo inventado.
const { sim, assert } = require('./ayudas');
const { cierra, cierraSola, dudaDe, dudaDeCampos, numeroDe, importeDicho, importesEn, milesConPunto, cantidadAdelante, cantidadDudosa, cuantasSinDecir, cantidadSuelta, soloCantidad, cuantosSon, sinSon, empiezaConPlata, empiezaConMedida, otraCantidad, serieEscrita } = require('../lib/texto-dicho');

const TODAS = ['devolucion', 'taller', 'cambio', 'sena', 'prestamo', 'regalo', 'anular', 'yaHecha', 'pregunta', 'condicional', 'futuro', 'correccion', 'negacion'];
const clave = (t, claves = TODAS) => (dudaDe(t, claves) || {}).clave;

sim.correr([
  ['un número en cifras o en letras; lo demás no es un número', () => {
    assert.deepStrictEqual(['3', 'doce', 'Doce', 'cero', 'trece bicis', 'x', ''].map(numeroDe), [3, 12, 12, 0, undefined, undefined, undefined]);
  }],
  ['pide cerrar: "no", "cancelar..." y "pará" con su tilde; "para Juan" y un nombre no', () => {
    for (const t of ['no', 'NO.', 'No, no', 'cancelar', 'cancelá todo', '/cancelar', 'cancelalo', 'me equivoqué de bici', 'pará', 'no, pará un poco', 'para', 'dejalo así', 'volver al menú', 'Salir!', 'olvidate', 'nada', 'mejor no']) assert.ok(cierra(t), t);
    for (const t of ['para Juan, Casco, 15000, efectivo', 'Noelia, Casco, 1, efectivo', 'Cancelas Norte SRL', 'no tiene remito', 'paráguas', 'Factura 12', 'nadales', 'me equivoqué, son 280000', 'me equivoqué, son 280', 'me equivoqué son 280000', 'Cancela María, casco sport, 45000, efectivo']) assert.ok(!cierra(t), t);
  }],
  ['cerrar con eso solo: lo que sigue a "cancelado" o "canceló" puede ser un motivo', () => {
    for (const t of ['no', 'cancelar', 'Cancelá!', 'cancelalo', 'cancelar todo', 'cancelar el rechazo', 'pará un poco', 'volver']) assert.ok(cierraSola(t), t);
    for (const t of ['cancelado por el proveedor', 'canceló el proveedor', 'me equivoqué', 'cancelar porque no vino']) assert.ok(!cierraSola(t), t);
  }],
  ['un apellido o un producto que se parece a una palabra de duda no es una duda', () => {
    for (const t of ['Borrelli', 'Borrego', 'Borras', 'Cancelliere', 'Cancellieri', 'Regalini', 'saca bielas', 'extractor quita piñón', 'sacapiñon', 'saca cadena', 'cámara a prueba de pinchaduras', 'kit parche de camara', 'kit de parches']) assert.strictEqual(dudaDe(t, TODAS), null, t);
    const casos = [['borrá eso', 'anular'], ['borrar', 'anular'], ['lo borraron', 'anular'], ['cancelo la', 'anular'], ['canceló', 'anular'], ['cancelada', 'anular'], ['cancelaron', 'anular'], ['se lo regalé', 'regalo'], ['de regalo', 'regalo'], ['regalada', 'regalo'],
      ['se la llevó a prueba', 'prestamo'], ['saca la bici', 'anular'], ['quitale una', 'anular'], ['parche de la rueda', 'taller'], ['parche a la Mojave', 'taller']];
    for (const [t, c] of casos) assert.strictEqual(clave(t), c, t);
  }],
  ['en el campo del nombre no cuentan anular, regalo ni taller, salvo que empiece pidiendo borrar', () => {
    const en = (partes, claves = TODAS) => (dudaDeCampos(partes, claves, i => i === 0) || {}).clave;
    for (const n of ['Pedro Regalado', 'Juan del taller', 'Juan Cancela', 'Ana Saca']) assert.strictEqual(en([n, 'Casco', '15000']), undefined, n);
    assert.strictEqual(en(['Ana', 'Casco regalado', '15000']), 'regalo');
    assert.strictEqual(en(['anular Juan Perez', 'Casco']), 'anular');
    assert.strictEqual(en(['anular Juan Perez', 'Casco'], ['negacion']), undefined);
    assert.strictEqual(en(['Juan no la llevó', 'efectivo']), 'negacion');
    assert.strictEqual(en(['Ana', 'sena', '5000']), 'sena');
    assert.strictEqual(en(['regalado']), 'regalo');   // (con un solo campo no se sabe si es el nombre)
  }],
  ['cada cosa que cambia el sentido, con su palabra tal cual', () => {
    const casos = [['Ana devolvió el casco', 'devolucion'], ['Ana, service de la Mojave', 'taller'], ['Ana, casco por otro', 'cambio'], ['Ana, Casco, 5000 de seña', 'sena'], ['Ana, casco, a prueba', 'prestamo'],
      ['Ana, casco, regalado', 'regalo'], ['anulá la venta', 'anular'], ['ya la vendió Beto', 'yaHecha'], ['Ana, ¿cuánto sale?', 'pregunta'], ['capaz la lleva', 'condicional'], ['Ana, mañana paga', 'futuro'],
      ['dos digo tres', 'correccion'], ['Ana, no pagó', 'negacion']];
    for (const [t, c] of casos) assert.strictEqual(clave(t), c, t);
    assert.deepStrictEqual(dudaDe('Ana, Mañana paga', ['futuro']), { clave: 'futuro', palabra: 'Mañana' });
    assert.deepStrictEqual(dudaDe('Ana, seña, 5000', ['sena']), { clave: 'sena', palabra: 'seña' });
    assert.deepStrictEqual(dudaDe('Ana, señó la bici', ['sena']), { clave: 'sena', palabra: 'señó' });
  }],
  ['solo mira las claves que le piden, y gana la más precisa', () => {
    assert.strictEqual(clave('Ana, mañana paga', ['negacion']), undefined);
    assert.strictEqual(clave('Ana no devolvió'), 'devolucion');
    assert.strictEqual(clave('Ana no devolvió', ['negacion']), 'negacion');
  }],
  ['lo normal no es una duda: un apellido, "remito no 45", "no tiene remito"', () => {
    for (const t of ['Juan Sena, Casco Sport, 15000, efectivo', 'remito no 45', 'Factura No. 12', 'no tiene remito', 'no hay papel', 'Noelia, Simon']) assert.strictEqual(dudaDe(t, TODAS), null, t);
    assert.deepStrictEqual(dudaDe('remito no 45 y no llegó', TODAS), { clave: 'negacion', palabra: 'no' });
  }],
  ['los importes como se hablan, en cifras', () => {
    assert.deepStrictEqual(['280 mil', 'quince mil', '15 lucas', '$15k', 'una luca', '15000', 'efectivo'].map(importeDicho), ['280000', '15000', '15000', '15000', '1000', '15000', 'efectivo']);
  }],
  ['los importes de una frase: sin repetir, sin cuotas ni teléfonos, y la frase sin ellos', () => {
    assert.deepStrictEqual(importesEn('300000 no 280000'), { valores: [300000, 280000], resto: 'no' });
    assert.deepStrictEqual(importesEn('$ 15.000, efectivo, 15 mil'), { valores: [15000], resto: 'efectivo' });
    assert.deepStrictEqual(importesEn('tarjeta 3 cuotas, 1155550000'), { valores: [], resto: 'tarjeta 3 cuotas, 1155550000' });
    assert.deepStrictEqual(importesEn('efectivo , , 999 y 1000 y 100000000'), { valores: [1000, 100000000], resto: 'efectivo, 999 y  y' });
  }],
  ['"15,000" en su lugar es quince mil; los centavos y lo que no es un campo entero quedan igual', () => {
    assert.strictEqual(milesConPunto('Ana, Casco, 15,000, efectivo'), 'Ana, Casco, 15.000, efectivo');
    assert.strictEqual(milesConPunto('Ana, Casco, $1,250,000'), 'Ana, Casco, $1.250.000');
    assert.strictEqual(milesConPunto('15,000'), '15.000');
    assert.strictEqual(milesConPunto('Ana, Casco, 280000,12, efectivo'), 'Ana, Casco, 280000,12, efectivo');
    assert.strictEqual(milesConPunto('Ana, Casco, son 15,000, efectivo'), 'Ana, Casco, son 15.000, efectivo');
    assert.strictEqual(milesConPunto('Ana, son 2, Son  $ 1,250,000'), 'Ana, son 2, Son  $ 1.250.000');
    for (const igual of ['Ana, Casco, son 12.500,50', 'Ana, efectivo, son 3', 'Edison 5,000, Casco']) assert.strictEqual(milesConPunto(igual), igual);
  }],
  ['"son": en el precio se saca si es un importe; un número chico es una cantidad', () => {
    for (const [de, a] of [['son 12.500', '12.500'], ['Son  $ 12.500', '$ 12.500'], ['son 12 mil', '12 mil'], ['son 3k', '3k'], ['son 15000 cada uno', '15000 cada uno']]) assert.strictEqual(sinSon(de), a, de);
    for (const igual of ['son 2', 'son dos', 'son 3 de 15000', 'son 2 cascos', 'son varios', 'Edison 5000', '15000', 'son', '']) assert.strictEqual(sinSon(igual), igual);
    for (const [t, n] of [['son 2', 2], ['Son  dos', 2], ['son 3 de 15000', 3], ['son 2 cascos', 2], ['son 999', 999]]) assert.strictEqual(cuantosSon(t), n, t);
    for (const t of ['son 1', 'son un casco', 'son 1000', 'son 12.500', 'son 3 mil', 'son 3k', 'son 5 lucas', 'son 3 cuotas', 'son 6 pagos', 'son varios', 'efectivo son 2', 'Edison 5', 'sonia 5', '2', '']) assert.strictEqual(cuantosSon(t), null, t);
    assert.deepStrictEqual(importesEn('efectivo, son 14.000'), { valores: [14000], resto: 'efectivo' });
    assert.deepStrictEqual(importesEn('efectivo, son 2'), { valores: [], resto: 'efectivo, son 2' });
    for (const [t, v] of [['14000.50', 14000.5], ['14.000.5', 14000.5], ['1.5 mil', 1500], ['14.55 mil', 14550]]) assert.deepStrictEqual(importesEn(`${t}, efectivo`), { valores: [v], resto: 'efectivo' }, t);   // (los centavos con punto)
    assert.deepStrictEqual(importesEn('4555.123'), { valores: [4555], resto: '.123' });   // (tres cifras no son centavos)
    assert.deepStrictEqual(importesEn('Edison 14000'), { valores: [14000], resto: 'Edison' });
  }],
  ['empieza con plata, no con una cantidad', () => {
    for (const t of ['15 mil', 'son 15 mil', 'Quince lucas la luz', '$ 3 mil', '3k', '3 k', '3k bell', '1 luca']) assert.ok(empiezaConPlata(t), t);
    for (const t of ['15 cascos', '15 milagros', '2 K-Edge soporte', '2k-edge', '3 kits', '3kits', 'casco 15 mil', '15000', 'mil', '']) assert.ok(!empiezaConPlata(t), t);
  }],
  ['la cantidad pasa adelante, en cifras', () => {
    const casos = { 'Casco x 3': '3 Casco', 'Casco x3': '3 Casco', 'Casco 3 unidades': '3 Casco', 'Casco tres': '3 Casco', 'un par de cascos': '2 cascos', 'par de cascos': '2 cascos', 'media docena de cascos': '6 cascos',
      'una docena de cascos': '12 cascos', 'le llevé 3 cascos': '3 cascos', 'los 3 cascos': '3 cascos', 'los dos cascos': 'dos cascos', 'Casco Sport': 'Casco Sport', 'Los Cascos': 'Los Cascos', '2 Casco x 3': '2 Casco x 3', 'cubierta kenda 700 x 25': 'cubierta kenda 700 x 25', 'camara 700 x23': 'camara 700 x23', 'cubierta 26 x 2': 'cubierta 26 x 2', 'cassette 11 x 42': 'cassette 11 x 42', 'rayo 262 x 10': 'rayo 262 x 10',
      'cubierta 29x2.10 x 3': '3 cubierta 29x2.10', '700 x 25 cubierta x 3': '3 700 x 25 cubierta', 'cubierta 700 x 25 3 unidades': '3 cubierta 700 x 25', 'casco 12 unidades': '12 casco', 'camara R29 x 3': '3 camara R29', 'dos cascos x 3': 'dos cascos x 3', 'Casco uno': 'Casco uno' };
    for (const [de, a] of Object.entries(casos)) assert.strictEqual(cantidadAdelante(de), a, de);
  }],
  ['una cantidad que también puede ser una medida: { numero, base }', () => {
    const casos = { 'cadena x 116': [116, 'cadena'], 'cadena shimano ocho': [8, 'cadena shimano'], 'llanta 32 u': [32, 'llanta'], 'casco talle 18 u': [18, 'casco talle'], 'casco talle 56 x 3': [3, 'casco talle 56'], 'cubierta 700 x 25 x 3': [3, 'cubierta 700 x 25'],
      '700 25 cubierta': [700, '25 cubierta'], '10 x 26 x 2.10 cubierta': [10, '26 x 2.10 cubierta'],
      'camara 29 x 3': [3, 'camara 29'], 'pedales 9/16 x 2': [2, 'pedales 9/16'], 'cassette 11/42 x5': [5, 'cassette 11/42'], 'cubierta 26 x 2': [2, 'cubierta 26'] };   // (hasta 5 puede ser la cantidad)
    for (const [t, [numero, base]] of Object.entries(casos)) assert.deepStrictEqual(cantidadDudosa(t), { numero, base }, t);
    for (const t of ['casco x 3', 'casco x 5', 'casco 3 u', 'casco 12 unidades', '12 cascos', '12 cubiertas 700 x 25', '12 700 x 25 cubierta', '2 26 camara', 'doce cascos', 'una docena de cascos', 'cubierta 700 x 25', 'cassette 11 x 42', 'rayo 262 x 10', 'camara 26 x 6', 'camara 29 x 1', '700 x 25 cubierta', '3 x 26 x 2.10 cubierta', 'casco', 'casco talle M x 3', '12 cascos x 3']) assert.strictEqual(cantidadDudosa(t), null, t);
    assert.deepStrictEqual(['700 x 25 cubierta', '11x42 cassette', '2 x 26 camara', '12 cascos', 'casco'].map(empiezaConMedida), [true, true, false, false, false]);
  }],
  ['cuántas son, si no se dijo: el número suelto que puede ser la cantidad, o ninguno; null si dice que es una', () => {
    const casos = { 'camara 29x3': [3, 'camara 29'], 'camara 29 por 3': [3, 'camara 29'], 'camara 29 (3)': [3, 'camara 29'], 'camara (3 unidades)': [3, 'camara'], 'camara 29 x 3 roja': [3, 'camara 29 roja'], 'camara 29*2': [2, 'camara 29'],
      'camara 2 o 3': [3, 'camara 2 o'], '(4) camara': [4, 'camara'] };
    for (const [t, [numero, base]] of Object.entries(casos)) assert.deepStrictEqual(cuantasSinDecir(t), { numero, base }, t);
    for (const t of ['camara', 'camara 29', 'cubierta 29x2.10', 'Mojave 2.0', 'pedales 3/4', 'cassette B3', 'cubierta 700x25', 'camara 29x6', '3']) assert.deepStrictEqual(cuantasSinDecir(t), { base: t }, t);
    for (const t of ['camara 29 x 1', 'camara 29 1 unidad']) assert.strictEqual(cuantasSinDecir(t), null, t);
    // (22/12/2026) el numero de un talle, un rodado o "de 2 colores" no son unidades; el que viene despues, si
    for (const t of ['casco talle 5', 'casco talles 5', 'casco de 2 colores', 'kit de 3', 'cuadro nro. 4', 'cuadro n° 4', 'cuadro numero 4', 'bici rodado 5', 'TALLE 4']) assert.deepStrictEqual(cuantasSinDecir(t), { base: t }, t);
    assert.deepStrictEqual(cuantasSinDecir('casco talle 5 x 3'), { numero: 3, base: 'casco talle 5' });
    assert.deepStrictEqual(cuantasSinDecir('casco 3 talle 5'), { numero: 3, base: 'casco talle 5' });
  }],
  ['un número de 2 a 5 al final, solo o pegado a una medida, puede ser la cantidad; el de un talle o "de 3", no', () => {
    for (const [t, numero, base] of [['casco sport 2', 2, 'casco sport'], ['camara 29x3', 3, 'camara 29'], ['camara 29 5', 5, 'camara 29'], ['pedal 9/16X4', 4, 'pedal 9/16']]) assert.deepStrictEqual(cantidadSuelta(t), { numero, base }, t);
    for (const t of ['casco sport', 'casco sport 1', 'casco sport 6', 'casco 25', 'camara 29x25', 'camara 29x6', 'casco 2 rojo', 'casco talle 3', 'kit de 3', 'rodado 5', 'Mojave 2.0', '2', '']) assert.strictEqual(cantidadSuelta(t), null, t);
  }],
  ['un texto que es solo una cantidad', () => {
    for (const [t, n] of [['2', 2], ['x 3', 3], ['X3', 3], ['dos', 2], ['x dos', 2], ['3 unidades', 3], ['1 unidad', 1], ['4u', 4], ['una', 1], ['15', 15]]) assert.strictEqual(soloCantidad(t), n, t);
    for (const t of ['', 'tarjeta', '3 cuotas', 'casco 2', '2 cascos', '15.000', '2 unidades rojas', 'A12']) assert.strictEqual(soloCantidad(t), null, t);
  }],
  ['"pendiente", "s/n", "-" y vacío no son un número de serie', () => {
    for (const t of ['pendiente', ' Pendiente ', 's/n', 'S / N', 'n/a', '-', '--', '...', 'sin número', 'sin serie todavía', 'no tiene', 'a confirmar']) assert.strictEqual(serieEscrita(t), '', t);
    assert.strictEqual(serieEscrita(''), '');
    assert.deepStrictEqual([' WTU-12 ', 45, 'NO-12'].map(serieEscrita), ['WTU-12', '45', 'NO-12']);
  }],
  ['después de una cantidad, "o cinco", "a 3" es otra; "a cadena" no', () => {
    for (const t of ['o cinco camaras', 'a 3 cascos', 'u ocho luces']) assert.ok(otraCantidad(t), t);
    for (const t of ['a cadena', 'camaras', 'o cinco']) assert.ok(!otraCantidad(t), t);
  }],
]);
