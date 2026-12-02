'use strict';
// Pruebas de lib/utils.js para los mutantes que quedaban vivos en la medicion del 25/11/2026 (horaDeCelda casi sin prueba directa, los bordes de
// la hora de mismaHora, los ceros de now()). Puras, sin red; los datos son inventados. Correr desde bot-node:  node tests/utils-stryker-25-11.test.js
const assert = require('assert');
const { now, mismaHora, horaDeCelda } = require('../lib/utils');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };

// La fecha de Google (dias desde 30-12-1899) de un instante UTC, como la devuelve la planilla leida sin formato.
const serialDe = (a, mes, d, h = 0, mi = 0, s = 0) => Date.UTC(a, mes - 1, d, h, mi, s) / 86400000 + 25569;

t('horaDeCelda: un texto que no es una fecha de Google vuelve igual (recortado), venga como venga', () => {
  assert.strictEqual(horaDeCelda('24-11-2026 10:30:15'), '24-11-2026 10:30:15');
  assert.strictEqual(horaDeCelda('  24-11-2026 10:30:15  '), '24-11-2026 10:30:15');
  assert.strictEqual(horaDeCelda(''), '');
  assert.strictEqual(horaDeCelda(null), '');
  assert.strictEqual(horaDeCelda(undefined), '');
  assert.strictEqual(horaDeCelda('abc'), 'abc');
  assert.strictEqual(horaDeCelda(1234), '1234', 'cuatro cifras no es una fecha de Google');
  assert.strictEqual(horaDeCelda('146350'), '146350', 'seis cifras tampoco');
  assert.strictEqual(horaDeCelda('4635'), '4635');
  assert.strictEqual(horaDeCelda('.5'), '.5', 'sin la parte entera no es un numero de fecha');
  assert.strictEqual(horaDeCelda('46350.'), '46350.', 'sin decimales tampoco');
});

t('horaDeCelda: el numero tiene que ser TODO el texto (nada pegado antes ni despues), si no se devuelve tal cual', () => {
  assert.strictEqual(horaDeCelda('x46350.5'), 'x46350.5');
  assert.strictEqual(horaDeCelda('46350.5x'), '46350.5x');
  assert.strictEqual(horaDeCelda('x46350'), 'x46350');
  assert.strictEqual(horaDeCelda('46350x'), '46350x');
  assert.strictEqual(horaDeCelda('46350.5 46351'), '46350.5 46351');
  assert.strictEqual(horaDeCelda('-46350.5'), '-46350.5', 'un negativo no es una fecha de la planilla');
});

t('horaDeCelda: una fecha de Google con decimales o de cinco cifras se pasa a "dd-mm-aaaa hh:mm:ss" (hora UTC, la que tiene la planilla), con ceros a la izquierda', () => {
  assert.strictEqual(horaDeCelda(String(serialDe(2026, 11, 24, 10, 30, 15))), '24-11-2026 10:30:15');
  assert.strictEqual(horaDeCelda(serialDe(2026, 11, 24, 10, 30, 15)), '24-11-2026 10:30:15', 'tambien si llega como numero');
  assert.strictEqual(horaDeCelda(`  ${serialDe(2026, 11, 24, 10, 30, 15)}  `), '24-11-2026 10:30:15', 'y con espacios');
  assert.strictEqual(horaDeCelda(serialDe(2026, 3, 4, 5, 6, 7)), '04-03-2026 05:06:07', 'dia, mes, hora, minuto y segundo de una cifra llevan su cero');
  assert.strictEqual(horaDeCelda(serialDe(2026, 12, 31, 23, 59, 58)), '31-12-2026 23:59:58');
  assert.strictEqual(horaDeCelda(serialDe(2026, 1, 1, 0, 0, 0)), '01-01-2026 00:00:00', 'la medianoche llega como numero entero de cinco cifras');
  assert.strictEqual(horaDeCelda('46350'), '24-11-2026 00:00:00', 'un entero de cinco cifras: ese dia, a las 00:00:00');
  assert.strictEqual(horaDeCelda('46350.5'), '24-11-2026 12:00:00', 'y medio dia despues, las 12');
  assert.strictEqual(horaDeCelda('46350.75'), '24-11-2026 18:00:00');
  assert.strictEqual(horaDeCelda('25569'), '01-01-1970 00:00:00', 'el 25569 es el 1/1/1970');
  assert.strictEqual(horaDeCelda('25569.0'), '01-01-1970 00:00:00');
  assert.strictEqual(horaDeCelda('46350.00'), '24-11-2026 00:00:00', 'varios decimales');
});

