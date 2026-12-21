'use strict';
// Pruebas de lib/utils.js (puras, sin red). Correr desde bot-node:  node tests/utils.test.js
const assert = require('assert');
const { listaDeProductos, esc, now, mismaHora, tipoNormal, isEmpty, estaActivo, norm, levenshtein, fuzzy, normalizarCampos, nombreYRodado, nombreProducto } = require('../lib/utils');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };

t('now() da la fecha y la hora de Argentina con guiones: dd-MM-aaaa HH:mm:ss', () => {
  assert.match(now(), /^\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}$/);
});

t('mismaHora (ronda 5: la marca de una operacion): la misma hora como texto, con barras, o como fecha de Google (dias desde 30-12-1899); otra hora o algo que no es hora, no', () => {
  const ts = '24-11-2026 10:30:15';
  const serial = Date.UTC(2026, 10, 24, 10, 30, 15) / 86400000 + 25569;
  for (const v of [ts, ` ${ts} `, '24/11/2026 10:30:15', serial, String(serial), serial + 0.4 / 86400]) assert.strictEqual(mismaHora(v, ts), true, String(v));
  for (const v of ['24-11-2026 10:30:16', serial + 1 / 86400, '', null, undefined, 'x', 46350]) assert.strictEqual(mismaHora(v, ts), false, String(v));
  assert.strictEqual(mismaHora(Date.UTC(2026, 10, 24) / 86400000 + 25569, '24-11-2026 00:00:00'), true, 'la medianoche llega como numero entero');
  assert.strictEqual(mismaHora(ts, 'no es una hora'), false);
});

t('tipoNormal: el UNICO lugar donde se normaliza el tipo (sin espacios, en minusculas); nada es vacio', () => {
  assert.deepStrictEqual([' Bicicleta ', 'CUADRO', 'accesorio', '', null, undefined, 7].map(tipoNormal), ['bicicleta', 'cuadro', 'accesorio', '', '', '', '7']);
});

t('isEmpty: vacio, guion, n/n, n/a, solo espacios o nada cuentan como vacio; un valor real no', () => {
  for (const v of ['', '-', 'N/N', 'n/a', '  ', null, undefined, 0]) assert.strictEqual(isEmpty(v), true, `${v}`);
  for (const v of ['29', 'Negro', 17]) assert.strictEqual(isEmpty(v), false, `${v}`);
});

t('estaActivo: solo un "no" explicito desactiva; vacio, sin dato o sin usuario cuenta como activo', () => {
  for (const a of ['FALSE', 'false', 'Falso', 'NO', '0', false, ' false ']) assert.strictEqual(estaActivo({ activo: a }), false, `${a}`);
  for (const a of ['TRUE', true, '', undefined]) assert.strictEqual(estaActivo({ activo: a }), true, `${a}`);
  assert.strictEqual(estaActivo({}), true);
  assert.strictEqual(estaActivo(null), true);
});

t('norm saca tildes, mayusculas y espacios de los bordes; sin dato da vacio', () => {
  assert.strictEqual(norm('  CÁMARA Ñandú '), 'camara nandu');
  assert.strictEqual(norm(undefined), '');
});

t('levenshtein cuenta ediciones', () => {
  assert.strictEqual(levenshtein('casco', 'casco'), 0);
  assert.strictEqual(levenshtein('casco', 'cazco'), 1);
  assert.strictEqual(levenshtein('', 'abc'), 3);
});

t('fuzzy: contiene, tolera un error de tipeo en una palabra, y no confunde lo corto ni lo vacio', () => {
  assert.strictEqual(fuzzy('mojave', 'Raleigh Mojave 2.0'), true);   // contenido
  assert.strictEqual(fuzzy('mojabe', 'Raleigh Mojave 2.0'), true);   // un error de tipeo
  assert.strictEqual(fuzzy('trek', 'Raleigh Mojave'), false);        // parecido a nada
  assert.strictEqual(fuzzy('', 'Raleigh'), false);                   // busqueda vacia
  assert.strictEqual(fuzzy('xz', 'Raleigh'), false);                 // de menos de 3 letras solo cuenta si esta contenido
  assert.strictEqual(fuzzy('ra', 'Raleigh'), true);
});

