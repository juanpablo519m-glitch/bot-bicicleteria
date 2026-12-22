'use strict';
// lib/importes.js (puras, sin red): indiceDni, lecturaDelMonto, dudaDeMonto, unirPrecio, conComa, limpiarPrecio y precioMostrado. El importe con coma decimal ("99,5", "1.250,50",
// "$ 99,5") no parte el campo cuando hace falta unirlo, NO se une cuando el numero suelto es otra cosa (cuotas, mail, telefono) y, si pueden ser las dos cosas, NO SE ADIVINA:
// se pregunta (dudaDeMonto). Correr desde bot-node:  node tests/importes.test.js
const assert = require('assert');
const { indiceDni, lecturaDelMonto, dudaDeMonto, unirPrecio, ubicarPago, soloElDato, telefonoEscrito, limpiarPrecio, precioValido, conComa, pesos, precioMostrado } = require('../lib/importes');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };
const campos = (s) => s.split(',').map(x => x.trim());
const VENTA = { formaDePago: true, restoMax: 3 };

t('indiceDni: un campo entero de 7 u 8 cifras o un CUIT con guiones (con espacios sueltos); si no hay, -1', () => {
  assert.strictEqual(indiceDni(campos('Ana, Calle 1, 12345678, B')), 2);
  assert.strictEqual(indiceDni(campos('Ana, Calle 1, 1234567, B')), 2);
  assert.strictEqual(indiceDni(campos('Ana, Calle 1, 20-12345678-9, B')), 2);
  assert.strictEqual(indiceDni(campos('Ana, Calle 1, 20 - 1234567 - 9, B')), 2);
  assert.strictEqual(indiceDni(campos('Perez, Ana, Calle 1, 12345678, B')), 3);
  for (const x of ['123456', '123456789', '20-12345678-90', '1-12345678-9', 'x12345678', '12345678x', 'Calle 12345678']) assert.strictEqual(indiceDni(['Ana', x]), -1, x);
  assert.strictEqual(indiceDni([]), -1);
});

t('datos de factura (sin forma de pago despues): el numero y 1 o 2 digitos sueltos se unen siempre, aunque sea el ultimo campo (no hay duda: ahi van el mail y el telefono)', () => {
  const u = (s, i) => unirPrecio(campos(s), i);
  assert.deepStrictEqual(u('a, b, 99, 5', 2), ['a', 'b', '99,5']);
  assert.deepStrictEqual(u('a, b, 99, 50, m@x.com, 1155550000', 2), ['a', 'b', '99,50', 'm@x.com', '1155550000']);
  assert.deepStrictEqual(u('a, b, 1.250, 50', 2), ['a', 'b', '1.250,50']);
  assert.deepStrictEqual(u('a, b, $ 99, 5', 2), ['a', 'b', '$ 99,5']);
  assert.deepStrictEqual(u('a, b, $99, 05', 2), ['a', 'b', '$99,05']);
  assert.deepStrictEqual(u('a, b, 280000, 12', 2), ['a', 'b', '280000,12']);
  assert.strictEqual(lecturaDelMonto(campos('a, b, 99, 5'), 2), 'junto');
  assert.strictEqual(dudaDeMonto(campos('a, b, 99, 5'), 2), null);
});

t('NO junta lo que no es un importe con su decimal (en el lugar del precio), con o sin forma de pago', () => {
  for (const o of [undefined, { formaDePago: true }, VENTA]) {
    const igual = (s, i) => { assert.deepStrictEqual(unirPrecio(campos(s), i, o), campos(s), s); assert.strictEqual(lecturaDelMonto(campos(s), i, o), 'separado', s); assert.strictEqual(dudaDeMonto(campos(s), i, o), null, s); };
    igual('a, b, 99, 123', 2);           // tres digitos no son decimales
    igual('a, b, 99, 5x', 2);            // ni lo que lleva letras
    igual('a, b, 99, x5', 2);
    igual('a, b, x99, 5', 2);            // el precio es un numero SOLO
    igual('a, b, 99x, 5', 2);
    igual('a, b, $, 5', 2);
    igual('a, b, 99, ', 2);              // sin nada despues
    igual('a, b, 99', 2);
    igual('a, b, , 5', 2);
    igual('a, b, 99, 5', 0);             // no es el lugar del precio
    igual('a, b, 99, 5', 5);             // un lugar que no existe
    igual('a, b, 99, 5', -1);
  }
  assert.deepStrictEqual(unirPrecio([], 0), []);
});

