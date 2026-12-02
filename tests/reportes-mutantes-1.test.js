'use strict';
// Pruebas de lib/reportes.js que atrapan los mutantes que se escapaban de Stryker (ola 5, 21/11/2026): el texto EXACTO de la alerta y del reporte
// (renglones en blanco, separadores, "…y N más", sus bordes en 10 y en 5), las claves de agrupar variantes, el orden, lo que se hace con filas o
// stock a medias, las llamadas a Google con su tope y el reloj de las 22 h en sus bordes. Planilla, Telegram y reloj de mentira (tests/simulador.js).
// Correr desde bot-node:  node tests/reportes-mutantes-1.test.js
//
// Equivalentes (sin prueba posible, y por que), en lib/reportes.js:
//  - 19:61, 27:18, 27:30, 28:7, 29:7, 29:18: parsePrecio y `activo` dan lo mismo con "Stryker was here!" o con '' (un texto sin digitos sale en 0 por los dos
//    caminos; sin coma, reemplazar la coma es no hacer nada).
//  - 47:20, 48:57, 57:29: un renglon de relleno ("Stryker was here") no empieza con ninguna fecha ni tiene tipo: se descarta igual.
//  - 58:80 (toLowerCase -> toUpperCase) y 58:92, 86:51 (toLowerCase): agrupan igual (los dos lados cambian igual); un faltante contra otro faltante no se distingue.
//  - 132:19, 132:30, 132:42: el "ya mande hoy" arranca con cualquier valor que no sea el dia de hoy.
const assert = require('assert');
const sim = require('./simulador');
const axios = require('axios');
const { cache, state, refreshCache, getToken } = require('../lib/sheets');
const R = require('../lib/reportes');

const SHEET_ID = process.env.SHEET_ID;
const RealDate = Date;
async function conHora(iso, fn) {
  const fijo = new RealDate(iso).getTime();
  global.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fijo); } static now() { return fijo; } };
  try { return await fn(); } finally { global.Date = RealDate; }
}
const dep = (extra) => ({ cache, state, refreshCache, getToken, SHEET_ID, adminId: '1', ...extra });
async function conConsola(fn) {
  const guardado = { error: console.error, log: console.log }, dicho = { error: [], log: [] };
  for (const k of Object.keys(dicho)) console[k] = (...a) => dicho[k].push(a.join(' '));
  try { await fn(); } finally { Object.assign(console, guardado); }
  return dicho;
}
function prendidos(tgSend, extra) {
  process.env.REPORTES_ACTIVOS = 'true';
  const guardado = global.setInterval;
  let latido;
  global.setInterval = (fn, ms) => { assert.strictEqual(ms, 60000); latido = fn; return { unref() {} }; };
  const consola = { error: console.error, log: console.log };
  console.log = () => {}; console.error = () => {};
  try { R.iniciarReportes(dep({ tgSend, ...extra })); }
  finally { global.setInterval = guardado; Object.assign(console, consola); }
  return { tick: (iso) => conHora(iso, async () => { const c = { error: console.error, log: console.log }; console.log = () => {}; console.error = () => {}; try { await latido(); } finally { Object.assign(console, c); } }) };
}
const item = (o) => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', rodado: '', talle: '', color: '', stock_actual: '0', stock_minimo: '2', ...o });
const muchos = (n, o = () => ({})) => Array.from({ length: n }, (_, i) => item({ marca: `Marca${String(i).padStart(2, '0')}`, modelo: 'M', ...o(i) }));

