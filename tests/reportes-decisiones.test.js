'use strict';
// Reporte diario y alerta de stock bajo: las partes con la planilla y el reloj (vista, ventas del dia, el aviso de las 22 h) y las decisiones
// que faltaban de las puras. Planilla y Telegram de mentira (tests/simulador.js); el reloj tambien. Correr desde bot-node:
//   node tests/reportes-decisiones.test.js
const assert = require('assert');
const sim = require('./simulador');
const { cache, state, refreshCache, getToken } = require('../lib/sheets');
const R = require('../lib/reportes');

const SHEET_ID = process.env.SHEET_ID;
const RealDate = Date;
/** Corre fn con el reloj clavado en ese momento (UTC). Argentina es UTC-3: 01:01Z = 22:01 del dia anterior. */
async function conHora(iso, fn) {
  const fijo = new RealDate(iso).getTime();
  global.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fijo); } static now() { return fijo; } };
  try { return await fn(); } finally { global.Date = RealDate; }
}
const dep = (extra) => ({ cache, state, refreshCache, getToken, SHEET_ID, adminId: '1', ...extra });
const ventaB = (fecha, extra) => ({ fecha, nombre: 'Ana', descripcion: 'Mojave', precio: '300000', forma_pago: 'Efectivo', operador: 'Rafael', ...extra });
const stockBajoUno = { tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', numero_serie: 'A01', ubicacion: 'local', stock_actual: 0, stock_minimo: 3, estado_unidad: 'vendido' };
/** Anota lo que sale por console.log / console.error mientras corre fn. */
async function conConsola(fn) {
  const guardado = { error: console.error, log: console.log }, dicho = { error: [], log: [] };
  for (const k of Object.keys(dicho)) console[k] = (...a) => dicho[k].push(a.join(' '));
  try { await fn(); } finally { Object.assign(console, guardado); }
  return dicho;
}
/** Prende los reportes con un reloj que el test mueve y devuelve { tick, enviados }: tick(iso) corre el chequeo de cada minuto a esa hora. */
function prendidos(tgSend, extra) {
  process.env.REPORTES_ACTIVOS = 'true';
  const guardado = global.setInterval;
  let latido;
  global.setInterval = (fn, ms) => { assert.strictEqual(ms, 60000); latido = fn; return { unref() {} }; };
  const dicho = { log: [], error: [] };
  const consola = { error: console.error, log: console.log };
  console.log = (...a) => dicho.log.push(a.join(' ')); console.error = (...a) => dicho.error.push(a.join(' '));
  try { R.iniciarReportes(dep({ tgSend, ...extra })); }
  finally { global.setInterval = guardado; Object.assign(console, consola); }
  return { dicho, tick: (iso) => conHora(iso, async () => { const c = { error: console.error, log: console.log }; console.log = (...a) => dicho.log.push(a.join(' ')); console.error = (...a) => dicho.error.push(a.join(' ')); try { await latido(); } finally { Object.assign(console, c); } }) };
}

sim.correr([
  ['parsePrecio: un valor sin numero (solo un guion) da 0, no NaN', async () => {
    assert.strictEqual(R.parsePrecio('-'), 0);
    assert.strictEqual(R.parsePrecio(null), 0);
  }],

  ['armarAlerta y armarReporte sin stock (undefined) no revientan; un cuadro cuenta aparte de bicis y accesorios', async () => {
    assert.strictEqual(R.stockBajo(undefined).length, 0);
    assert.match(R.armarReporte(undefined, [], 'x'), /Bicicletas: 0 uds \(0 modelos\)/);
    const stock = [{ tipo: 'cuadro', marca: 'Raleigh', modelo: 'Cuadro 29', stock_actual: '2', stock_minimo: '0' }, { tipo: 'bicicleta', marca: 'Trek', modelo: 'X', stock_actual: '1', stock_minimo: '1' },
      { tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', stock_actual: '4', stock_minimo: '0' }];
    const txt = R.armarReporte(stock, [], 'x');
    assert.match(txt, /Cuadros: 2 uds/);
    assert.match(txt, /Accesorios: 4 uds \(1 modelos\)/);
  }],

  ['la alerta y el reporte nombran la variante completa (rodado, talle, color) y el reporte corta la lista de stock bajo en 5', async () => {
    const bici = { tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Mojave', rodado: '29', talle: '17', color: 'Negro', stock_actual: '0', stock_minimo: '2' };
    assert.match(R.armarAlerta([bici], 'x'), /• Raleigh Mojave R29 T17 Negro: 0 \(mín 2\)/);
    const muchos = Array.from({ length: 7 }, (_, i) => ({ tipo: 'accesorio', marca: 'M' + i, modelo: 'x', stock_actual: '0', stock_minimo: '1' }));
    const txt = R.armarReporte(muchos, [], 'x');
    assert.match(txt, /Stock bajo: 7/);
    assert.match(txt, /…y 2 más/);
    assert.doesNotMatch(txt, /Sin stock bajo/);
  }],

  ['ventasDelDia lee las dos hojas y deja solo las de ese dia (sin decir el dia: el de hoy en Argentina)', async () => {
    await sim.planilla({ VENTAS_BICICLETAS: [ventaB('08-10-2026 15:30:55'), ventaB('07-10-2026 10:00:00', { nombre: 'Viejo' })], VENTAS_ACCESORIOS: [ventaB('08-10-2026 16:00:00', { nombre: 'Beto' })] });
    const v = await R.ventasDelDia({ getToken, SHEET_ID }, '08-10-2026');
    assert.deepStrictEqual(v.map(x => [x.tipo, x.nombre]), [['bicicleta', 'Ana'], ['accesorio', 'Beto']]);
    // sin dia: el de hoy (reloj clavado a las 12:00 del 08/10/2026 en Argentina)
    const hoy = await conHora('2026-10-08T15:00:00Z', () => R.ventasDelDia({ getToken, SHEET_ID }));
    assert.strictEqual(hoy.length, 2);
    // hojas sin ventas: lista vacia, no error
    await sim.planilla({ VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    assert.deepStrictEqual(await R.ventasDelDia({ getToken, SHEET_ID }, '08-10-2026'), []);
  }],

  ['vista arma el reporte con las ventas de hoy y la alerta, sin mandar nada; si el cache no estaba listo lo carga primero', async () => {
    await sim.planilla({ STOCK: [stockBajoUno], VENTAS_BICICLETAS: [ventaB('08-10-2026 15:30:55')], VENTAS_ACCESORIOS: [] });
    state.cacheReady = false;
    const v = await conHora('2026-10-08T15:00:00Z', () => R.vista(dep()));
    assert.strictEqual(state.cacheReady, true);
    assert.strictEqual(v.dia, '08-10-2026');
    assert.match(v.reporte, /1 venta\(s\): 1 bici\(s\), 0 accesorio\(s\)/);
    assert.match(v.alerta, /Bell Casco: 0 \(mín 3\)/);
    assert.ok(!sim.telegram.enviados.length, 'vista no manda nada');
    // con el cache ya listo no lo recarga
    sim.llamadas.length = 0;
    await conHora('2026-10-08T15:00:00Z', () => R.vista(dep()));
    assert.ok(!sim.llamadas.some(l => /\/values\/STOCK/.test(l.url)));
  }],

  ['vista: si no puede leer las ventas lo dice en el reporte (no inventa "sin ventas") y deja el motivo en el log, el de Google o el del error', async () => {
    await sim.planilla({ STOCK: [stockBajoUno] });
    sim.fallarLectura.add('VENTAS_BICICLETAS');
    let v;
    let dicho = await conConsola(async () => { v = await conHora('2026-10-08T15:00:00Z', () => R.vista(dep())); });
    assert.match(v.reporte, /No pude leer las ventas/);
    assert.match(dicho.error[0], /no pude leer las ventas: simulador: fallo la lectura/);
    const axios = require('axios'), get = axios.get;
    axios.get = async () => { throw Object.assign(new Error('Request failed'), { response: { data: { error: { message: 'cuota agotada' } } } }); };
    try { dicho = await conConsola(async () => { v = await R.vista(dep()); }); } finally { axios.get = get; }
    assert.match(dicho.error[0], /no pude leer las ventas: cuota agotada/);
  }],

  ['REPORTES_ACTIVOS=true: a las 22:01 manda el reporte, a las 22:06 la alerta, una sola vez por dia, y a las 22:31 ya no', async () => {
    await sim.planilla({ STOCK: [stockBajoUno], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    const enviados = [];
    const { tick, dicho } = prendidos(async (a, texto) => { enviados.push([a, texto]); return { ok: true }; });
    assert.match(dicho.log[0], /ACTIVOS: reporte 22:00 y alerta 22:05 \(hora Argentina\) a 1/);
    await tick('2026-10-08T20:59:00Z');            // 17:59: nada
    assert.strictEqual(enviados.length, 0);
    await tick('2026-10-09T01:01:00Z');            // 22:01 del 08/10: el reporte (la alerta es a las 22:05)
    assert.deepStrictEqual(enviados.map(e => e[0]), ['1']);
    assert.match(enviados[0][1], /Reporte diario/);
    await tick('2026-10-09T01:03:00Z');            // otra vez antes de las 22:05: no repite el reporte ni adelanta la alerta
    assert.strictEqual(enviados.length, 1);
    await tick('2026-10-09T01:06:00Z');            // 22:06: la alerta
    assert.strictEqual(enviados.length, 2);
    assert.match(enviados[1][1], /Stock bajo/);
    await tick('2026-10-09T01:20:00Z');            // ya mandó los dos
    assert.strictEqual(enviados.length, 2);
    assert.ok(dicho.log.some(l => /reporte enviado \(08-10-2026\)/.test(l)));
    await tick('2026-10-09T02:00:00Z');            // 23:00: fuera de la ventana de 30 minutos
    assert.strictEqual(enviados.length, 2);
    await tick('2026-10-10T01:01:00Z');            // al dia siguiente, de nuevo
    assert.strictEqual(enviados.length, 3);
  }],

  ['REPORTES_ACTIVOS=true: sin stock bajo la alerta no se manda ("nada para avisar"); si Telegram no lo recibe queda anotado; un error no frena el reloj', async () => {
    await sim.planilla({ STOCK: [], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    let respuesta = null, falla = false;
    const enviados = [];
    const { tick, dicho } = prendidos(async (a, texto) => { if (falla) throw new Error('Telegram caido'); enviados.push(texto); return respuesta; });
    await tick('2026-10-09T01:06:00Z');            // llega tarde: los dos pendientes juntos
    assert.strictEqual(enviados.length, 1);        // solo el reporte; la alerta no tiene nada
    assert.ok(dicho.log.some(l => /reporte NO SE PUDO ENVIAR/.test(l)));
    assert.ok(dicho.log.some(l => /alerta: nada para avisar hoy/.test(l)));
    falla = true;
    await tick('2026-10-10T01:01:00Z');
    assert.ok(dicho.error.some(l => /\[reportes\] error: Telegram caido/.test(l)));
    // el dia se marco antes de mandar: no se repite en bucle cada minuto
    falla = false;
    await tick('2026-10-10T01:02:00Z');
    assert.strictEqual(enviados.length, 1);
  }],
]);