t('CON forma de pago despues (venta): si lo que sigue parece una forma de pago, PUEDE SER centavos o cuotas: es duda y no se adivina (con los dos importes posibles)', () => {
  for (const [s, junto, suelto, resto] of [
    ['a, b, 99, 5, Efectivo', '99,5', '99', '5'],
    ['a, b, 99, 5, 3 cuotas', '99,5', '99', '5'],
    ['a, b, 280000, 12, cuotas sin interes', '280000,12', '280000', '12'],           // el caso del revisor: $280000,12 o 12 cuotas
    ['a, b, 15000, 3, cuotas', '15000,3', '15000', '3'],
    ['a, b, 1.250, 50, Efectivo, m@x.com', '1.250,50', '1.250', '50'],
    ['a, b, $ 99, 5, Efectivo', '$ 99,5', '$ 99', '5'],
  ]) {
    for (const o of [{ formaDePago: true }, VENTA]) {
      assert.strictEqual(lecturaDelMonto(campos(s), 2, o), 'duda', s);
      assert.deepStrictEqual(dudaDeMonto(campos(s), 2, o), { junto, suelto, resto }, s);
      assert.deepStrictEqual(unirPrecio(campos(s), 2, o), campos(s), `${s}: con duda, unirPrecio no une solo`);
    }
  }
});

t('lo que el usuario elige cuando se le pregunta: "junto" une, "separado" deja todo como esta; y "junto" no inventa un importe donde no lo hay', () => {
  const s = 'a, b, 280000, 12, cuotas sin interes';
  assert.deepStrictEqual(unirPrecio(campos(s), 2, { ...VENTA, lectura: 'junto' }), ['a', 'b', '280000,12', 'cuotas sin interes']);
  assert.deepStrictEqual(unirPrecio(campos(s), 2, { ...VENTA, lectura: 'separado' }), campos(s));
  assert.deepStrictEqual(unirPrecio(campos('a, b, 99x, 5, Efectivo'), 2, { ...VENTA, lectura: 'junto' }), campos('a, b, 99x, 5, Efectivo'));
  assert.deepStrictEqual(unirPrecio(campos('a, b, 99, 123, Efectivo'), 2, { ...VENTA, lectura: 'junto' }), campos('a, b, 99, 123, Efectivo'));
});

t('CON forma de pago: lo que sigue es un mail o un telefono: el numero suelto es la forma de pago (12 cuotas): no se une; solo se une si sobran campos (sin duda)', () => {
  for (const s of ['a, b, 280000, 12, juan@example.invalid, 1155667788', 'a, b, 280000, 12, 1155667788', 'a, b, 280000, 12, +54 9 11 5555-0000', 'a, b, 280000, 12, (011) 4555-0000']) {
    assert.deepStrictEqual(unirPrecio(campos(s), 2, VENTA), campos(s), s);
    assert.strictEqual(lecturaDelMonto(campos(s), 2, VENTA), 'separado', s);
  }
  // con mas campos de los que el formato admite despues del precio (3: forma de pago, mail, telefono) y lo que sigue no puede ser una forma de pago, la coma decimal es la que sobra
  assert.strictEqual(lecturaDelMonto(campos('a, b, 99, 5, 12, m@x.com, 1155550000'), 2, VENTA), 'junto');
  assert.deepStrictEqual(unirPrecio(campos('a, b, 99, 5, 12, m@x.com, 1155550000'), 2, VENTA), ['a', 'b', '99,5', '12', 'm@x.com', '1155550000']);
  assert.deepStrictEqual(unirPrecio(campos('a, b, 99, 5, 12, m@x.com'), 2, { formaDePago: true, restoMax: 2 }), ['a', 'b', '99,5', '12', 'm@x.com']);
  assert.deepStrictEqual(unirPrecio(campos('a, b, 99, 5, 12, m@x.com'), 2, VENTA), campos('a, b, 99, 5, 12, m@x.com'));   // justo en el borde: 3 campos despues, no sobra ninguno
  // la cuenta justa de campos, con una "forma de pago" que es solo cifras ("50", "5"): no es una forma de pago: se pregunta (centavos o cuotas)
  for (const s of ['a, b, 280000, 12', 'a, b, 99, 5', 'a, b, 1.250, 50']) {
    assert.strictEqual(lecturaDelMonto(campos(s), 2, VENTA), 'duda', s);
    assert.strictEqual(lecturaDelMonto(campos(s), 2, { formaDePago: true }), 'duda', s);
    assert.deepStrictEqual(unirPrecio(campos(s), 2, VENTA), campos(s), s);
  }
  assert.deepStrictEqual(dudaDeMonto(campos('a, b, 280000, 12'), 2, VENTA), { junto: '280000,12', suelto: '280000', resto: '12' });
  // sobran campos pero lo que sigue PUEDE ser una forma de pago: tampoco se adivina
  assert.strictEqual(lecturaDelMonto(campos('a, b, 99, 5, Efectivo, m@x.com, 1155550000, otro'), 2, VENTA), 'duda');
});