sim.correr([
  ['REPORTES_ACTIVOS: se lee sin importar espacios ni mayusculas', async () => {
    for (const [v, esperado] of [[' true ', true], ['TRUE', true], ['true', true], ['', false], [undefined, false], ['si', false]]) {
      if (v === undefined) delete process.env.REPORTES_ACTIVOS; else process.env.REPORTES_ACTIVOS = v;
      assert.strictEqual(R.activo(), esperado, String(v));
    }
    delete process.env.REPORTES_ACTIVOS;
  }],

  ['la alerta de stock bajo: el texto exacto, con su renglon en blanco antes del pie', async () => {
    const txt = R.armarAlerta([item({ marca: 'Raleigh', modelo: 'Mojave & <Pro>', rodado: '29', talle: '17', color: 'Negro', stock_actual: '1', stock_minimo: '3' })], '08-10-2026');
    assert.strictEqual(txt, '⚠️ <b>Stock bajo — 08-10-2026</b>\n\n• Raleigh Mojave &amp; &lt;Pro&gt; R29 T17 Negro: 1 (mín 3)\n\n👇 Revisar y reponer');
    assert.strictEqual(R.armarAlerta([], 'x'), null);
    // el signo ">" del nombre se escapa tambien
    assert.match(R.armarAlerta([item({ modelo: 'A>B' })], 'x'), /Bell A&gt;B: 0/);
  }],

  ['la alerta corta en 10 renglones y dice cuantos faltan: con exactamente 10 no dice nada, con 11 dice "…y 1 más"', async () => {
    const diez = R.armarAlerta(muchos(10), 'd');
    assert.strictEqual(diez.split('\n').filter(l => l.startsWith('•')).length, 10);
    assert.ok(!diez.includes('…y'));
    const once = R.armarAlerta(muchos(11), 'd');
    assert.strictEqual(once.split('\n').filter(l => l.startsWith('•')).length, 10);
    assert.ok(once.includes('\n…y 1 más\n'));
    assert.ok(R.armarAlerta(muchos(13), 'd').includes('…y 3 más'));
    assert.ok(once.endsWith('\n\n👇 Revisar y reponer'));
  }],

  ['el stock bajo agrupa por variante exacta (sin importar espacios ni mayusculas) y NO mezcla marca+modelo que suman lo mismo; el minimo 0 y el stock negativo no avisan; sale ordenado', async () => {
    // "ab"+"c" y "a"+"bc" son variantes distintas
    const distintas = R.stockBajo([item({ marca: 'ab', modelo: 'c' }), item({ marca: 'a', modelo: 'bc' })]);
    assert.strictEqual(distintas.length, 2);
    // la misma variante escrita con espacios y mayusculas distintas suma junta: 1 + 1 = 2, el minimo es 3
    const juntas = R.stockBajo([item({ marca: ' Bell ', modelo: 'Casco', stock_actual: '1', stock_minimo: '3' }), item({ marca: 'bell', modelo: ' casco', stock_actual: '1', stock_minimo: '2' })]);
    assert.strictEqual(juntas.length, 1);
    assert.deepStrictEqual([juntas[0].actual, juntas[0].minimo], [2, 3]);
    // minimo 0 con stock negativo (un dato mal cargado): no es "bajo"
    assert.deepStrictEqual(R.stockBajo([item({ stock_actual: '-2', stock_minimo: '0' })]), []);
    // filas sin tipo, vacias o nulas se ignoran
    assert.deepStrictEqual(R.stockBajo([item({ tipo: '', marca: 'Sin tipo' }), null, undefined, { marca: 'X', stock_minimo: '5' }]), []);
    // ordenado por marca y modelo
    const orden = R.stockBajo([item({ marca: 'Zeta', modelo: 'a' }), item({ marca: 'Alfa', modelo: 'z' }), item({ marca: 'Alfa', modelo: 'b' })]);
    assert.deepStrictEqual(orden.map(g => `${g.marca} ${g.modelo}`), ['Alfa b', 'Alfa z', 'Zeta a']);
  }],

  ['el reporte diario: el texto EXACTO con ventas, con el total, con stock bajo y su pie', async () => {
    const stock = [
      { tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Mojave', stock_actual: '2', stock_minimo: '1' },
      { tipo: 'bicicleta', marca: 'raleigh', modelo: 'MOJAVE', stock_actual: '1', stock_minimo: '1' },
      { tipo: 'bicicleta', marca: 'Trek', modelo: 'Loki', stock_actual: '1', stock_minimo: '1' },
      { tipo: 'cuadro', marca: 'Raleigh', modelo: 'C29', stock_actual: '3', stock_minimo: '0' },
      item({ marca: 'Bell', modelo: 'Casco', stock_actual: '1', stock_minimo: '4' }),
      item({ marca: 'Bell', modelo: 'Casco', stock_actual: '0', stock_minimo: '0' }),
      item({ marca: 'Cateye', modelo: 'Luz', stock_actual: '5', stock_minimo: '1' }),
    ];
    const ventas = [{ tipo: 'bicicleta', precio: '$300.000' }, { tipo: 'accesorio', precio: '15000' }, { tipo: 'accesorio', precio: '1.145.000,50' }];
    assert.strictEqual(R.armarReporte(stock, ventas, '08-10-2026'), [
      '🚲 <b>Reporte diario Bicicletería</b>', '📅 08-10-2026', '━━━━━━━━━━', '💰 <b>Ventas de hoy</b>',
      '• 3 venta(s): 1 bici(s), 2 accesorio(s)', '• Total: $1.460.001',
      '', '📦 <b>Stock</b>', '• Bicicletas: 4 uds (2 modelos)', '• Cuadros: 3 uds', '• Accesorios: 6 uds (2 modelos)', '',
      '⚠️ <b>Stock bajo: 1</b>', '• Bell Casco: 1/4', '', '🤖 Reporte automático',
    ].join('\n'));
  }],

  ['el reporte diario: sin ventas, sin poder leerlas y con ventas sin precio (no hay renglon de total); sin stock bajo lo dice', async () => {
    const stock = [{ tipo: 'bicicleta', marca: 'Trek', modelo: 'Loki', stock_actual: '1', stock_minimo: '1' }];
    const sin = R.armarReporte(stock, [], 'd');
    assert.ok(sin.includes('💰 <b>Ventas de hoy</b>\n• Sin ventas hoy\n\n📦 <b>Stock</b>\n'));
    assert.ok(sin.includes('\n\n✅ Sin stock bajo\n\n🤖 Reporte automático'));
    const nulo = R.armarReporte(stock, null, 'd');
    assert.ok(nulo.includes('💰 <b>Ventas de hoy</b>\n• No pude leer las ventas de la planilla\n\n'));
    const sinPrecio = R.armarReporte(stock, [{ tipo: 'bicicleta', precio: '' }, { tipo: 'bicicleta', precio: 'a convenir' }], 'd');
    assert.ok(sinPrecio.includes('• 2 venta(s): 2 bici(s), 0 accesorio(s)\n\n📦'));
    assert.ok(!sinPrecio.includes('Total'));
    // las filas nulas del stock no rompen
    assert.ok(R.armarReporte([null, ...stock], [], 'd').includes('• Bicicletas: 1 uds (1 modelos)'));
  }],

  ['el reporte corta el stock bajo en 5 renglones: con exactamente 5 no dice "…y N más", con 8 dice "…y 3 más"', async () => {
    const cinco = R.armarReporte(muchos(5), [], 'd');
    assert.strictEqual(cinco.split('\n').filter(l => l.startsWith('• Marca')).length, 5);
    assert.ok(!cinco.includes('…y'));
    assert.ok(cinco.includes('⚠️ <b>Stock bajo: 5</b>\n• Marca00 M: 0/2\n'));
    const ocho = R.armarReporte(muchos(8), [], 'd');
    assert.strictEqual(ocho.split('\n').filter(l => l.startsWith('• Marca')).length, 5);
    assert.ok(ocho.includes('\n…y 3 más\n\n🤖 Reporte automático'));
  }],

  ['los modelos del reporte cuentan modelos DISTINTOS (sin mirar mayusculas)', async () => {
    const dos = R.armarReporte([item({ tipo: 'bicicleta', marca: 'A', modelo: 'B', stock_actual: '1', stock_minimo: '0' }), item({ tipo: 'bicicleta', marca: 'a', modelo: 'b', stock_actual: '1', stock_minimo: '0' }), item({ tipo: 'bicicleta', marca: 'A', modelo: 'C', stock_actual: '1', stock_minimo: '0' })], [], 'd');
    assert.ok(dos.includes('• Bicicletas: 3 uds (2 modelos)'));
  }],

  ['ventasDeFilas: la primera fila es el encabezado y no cuenta, aunque empiece con la fecha', async () => {
    const filas = [['08-10-2026 encabezado raro', 'x'], ['08-10-2026 10:00:00', 'ana']];
    assert.deepStrictEqual(R.ventasDeFilas(filas, '08-10-2026', 'bicicleta').map(v => v.nombre), ['ana']);
  }],

  ['ventasDelDia pide cada hoja con su permiso y su tope de 20 segundos', async () => {
    await sim.planilla({ VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    const pedidos = [];
    const get = axios.get;
    axios.get = async (url, o) => { pedidos.push([url.split('/values/')[1].split('?')[0], o]); return get(url, o); };
    try { await R.ventasDelDia({ getToken: async () => 'tok-de-prueba', SHEET_ID }, '08-10-2026'); } finally { axios.get = get; }
    assert.deepStrictEqual(pedidos.sort((a, b) => a[0].localeCompare(b[0])), [
      ['VENTAS_ACCESORIOS!A:G', { headers: { Authorization: 'Bearer tok-de-prueba' }, timeout: 20000 }],
      ['VENTAS_BICICLETAS!A:G', { headers: { Authorization: 'Bearer tok-de-prueba' }, timeout: 20000 }],
    ]);
  }],

  ['vista: si Google contesta con un error sin cuerpo o sin "error", igual da el reporte y deja el motivo (el del error)', async () => {
    await sim.planilla({ STOCK: [] });
    const get = axios.get;
    let v;
    for (const e of [Object.assign(new Error('Sin cuerpo'), { response: { status: 500 } }), Object.assign(new Error('Cuerpo vacio'), { response: { data: {} } })]) {
      axios.get = async (url, o) => { if (/VENTAS_/.test(url)) throw e; return get(url, o); };
      let dicho;
      try { dicho = await conConsola(async () => { v = await R.vista(dep()); }); } finally { axios.get = get; }
      assert.match(v.reporte, /No pude leer las ventas de la planilla/);
      assert.strictEqual(dicho.error[0], `[reportes] no pude leer las ventas: ${e.message}`);
    }
  }],

  ['el reloj de las 22 h: manda a las 22:00 justas (no 1 minuto despues) y deja de mandar a los 30 minutos justos', async () => {
    await sim.planilla({ STOCK: [item({ stock_actual: '0', stock_minimo: '3' })], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    const enviados = [];
    const { tick } = prendidos(async (a, texto) => { enviados.push(texto); return { ok: true }; });
    await tick('2026-10-08T00:59:00Z');           // 21:59: todavia no
    assert.strictEqual(enviados.length, 0);
    await tick('2026-10-09T01:00:00Z');           // 22:00 justo: el reporte (la alerta es a las 22:05)
    assert.strictEqual(enviados.length, 1);
    assert.match(enviados[0], /Reporte diario/);
    // otro dia: el reporte ya no entra a los 22:30 justos (30 min), pero la alerta (22:05 + 30 = 22:35) si
    const dos = [];
    const otro = prendidos(async (a, texto) => { dos.push(texto); return { ok: true }; });
    await otro.tick('2026-10-10T01:30:00Z');       // 22:30: el reporte ya no, la alerta si
    assert.strictEqual(dos.length, 1);
    assert.match(dos[0], /Stock bajo/);
    const tres = [];
    const ultimo = prendidos(async (a, texto) => { tres.push(texto); return { ok: true }; });
    await ultimo.tick('2026-10-11T01:35:00Z');     // 22:35: ya ninguna de las dos
    assert.strictEqual(tres.length, 0);
    // a las 21:00 de otro dia tampoco (la hora de la tarde no cuenta aunque los minutos coincidan)
    await ultimo.tick('2026-10-11T00:00:00Z');
    assert.strictEqual(tres.length, 0);
  }],

  ['el reloj de las 22 h: si no hay nada pendiente no lee la planilla ni arma el reporte', async () => {
    await sim.planilla({ STOCK: [], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    const { tick } = prendidos(async () => ({ ok: true }));
    sim.llamadas.length = 0;
    await tick('2026-10-08T15:00:00Z');            // 12:00 del 08/10: no toca
    assert.strictEqual(sim.llamadas.length, 0, 'ni una lectura');
  }],
]);