t('normalizarCampos: el rodado "R29" y el talle en pulgadas salen del modelo si no vienen en su columna', () => {
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Mojave R29' }), { modelo: 'Mojave', rodado: '29', talle: '' });
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Mojave R27.5 17"' }), { modelo: 'Mojave', rodado: '27.5', talle: '17' });
  // lo que ya viene en su columna se respeta y el modelo queda como esta
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Mojave R29 19"', rodado: 26, talle: 'M' }), { modelo: 'Mojave R29 19"', rodado: '26', talle: 'M' });
  // un valor "vacio" de la planilla (n/n, guion) no cuenta como dato
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Mojave', rodado: 'n/n', talle: '-' }), { modelo: 'Mojave', rodado: '', talle: '' });
  // sin modelo no revienta
  assert.deepStrictEqual(normalizarCampos({}), { modelo: '', rodado: '', talle: '' });
  // un modelo sin rodado ni talle queda igual
  assert.deepStrictEqual(normalizarCampos({ modelo: 'Casco Sport' }), { modelo: 'Casco Sport', rodado: '', talle: '' });
});

t('nombreYRodado / nombreProducto: el rodado sale UNA sola vez ("Loki R27.5" con la columna 27.5 no da "R27.5 R27.5"), sin huecos si falta la marca o el modelo', () => {
  const y = (p) => nombreYRodado(p);
  assert.deepStrictEqual(y({ marca: 'Venzo', modelo: 'Loki R27.5', rodado: '27.5' }), { nombre: 'Venzo Loki', rodado: '27.5' });
  assert.deepStrictEqual(y({ marca: 'Venzo', modelo: 'Loki r27.5', rodado: 27.5 }), { nombre: 'Venzo Loki', rodado: '27.5' });
  assert.deepStrictEqual(y({ marca: 'Venzo', modelo: 'R27.5 Loki', rodado: '27.5' }), { nombre: 'Venzo Loki', rodado: '27.5' });
  assert.deepStrictEqual(y({ marca: 'Venzo', modelo: 'Loki   R27.5', rodado: '27.5' }), { nombre: 'Venzo Loki', rodado: '27.5' });   // espacios de mas: no dejan huecos
  // "R 29" con espacio y "29.0" cuentan como el mismo rodado que "29"
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon R 29', rodado: '29' }), { nombre: 'Giant Talon', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon r29', rodado: '29.0' }), { nombre: 'Giant Talon', rodado: '29.0' });
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon R 29.0', rodado: 29 }), { nombre: 'Giant Talon', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Trek', modelo: 'Marlin R29 Pro R29', rodado: 29 }), { nombre: 'Trek Marlin Pro', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Trek', modelo: 'R', rodado: 29 }), { nombre: 'Trek R', rodado: '29' });   // una "R" suelta, sin numero, es del modelo
  assert.deepStrictEqual(y({ marca: 'Trek', modelo: 'Marlin R', rodado: 29 }), { nombre: 'Trek Marlin R', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Trek', modelo: 'Marlin R 26', rodado: 29 }), { nombre: 'Trek Marlin R 26', rodado: '29' });   // otro rodado: se respeta
  assert.deepStrictEqual(y({ marca: 'Trek', modelo: 'R 29x', rodado: 29 }), { nombre: 'Trek R 29x', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon RM', rodado: 29 }), { nombre: 'Giant Talon RM', rodado: '29' });
  // solo "R29" entero (ni "XR29", ni "R29x", ni "R29.5" cuando la columna es 29) y solo una "R" suelta sola (ni "XR", ni "Rx") seguida de un numero de verdad
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon XR29', rodado: 29 }), { nombre: 'Giant Talon XR29', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon R29x', rodado: 29 }), { nombre: 'Giant Talon R29x', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon R29.5', rodado: 29 }), { nombre: 'Giant Talon R29.5', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon R29.50', rodado: '29.5' }), { nombre: 'Giant Talon', rodado: '29.5' });
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon R 29.00', rodado: 29 }), { nombre: 'Giant Talon', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon XR 29', rodado: 29 }), { nombre: 'Giant Talon XR 29', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon Rx 29', rodado: 29 }), { nombre: 'Giant Talon Rx 29', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon R 2e1', rodado: 20 }), { nombre: 'Giant Talon R 2e1', rodado: '20' });   // "2e1" vale 20 para Number, pero no es un rodado escrito
  assert.deepStrictEqual(y({ marca: 'Giant', modelo: 'Talon R 0x1D', rodado: 29 }), { nombre: 'Giant Talon R 0x1D', rodado: '29' });
  // solo la palabra ENTERA "R29" o "R" + "29" es el rodado (no una que lo contiene ni una que se le parece)
  const queda = (modelo, rodado, esperado) => assert.deepStrictEqual(y({ marca: 'M', modelo, rodado }), { nombre: `M ${esperado}`, rodado: String(rodado) }, modelo);
  queda('XR29', 29, 'XR29');
  queda('R29x', 29, 'R29x');
  queda('Loki R27.55', '27.5', 'Loki R27.55');
  queda('Pro PR 29', 29, 'Pro PR 29');
  queda('Giant RM 29', 29, 'Giant RM 29');
  queda('R 0x1D', 29, 'R 0x1D');
  queda('R +29', 29, 'R +29');
  queda('R 29abc', 29, 'R 29abc');
  queda('R x29', 29, 'R x29');
  queda('Loki R27.55', '27.55', 'Loki');
  queda('Loki R 29.50', '29.5', 'Loki');
  queda('Loki R 29,5', '29.5', 'Loki R 29,5');
  // otro rodado en el modelo que en la columna, o un modelo que solo se parece: se respeta (no se adivina cual vale)
  assert.deepStrictEqual(y({ marca: 'Venzo', modelo: 'Loki R26', rodado: '27.5' }), { nombre: 'Venzo Loki R26', rodado: '27.5' });
  assert.deepStrictEqual(y({ marca: 'Venzo', modelo: 'Loki R27.55', rodado: '27.5' }), { nombre: 'Venzo Loki R27.55', rodado: '27.5' });
  // sin la columna, el rodado que dice el modelo pasa a ser el rodado
  assert.deepStrictEqual(y({ marca: 'Venzo', modelo: 'Loki R27.5' }), { nombre: 'Venzo Loki', rodado: '27.5' });
  assert.deepStrictEqual(y({ marca: 'Venzo', modelo: 'Loki R', rodado: 'n/n' }), { nombre: 'Venzo Loki R', rodado: '' });
  assert.deepStrictEqual(y({ marca: '', modelo: 'Mojave 2.0', rodado: '29' }), { nombre: 'Mojave 2.0', rodado: '29' });
  assert.deepStrictEqual(y({ marca: 'Bell', modelo: '' }), { nombre: 'Bell', rodado: '' });
  assert.deepStrictEqual(y({}), { nombre: '', rodado: '' });
  assert.strictEqual(nombreProducto({ marca: 'Venzo', modelo: 'Loki R27.5', rodado: '27.5' }), 'Venzo Loki R27.5');
  assert.strictEqual(nombreProducto({ marca: 'Venzo', modelo: 'Loki R27.5' }), 'Venzo Loki R27.5');
  assert.strictEqual(nombreProducto({ marca: 'Raleigh', modelo: 'Mojave 2.0', rodado: 29 }), 'Raleigh Mojave 2.0 R29');
  assert.strictEqual(nombreProducto({ marca: 'Bell', modelo: 'Casco' }), 'Bell Casco');
  assert.strictEqual(nombreProducto({ modelo: 'Quinto' }), 'Quinto');
  assert.strictEqual(nombreProducto({}), '');
});