t('ubicarPago: el mail y el telefono se ubican por lo que son, en cualquier orden; todo lo demas es la forma de pago (como en la venta rapida)', () => {
  const de = (...campos) => { const { forma_pago, mail, telefono, sobra } = ubicarPago(campos); return [forma_pago, mail, telefono, sobra.join(' / ')].join('|'); };
  const M = 'ana@example.invalid', T = '1155550000';
  for (const [campos, espera] of [
    [['5', 'Efectivo'], '5, Efectivo|||'], [['Visa', '3 cuotas', 'sin interes'], 'Visa, 3 cuotas, sin interes|||'], [['', 'Efectivo', ''], 'Efectivo|||'], [['Efectivo'], 'Efectivo|||'], [[], '|||'],
    [['Efectivo', M], `Efectivo|${M}||`], [['Efectivo', T], `Efectivo||${T}|`], [['Efectivo', M, T], `Efectivo|${M}|${T}|`], [['Efectivo', T, M], `Efectivo|${M}|${T}|`],
    [['Visa', '3 cuotas', 'sin interes', T, M], `Visa, 3 cuotas, sin interes|${M}|${T}|`], [['Visa', M, '3 cuotas', T], `Visa, 3 cuotas|${M}|${T}|`], [[M], `|${M}||`],
    [['Efectivo', '+54 9 (11) 5555-0000'], 'Efectivo||+54 9 (11) 5555-0000|'], [['Efectivo', 'tel 1155550000'], 'Efectivo||tel 1155550000|'], [['Efectivo', 'Cel.: 5550000'], 'Efectivo||Cel.: 5550000|'],
    // lo que tiene menos de 7 cifras no es un telefono (las cuotas, otro importe), ni lo que tiene palabras
    [['Visa', '3', 'cuotas', M], `Visa, 3, cuotas|${M}||`], [['Efectivo', '300000'], 'Efectivo, 300000|||'], [['Efectivo', '123-456'], 'Efectivo, 123-456|||'], [['Visa', 'cuota 1155550000'], 'Visa, cuota 1155550000|||'],
    [['Visa', 'telar 1155550000'], 'Visa, telar 1155550000|||'], [['Visa', '1155550000 Ana'], 'Visa, 1155550000 Ana|||'],
    // siete cifras peladas pueden ser un precio de millones: no son un telefono (se pregunta el precio); con "tel", con guion o con 8 cifras, si
    [['2800000', 'Efectivo'], '2800000, Efectivo|||'], [['Efectivo', '2800000'], 'Efectivo, 2800000|||'], [['Efectivo', '2 800 000', M], `Efectivo, 2 800 000|${M}||`], [['Efectivo', T, '2800000'], `Efectivo, 2800000||${T}|`],
    [['Efectivo', '280-0000'], 'Efectivo||280-0000|'], [['Efectivo', '280 0000'], 'Efectivo||280 0000|'], [['Efectivo', 'tel 2800000'], 'Efectivo||tel 2800000|'], [['Efectivo', '28000000'], 'Efectivo||28000000|'], [['Efectivo', '22 800 000'], 'Efectivo||22 800 000|'],
    // un segundo mail o telefono sobra; y lo que se escriba con los dos ya puestos
    [['Efectivo', M, 'b@example.invalid'], `Efectivo|${M}||b@example.invalid`], [['Efectivo', T, '555-0000'], `Efectivo||${T}|555-0000`], [['Efectivo', M, T, 'gracias', 'x'], `Efectivo|${M}|${T}|gracias / x`],
  ]) assert.strictEqual(de(...campos), espera, campos.join(', '));
});