t('horaDeCelda: los segundos se redondean al mas cercano (ni para arriba ni para abajo siempre) y el anio no lleva ceros de relleno', () => {
  const dia = 86400;
  const base = serialDe(2026, 11, 24, 10, 30, 15);
  assert.strictEqual(horaDeCelda(base + 0.4 / dia), '24-11-2026 10:30:15', '0,4 s de mas: se queda');
  assert.strictEqual(horaDeCelda(base + 0.6 / dia), '24-11-2026 10:30:16', '0,6 s de mas: sube');
  assert.strictEqual(horaDeCelda(base - 0.4 / dia), '24-11-2026 10:30:15', '0,4 s de menos: se queda');
  assert.strictEqual(horaDeCelda(base - 0.6 / dia), '24-11-2026 10:30:14', '0,6 s de menos: baja');
  assert.strictEqual(horaDeCelda(serialDe(2026, 12, 31, 23, 59, 59) + 0.6 / dia), '01-01-2027 00:00:00', 'al redondear pasa de anio');
  assert.strictEqual(horaDeCelda(serialDe(2026, 11, 24, 10, 30, 15) + 3 / dia), '24-11-2026 10:30:18');
  assert.strictEqual(horaDeCelda(serialDe(2026, 11, 24, 10, 30, 15) + 3 * 60 / dia), '24-11-2026 10:33:15');
  assert.strictEqual(horaDeCelda(serialDe(2026, 11, 24, 10, 30, 15) + 3 * 3600 / dia), '24-11-2026 13:30:15');
  assert.strictEqual(horaDeCelda(serialDe(2026, 11, 24, 10, 30, 15) + 2), '26-11-2026 10:30:15');
});

t('horaDeCelda y mismaHora se corresponden: lo que una pasa a texto, la otra lo reconoce como esa hora', () => {
  const casos = [[2026, 1, 1, 0, 0, 0], [2026, 3, 4, 5, 6, 7], [2026, 11, 24, 10, 30, 15], [2026, 12, 31, 23, 59, 59]];
  for (const c of casos) {
    const serial = serialDe(...c);
    const texto = horaDeCelda(serial);
    assert.strictEqual(mismaHora(serial, texto), true, texto);
    assert.strictEqual(mismaHora(texto, texto), true, texto);
    assert.strictEqual(mismaHora(String(serial), texto), true, texto);
  }
});

t('mismaHora: la hora a comparar tiene que ser "dd-mm-aaaa hh:mm:ss" ENTERA y con ceros; cualquier otra forma no es una hora', () => {
  const v = '24-11-2026 10:30:15';
  for (const ts of ['4-11-2026 10:30:15', '24-1-2026 10:30:15', '24-11-26 10:30:15', '24-11-2026 1:30:15', '24-11-2026 10:3:15', '24-11-2026 10:30:5',
    '24-11-2026  10:30:15', '24-11-2026 10:30:15x', 'x24-11-2026 10:30:15', ' 24-11-2026 10:30:15', '24-11-2026 10:30:15 ', '24/11/2026 10:30:15',
    '24-11-2026-10:30:15', '24-11-2026 10-30-15', '124-11-2026 10:30:15', '24-11-20266 10:30:15', '24-11-2026 10:30:155', '', null, undefined, 0]) {
    assert.strictEqual(mismaHora(v, ts), false, JSON.stringify(ts));
  }
  assert.strictEqual(mismaHora(v, v), true);
});

t('mismaHora: la celda con la misma hora en texto con CUALQUIER separador, pero con las mismas cifras en el mismo orden', () => {
  const ts = '05-03-2026 07:08:09';
  for (const v of [ts, '05/03/2026 07:08:09', '05.03.2026 07.08.09', '  05-03-2026 07:08:09  ', '05032026070809']) assert.strictEqual(mismaHora(v, ts), true, v);
  for (const v of ['03-05-2026 07:08:09', '05-03-2026 08:07:09', '05-03-2026 07:08:90', '05-03-2026 07:08', '5-3-2026 7:8:9', '2026-03-05 07:08:09']) assert.strictEqual(mismaHora(v, ts), false, v);
});

t('mismaHora: una fecha de Google se compara por su instante (cada mes, dia, hora, minuto y segundo cuentan), con medio segundo de tolerancia hacia los dos lados', () => {
  const dia = 86400;
  const horas = ['01-01-2026 00:00:00', '05-03-2026 07:08:09', '24-11-2026 10:30:15', '31-12-2026 23:59:59', '29-02-2028 12:00:00'];
  for (const ts of horas) {
    const [d, mes, a, h, mi, s] = ts.match(/\d+/g).map(Number);
    const serial = serialDe(a, mes, d, h, mi, s);
    assert.strictEqual(mismaHora(serial, ts), true, ts);
    assert.strictEqual(mismaHora(String(serial), ts), true, ts);
    assert.strictEqual(mismaHora(serial + 0.4 / dia, ts), true, `${ts} +0,4 s`);
    assert.strictEqual(mismaHora(serial - 0.4 / dia, ts), true, `${ts} -0,4 s (la diferencia es en valor absoluto)`);
    assert.strictEqual(mismaHora(serial + 0.6 / dia, ts), false, `${ts} +0,6 s`);
    assert.strictEqual(mismaHora(serial - 0.6 / dia, ts), false, `${ts} -0,6 s`);
    assert.strictEqual(mismaHora(serial + 1, ts), false, `${ts} un dia despues`);
    assert.strictEqual(mismaHora(serial + 60 / dia, ts), false, `${ts} un minuto despues`);
    assert.strictEqual(mismaHora(serial + 3600 / dia, ts), false, `${ts} una hora despues`);
  }
  // el mes y el dia no se confunden (03-05 no es 05-03), y la hora no se confunde con el minuto
  assert.strictEqual(mismaHora(serialDe(2026, 5, 3, 7, 8, 9), '05-03-2026 07:08:09'), false);
  assert.strictEqual(mismaHora(serialDe(2026, 3, 5, 8, 7, 9), '05-03-2026 07:08:09'), false);
  assert.strictEqual(mismaHora(serialDe(2026, 3, 5, 7, 9, 8), '05-03-2026 07:08:09'), false);
  assert.strictEqual(mismaHora(serialDe(2027, 3, 5, 7, 8, 9), '05-03-2026 07:08:09'), false);
});