t('esc (la unica funcion de escape del bot, para el HTML de Telegram): & < > escapados, el & primero (sin escapar dos veces), todo lo demas igual, y lo que no es texto pasa por String', () => {
  assert.strictEqual(esc('<b>Casco</b> & Cia'), '&lt;b&gt;Casco&lt;/b&gt; &amp; Cia');
  assert.strictEqual(esc('a&lt;b'), 'a&amp;lt;b');
  assert.strictEqual(esc('Cámara 26" ñ \'x\''), 'Cámara 26" ñ \'x\'');
  assert.deepStrictEqual([esc(15000), esc(undefined), esc(null)], ['15000', 'undefined', 'null']);
});

t('listaDeProductos: un renglon entero por producto (escapado, con el rodado solo si hay); si no entran todos se cortan ENTRE renglones y se avisa "...y mas", justo en el borde incluido', () => {
  const p = (modelo, rodado) => ({ marca: 'A&B', modelo, tipo: 'cuadro', cantidad: 2, precio_unitario: '10', rodado });
  const uno = '1. <b>A&amp;B x</b> (cuadro) R29\n   2u × $10\n\n';
  const dos = '2. <b>A&amp;B y</b> (cuadro)\n   2u × $10\n\n';
  assert.strictEqual(listaDeProductos('E\n', [p('x', '29'), p('y', '')], 1000), 'E\n' + uno + dos);
  assert.strictEqual(listaDeProductos('E\n', [], 5), 'E\n');
  assert.strictEqual(listaDeProductos('E\n', [p('x', '29'), p('y', '')], 2 + uno.length + dos.length), 'E\n' + uno + dos, 'justo en el borde entra');
  assert.strictEqual(listaDeProductos('E\n', [p('x', '29'), p('y', '')], 1 + uno.length + dos.length), 'E\n' + uno + '\n<i>...y más</i>\n\n', 'una letra menos: el segundo renglon entero queda afuera, no a medias');
  assert.strictEqual(listaDeProductos('E\n', [p('x', '29')], 3), 'E\n\n<i>...y más</i>\n\n');
});

console.log(`\n${ok} tests OK`);