t('limpiarPrecio: sin "$" ni espacios; con coma el decimal es la coma y el punto es de miles; sin coma un punto con 1 o 2 cifras es el decimal y con 3 son miles; lo que no es un numero normal da "x"', () => {
  const casos = [['280000', '280000'], ['1.250', '1250'], ['1.250,50', '1250.50'], ['99,5', '99.5'], ['$ 99,5', '99.5'], ['$99,5', '99.5'], [' 15 000 ', '15000'], ['$ 15.000', '15000'], ['0', '0'], ['0,5', '0.5'], ['1 500', '1500'], ['15 000', '15000'], ['$ 280 000', '280000'], ['1 500,50', '1500.50'], ['1 234 567', '1234567'],
    ['99.5', '99.5'], ['1250.50', '1250.50'], ['1.25', '1.25'], ['0.5', '0.5'], ['$ 99.5', '99.5'], ['280.000', '280000'], ['1.250.000', '1250000'], ['1.250.000,5', '1250000.5']];
  for (const [e, s] of casos) assert.strictEqual(limpiarPrecio(e), s, e);
  // un espacio solo vale como separador de miles (grupos de 3): '12 34' no es 1234 (se rechaza, como antes)
  for (const malo of ['12 34', '1 5000', '1234 567', '12 345 67', '1 500 ,50', '99 ,5', '99, 5', '1.250 000', '5 0']) assert.ok(Number.isNaN(Number(limpiarPrecio(malo))), malo);
  assert.strictEqual(limpiarPrecio(''), '');
  assert.strictEqual(limpiarPrecio(null), '');
  assert.strictEqual(limpiarPrecio(undefined), '');
  assert.strictEqual(limpiarPrecio('$'), 'x');
  assert.strictEqual(limpiarPrecio('  $ '), 'x');
  assert.ok(Number.isNaN(Number(limpiarPrecio('$'))));
  assert.ok(Number.isNaN(Number(limpiarPrecio('abc'))));
  assert.ok(Number.isNaN(Number(limpiarPrecio('--5'))));
  assert.strictEqual(limpiarPrecio(1250.5), '1250.5');   // un numero ya hecho se trata como su texto
  // lo que no es un numero normal: "x" (no se acepta, se pregunta)
  for (const raro of ['1e5', '1E5', '0x10', 'Infinity', '-Infinity', 'NaN', '-5', '+5', '5-', '12.34.5', '1250.500', '1,2,3', '1.250,5x', '99,', ',5', '.', '5.', '1.5e3', '٣', '1,a5', '1,x', '1,5,', '1.250,a50']) assert.strictEqual(limpiarPrecio(raro), 'x', raro);
  assert.strictEqual(limpiarPrecio('   '), '');
  assert.strictEqual(limpiarPrecio(0), '0');
  assert.strictEqual(limpiarPrecio(280000), '280000');
});

t('precioValido: cifras con, a lo sumo, un decimal; vacio, "x", notacion cientifica, hexadecimal, infinito y negativos no', () => {
  for (const v of ['280000', '99.5', '1250.50', 15000, '0.5', '1']) assert.strictEqual(precioValido(v), true, String(v));
  for (const v of ['0', 0, '0.0', '00', '0.00']) assert.strictEqual(precioValido(v), false, `un cero no es un precio: ${v}`);   // (24/11, auditoria del stock)
  for (const v of ['', 'x', '1e5', '0x10', 'Infinity', '-5', '5.', '.5', '1.2.3', ' ', null, undefined, NaN]) assert.strictEqual(precioValido(v), false, String(v));
  assert.strictEqual(precioValido(limpiarPrecio('1e5')), false);
  assert.strictEqual(precioValido(limpiarPrecio('')), false);
  assert.strictEqual(precioValido(limpiarPrecio('$ 1.250,50')), true);
});