t('mismaHora: un numero que no tiene forma de fecha de Google se compara como texto (cuatro o seis cifras, con letras)', () => {
  assert.strictEqual(mismaHora('4635', '24-11-2026 10:30:15'), false);
  assert.strictEqual(mismaHora('463500', '24-11-2026 10:30:15'), false);
  assert.strictEqual(mismaHora('x46350.5', '24-11-2026 10:30:15'), false);
  assert.strictEqual(mismaHora(String(serialDe(2026, 11, 24, 10, 30, 15)) + 'x', '24-11-2026 10:30:15'), false);
  assert.strictEqual(mismaHora('x' + String(serialDe(2026, 11, 24, 10, 30, 15)), '24-11-2026 10:30:15'), false);
  // cinco cifras sin decimales: se lee como fecha de Google (el dia entero a medianoche)
  assert.strictEqual(mismaHora('46350', '24-11-2026 00:00:00'), true);
  assert.strictEqual(mismaHora('46351', '24-11-2026 00:00:00'), false);
  assert.strictEqual(mismaHora('146350', '24-11-2026 00:00:00'), false);
});

t('now(): dia, mes, hora, minuto y segundo siempre de dos cifras, y la medianoche es 00 (no 24)', () => {
  const RealDate = Date;
  const fijo = (iso) => { global.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [iso])); } }; };
  try {
    fijo('2026-03-05T08:04:02Z');            // 05:04:02 en Buenos Aires
    assert.strictEqual(now(), '05-03-2026 05:04:02');
    fijo('2026-01-01T03:00:00Z');            // la medianoche en Buenos Aires
    assert.strictEqual(now(), '01-01-2026 00:00:00');
    fijo('2026-12-31T23:00:00Z');            // 20:00 del 31/12
    assert.strictEqual(now(), '31-12-2026 20:00:00');
    fijo('2026-11-24T15:45:59Z');
    assert.strictEqual(now(), '24-11-2026 12:45:59');
    assert.match(now(), /^\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}$/);
  } finally { global.Date = RealDate; }
});

t('horaDentroDe(seg): la hora de Argentina de DENTRO de seg segundos (hacia adelante con positivos, hacia atras con negativos); con 0 es now()', () => {
  const { horaDentroDe } = require('../lib/utils');
  const RealDate = Date;
  const fijo = (iso) => { global.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [iso])); } }; };
  try {
    fijo('2026-07-04T15:07:09Z');            // 12:07:09 en Buenos Aires
    assert.strictEqual(horaDentroDe(0), '04-07-2026 12:07:09');
    assert.strictEqual(horaDentroDe(0), now());
    assert.strictEqual(horaDentroDe(1), '04-07-2026 12:07:10');
    assert.strictEqual(horaDentroDe(5), '04-07-2026 12:07:14');
    assert.strictEqual(horaDentroDe(-5), '04-07-2026 12:07:04');
    assert.strictEqual(horaDentroDe(60), '04-07-2026 12:08:09');
    assert.strictEqual(horaDentroDe(3600), '04-07-2026 13:07:09');
    fijo('2026-12-31T02:59:58Z');            // 23:59:58 del 30/12 en Buenos Aires
    assert.strictEqual(horaDentroDe(2), '31-12-2026 00:00:00', 'pasa de dia');
  } finally { global.Date = RealDate; }
});

t('mismaHora: una fecha de Google con espacios alrededor ("  46350.5  ") se reconoce igual que sin ellos', () => {
  const ts = '24-11-2026 10:30:15';
  const serial = serialDe(2026, 11, 24, 10, 30, 15);
  assert.strictEqual(mismaHora(`  ${serial}  `, ts), true);
  assert.strictEqual(mismaHora(`\t${serial}\n`, ts), true);
  assert.strictEqual(mismaHora(` ${serialDe(2026, 11, 24)} `, '24-11-2026 00:00:00'), true, 'tambien la de cinco cifras');
  assert.strictEqual(mismaHora(`  ${serial + 1}  `, ts), false);
});

console.log(`\n${ok} tests OK`);