t('soloElDato: de un mail o un telefono se guarda el dato, sin la palabra que lo nombra; una direccion que empieza con "mail" queda entera', () => {
  for (const [x, dato] of [['tel 11 5566-7788', '11 5566-7788'], ['Tel.: 1155667788', '1155667788'], ['Teléfono: (011) 4555-0000', '(011) 4555-0000'], ['telefono 5550000', '5550000'], ['cel +54 9 11 5566-7788', '+54 9 11 5566-7788'], ['Celular: 1155667788', '1155667788'],
    ['mail ana@example.invalid', 'ana@example.invalid'], ['Mail: ana@example.invalid', 'ana@example.invalid'], ['mail :ana@example.invalid', 'ana@example.invalid'], ['e-mail ana@example.invalid', 'ana@example.invalid'], ['Email  ana@example.invalid', 'ana@example.invalid'], ['correo: ana@example.invalid', 'ana@example.invalid'],
    ...['', '1155667788', 'ana@example.invalid', 'mail@example.invalid', 'mail.ana@example.invalid', 'correo-ana@example.invalid', 'tel@example.invalid', 'tel ana', 'telma 1155667788', 'de tel 1155667788', 'mi mail ana@example.invalid'].map(igual => [igual, igual])]) assert.strictEqual(soloElDato(x), dato, x);
});

t('telefonoEscrito: siete cifras peladas se leen como un importe; para volver a escribirlas llevan su "tel"', () => {
  for (const [x, escrito] of [['5550000', 'tel 5550000'], ['5 550 000', 'tel 5 550 000'], ['555-0000', '555-0000'], ['1155667788', '1155667788'], ['', '']]) assert.strictEqual(telefonoEscrito(x), escrito, x);
});

t('pesos: con sus miles y, si tiene centavos, con los dos', () => {
  for (const [n, dice] of [[15000, '$15.000'], ['300000', '$300.000'], [14000.5, '$14.000,50'], ['99.75', '$99,75'], [2, '$2'], [0.5, '$0,50']]) assert.strictEqual(pesos(n), dice, String(n));
});

t('conComa: el precio guardado con punto decimal pasa a coma (como lo lee la planilla en es_AR); un entero, vacio o sin dato queda igual', () => {
  assert.strictEqual(conComa('99.5'), '99,5');
  assert.strictEqual(conComa('15000.50'), '15000,50');
  assert.strictEqual(conComa('280000'), '280000');
  assert.strictEqual(conComa(1250.5), '1250,5');
  assert.strictEqual(conComa(0), '0');
  assert.strictEqual(conComa(''), '');
  assert.strictEqual(conComa(null), '');
  assert.strictEqual(conComa(undefined), '');
});

t('precioMostrado: redondeado a 5000; uno positivo que redondea a 0 (de 1 a 2499) se muestra tal cual, nunca "$0"; sin precio, lo que se pida', () => {
  assert.strictEqual(precioMostrado(300000, '-'), '$300.000');
  assert.strictEqual(precioMostrado('280000', 'n/n'), '$280.000');
  assert.strictEqual(precioMostrado(152000, '-'), '$150.000');
  assert.strictEqual(precioMostrado(2500, '-'), '$5.000');
  assert.strictEqual(precioMostrado(2499, '-'), '$2.499');
  assert.strictEqual(precioMostrado(1100, '-'), '$1.100');
  assert.strictEqual(precioMostrado('1', '-'), '$1');
  assert.strictEqual(precioMostrado(1100.5, '-'), '$1.100,5');
  for (const v of [0, '0', '', null, undefined, -5, 'abc', NaN, Infinity, 'Infinity']) assert.strictEqual(precioMostrado(v, 'n/n'), 'n/n', String(v));
});

console.log(`\n${ok} tests OK`);
