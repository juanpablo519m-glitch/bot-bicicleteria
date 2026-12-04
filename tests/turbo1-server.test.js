'use strict';
// server.js de punta a punta, la parte que las pruebas de server.test.js dejaban sin mirar (04/12/2026, "turbo1": llevar server.js a 95 % o mas de Stryker):
//  - los tres FATAL del arranque, EN ESTE proceso (server.test.js los corre en un proceso aparte y Stryker no mide lo que pasa afuera): sin BOT_TOKEN, SHEET_ID
//    o SA_EMAIL dice cual falta y sale con 1; y que lo PRIMERO que carga es lib/red-espera (la espera de 10 s por intento de conexion);
//  - el cuerpo EXACTO de cada 401 (solo { error: 'Unauthorized' }, ni una pista mas);
//  - lo que /cm-write le manda a Google (la direccion, USER_ENTERED, el permiso y el tipo) y que un error de Google sin respuesta, sin cuerpo o sin mensaje
//    igual se contesta 500 con el motivo del error (y no cuelga el pedido);
//  - que /pandora-data recarga el cache SOLO si no estaba listo, y que el /webhook (con el secreto bueno) tambien;
//  - lo que le pasa a los reportes, y el SIGTERM de un deploy: engancha el evento SIGTERM y sale con el codigo que le pidieron.
// Express de verdad en un puerto libre de la PC (sin salir a internet), planilla y Telegram de mentira (tests/simulador.js); todo inventado.
// Correr desde bot-node:  node tests/correr.js turbo1-server
//
// VIVOS EQUIVALENTES (2): `req.headers.authorization || ''` de /pandora-data y de /reportes/vista (renglones 60 y 91). Sin el encabezado el token queda
// vacio o "Stryker was here!", y en los dos casos es distinto del secreto del servicio (que tiene que estar puesto y no vacio para entrar): 401 igual.
const assert = require('assert');
const http = require('http');
const realRequest = http.request;          // el de verdad, ANTES de que el simulador lo bloquee: para hablar con NUESTRO servidor
const net = require('net');
const path = require('path');
const expressReal = require('express');
const sim = require('./simulador');
const axios = require('axios');

const RAIZ = path.join(__dirname, '..');
Object.assign(process.env, { CM_SECRET: 'secreto-cm-de-prueba', PANDORA_SECRET: 'secreto-pandora-de-prueba' });
const AUTH = { authorization: 'Bearer secreto-pandora-de-prueba' };
const TELEGRAM = { 'x-telegram-bot-api-secret-token': process.env.WEBHOOK_SECRET };
const start = (id, nombre, n = 1) => ({ update_id: n, message: { message_id: n, from: { id, first_name: nombre }, chat: { id }, text: '/start' } });
const bici = o => ({ tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Mojave', numero_serie: 'B01', ubicacion: 'local', stock_actual: 1, stock_minimo: 1, estado_unidad: 'disponible', precio_max: 300000, ...o });

// express de verdad, pero escuchando en un puerto libre de la PC y avisando cuando termina el arranque (el callback de listen es async)
let servidor, arranque, puertoPedido;
require.cache[require.resolve('express')].exports = Object.assign(function () {
  const app = expressReal();
  app.listen = (puerto, alArrancar) => {
    puertoPedido = puerto;
    arranque = new Promise((ok, mal) => { servidor = http.createServer(app).listen(0, '127.0.0.1', () => alArrancar().then(ok, mal)); });
    return servidor;
  };
  return app;
}, expressReal);

const pedir = (metodo, ruta, { headers = {}, cuerpo } = {}) => new Promise((ok, mal) => {
  const data = cuerpo === undefined ? null : JSON.stringify(cuerpo);
  const req = realRequest({ host: '127.0.0.1', port: servidor.address().port, method: metodo, path: ruta,
    headers: { ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
    let texto = '';
    res.on('data', (d) => { texto += d; });
    res.on('end', () => { let json = null; try { json = JSON.parse(texto); } catch { /* no era json */ } ok({ status: res.statusCode, texto, json }); });
  });
  req.on('error', mal);
  req.setTimeout(4000, () => req.destroy(new Error('el servidor no contesto en 4 s (colgado)')));
  if (data) req.write(data);
  req.end();
});
async function conConsola(fn) {
  const guardado = { error: console.error, log: console.log }, dicho = { error: [], log: [] };
  for (const k of Object.keys(dicho)) console[k] = (...a) => dicho[k].push(a.join(' '));
  try { await fn(); } finally { Object.assign(console, guardado); }
  return dicho;
}
/** Carga server.js de nuevo (hay que sacarlo del cache, y la configuracion con el: toma las variables de ese momento) con process.exit de mentira que corta como el
 *  de verdad. Devuelve { codigo, error }: con que codigo pidio salir y lo que dijo por console.error. */
function cargarSinVariable(variable) {
  const reales = { exit: process.exit, error: console.error, valor: process.env[variable] };
  const resultado = { codigo: undefined, error: [] };
  process.env[variable] = '';
  delete require.cache[require.resolve('../server.js')];
  delete require.cache[require.resolve('../lib/config')];
  process.exit = (c) => { resultado.codigo = c; throw new Error('SALIDA-DE-MENTIRA'); };
  console.error = (...a) => resultado.error.push(a.join(' '));
  try { require('../server.js'); } catch (e) { if (e.message !== 'SALIDA-DE-MENTIRA') throw e; } finally {
    process.exit = reales.exit; console.error = reales.error; process.env[variable] = reales.valor;
    delete require.cache[require.resolve('../server.js')];
    delete require.cache[require.resolve('../lib/config')];
  }
  return resultado;
}
const { cache, state } = require('../lib/sheets');

sim.correr([
  ['sin BOT_TOKEN, SHEET_ID o SA_EMAIL el servidor NO sigue: dice cual falta (una sola vez, con ese texto) y sale con codigo 1; lo primero que carga es la espera de red', () => {
    const antes = net.getDefaultAutoSelectFamilyAttemptTimeout();
    assert.notStrictEqual(antes, 10000, 'precondicion: nadie la puso todavia en este proceso');
    for (const variable of ['BOT_TOKEN', 'SHEET_ID', 'SA_EMAIL']) {
      const r = cargarSinVariable(variable);
      assert.deepStrictEqual(r, { codigo: 1, error: [`FATAL: ${variable} no configurado`] }, variable);
    }
    assert.strictEqual(net.getDefaultAutoSelectFamilyAttemptTimeout(), 10000, 'server.js cargo lib/red-espera: cada intento de conexion espera 10 s');
  }],

  ['arranca (con las tres variables): escucha en el puerto de la configuracion y le pasa a los reportes TODO lo que necesitan', async () => {
    await sim.planilla({ STOCK: [bici()], USUARIOS: [{ telegram_id: 11, nombre: 'Juan Pablo', rol: 'administrador', activo: 'TRUE' }] });
    state.cacheReady = false;
    const reportes = require('../lib/reportes'), iniciar = reportes.iniciarReportes, pedidos = [];
    reportes.iniciarReportes = (...a) => { pedidos.push(a); };
    const intervalo = global.setInterval, puestos = [];
    global.setInterval = (fn, ms) => { puestos.push(ms); return { unref() {} }; };
    const alProceso = process.on, eventos = [];
    process.on = function (ev, fn, ...resto) { if (ev === 'SIGTERM') { eventos.push([ev, fn]); return process; } return alProceso.call(this, ev, fn, ...resto); };
    try { await conConsola(async () => { require('../server.js'); await arranque; }); } finally { global.setInterval = intervalo; reportes.iniciarReportes = iniciar; process.on = alProceso; }
    assert.strictEqual(puertoPedido, require('../lib/config').PORT, 'escucha en el PORT de la configuracion');
    assert.strictEqual(pedidos.length, 1, 'inicia los reportes una vez');
    assert.strictEqual(pedidos[0].length, 1);
    const a = pedidos[0][0], sheets = require('../lib/sheets');
    assert.deepStrictEqual(Object.keys(a).sort(), ['SHEET_ID', 'adminId', 'cache', 'getToken', 'refreshCache', 'state', 'tgSend']);
    assert.strictEqual(a.cache, sheets.cache);
    assert.strictEqual(a.state, sheets.state);
    assert.strictEqual(a.refreshCache, sheets.refreshCache);
    assert.strictEqual(a.getToken, sheets.getToken);
    assert.strictEqual(a.tgSend, require('../lib/telegram').tgSend);
    assert.strictEqual(a.SHEET_ID, process.env.SHEET_ID);
    assert.strictEqual(a.adminId, process.env.ADMIN_ID);
    assert.deepStrictEqual(puestos, [20000, 600000, 20000]);
    assert.deepStrictEqual(eventos.map(e => e[0]), ['SIGTERM'], 'se engancha al SIGTERM de un deploy');
    global.__sigterm = eventos[0][1];
  }],

  ['cada 401 contesta SOLO { error: "Unauthorized" }: /cm-write, /pandora-data y /reportes/vista, sin el secreto o con otro', async () => {
    for (const r of [await pedir('POST', '/cm-write', { cuerpo: { data: [] } }), await pedir('POST', '/cm-write', { cuerpo: { secret: 'otro', data: [] } }),
      await pedir('GET', '/pandora-data'), await pedir('GET', '/pandora-data', { headers: { authorization: 'Bearer otro' } }),
      await pedir('GET', '/reportes/vista'), await pedir('GET', '/reportes/vista', { headers: { authorization: 'Bearer otro' } })]) {
      assert.deepStrictEqual([r.status, r.json, r.texto], [401, { error: 'Unauthorized' }, '{"error":"Unauthorized"}']);
    }
  }],

  ['POST /cm-write bien armado le manda a Google la lista tal cual, USER_ENTERED, con el permiso del bot (Bearer) y como JSON', async () => {
    const post = axios.post, vistos = [];
    const datos = [{ range: 'Dia01!A1:B1', values: [['a', 'b']] }];
    try {
      axios.post = async (...a) => { vistos.push(a); return { data: { totalUpdatedCells: 7 } }; };
      const r = await pedir('POST', '/cm-write', { cuerpo: { secret: 'secreto-cm-de-prueba', data: datos } });
      assert.deepStrictEqual([r.status, r.json], [200, { ok: true, updated: 7 }]);
    } finally { axios.post = post; }
    assert.strictEqual(vistos.length, 1);
    const [url, cuerpo, opciones] = vistos[0];
    assert.match(url, /^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/[A-Za-z0-9_-]+\/values:batchUpdate$/);
    assert.deepStrictEqual(cuerpo, { valueInputOption: 'USER_ENTERED', data: datos });
    assert.deepStrictEqual(opciones, { headers: { Authorization: 'Bearer token-google-de-prueba', 'Content-Type': 'application/json' } });
  }],

  ['POST /cm-write con Google caido: el motivo de Google si lo dio; si no hubo respuesta, o vino sin cuerpo, o sin error, o sin mensaje, el del propio error; siempre 500 y queda en el registro', async () => {
    const post = axios.post;
    const datos = [{ range: 'Dia01!A1:B1', values: [['a', 'b']] }];
    const fallas = [
      [Object.assign(new Error('sin red'), {}), 'sin red'],
      [Object.assign(new Error('Request failed'), { response: { status: 502 } }), 'Request failed'],
      [Object.assign(new Error('Request failed'), { response: { data: {} } }), 'Request failed'],
      [Object.assign(new Error('Request failed'), { response: { data: { error: {} } } }), 'Request failed'],
      [Object.assign(new Error('Request failed'), { response: { data: { error: { message: 'cuota agotada' } } } }), 'cuota agotada'],
    ];
    try {
      for (const [error, motivo] of fallas) {
        axios.post = async () => { throw error; };
        let r;
        const dicho = await conConsola(async () => { r = await pedir('POST', '/cm-write', { cuerpo: { secret: 'secreto-cm-de-prueba', data: datos } }); });
        assert.deepStrictEqual([r.status, r.json], [500, { error: motivo }], motivo);
        assert.deepStrictEqual(dicho.error, [`[cm-write] ${motivo}`]);
      }
    } finally { axios.post = post; }
  }],

  ['GET /pandora-data recarga el cache SOLO si no estaba listo (con el cache listo, lo que cambio en la planilla despues no se ve hasta la recarga de cada 20 s)', async () => {
    await sim.planilla({ STOCK: [bici()], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    sim.hojas.STOCK.push(Object.values({ ...Object.fromEntries(sim.hojas.STOCK[0].map(h => [h, ''])), tipo: 'bicicleta', marca: 'Stark', modelo: 'Nueva', numero_serie: 'B77', stock_actual: 1 }));
    state.cacheReady = true;
    let r = await pedir('GET', '/pandora-data', { headers: AUTH });
    assert.deepStrictEqual(r.json.stock.map(p => p.marca), ['Raleigh'], 'cache listo: no recarga');
    state.cacheReady = false;
    r = await pedir('GET', '/pandora-data', { headers: AUTH });
    assert.deepStrictEqual(r.json.stock.map(p => p.marca), ['Raleigh', 'Stark'], 'cache sin cargar: lo carga antes de contestar');
    assert.strictEqual(state.cacheReady, true);
  }],

  ['POST /webhook con el secreto bueno y el cache listo NO lo recarga (atiende y nada mas)', async () => {
    await sim.planilla({ STOCK: [bici()], USUARIOS: [{ telegram_id: 21, nombre: 'Rafael', rol: 'administrador', activo: 'TRUE' }] });
    sim.hojas.STOCK.push(Object.values({ ...Object.fromEntries(sim.hojas.STOCK[0].map(h => [h, ''])), tipo: 'bicicleta', marca: 'Stark', modelo: 'Nueva', numero_serie: 'B77', stock_actual: 1 }));
    state.cacheReady = true;
    const r = await pedir('POST', '/webhook', { headers: TELEGRAM, cuerpo: start(21, 'Rafael', 7) });
    await sim.esperarRed();
    assert.strictEqual(r.status, 200);
    assert.match(sim.ultimo(21).text, /Hola <b>Rafael<\/b>/, 'lo atendio');
    assert.strictEqual(cache.stock.length, 1, 'sin recarga: el producto nuevo de la planilla todavia no esta en el cache');
  }],

  ['SIGTERM (un deploy): el que enganchamos deja de atender, cierra el servidor y sale con el codigo 0', async () => {
    const salidas = [], exit = process.exit;
    process.exit = (c) => { salidas.push(c); };
    let dicho;
    try { dicho = await conConsola(async () => { await global.__sigterm(); }); } finally { process.exit = exit; }
    assert.deepStrictEqual(salidas, [0], 'process.exit(0) al terminar');
    assert.ok(dicho.log.some(l => /^\[apagado\] me piden que pare/.test(l)));
    assert.strictEqual(servidor.listening, false, 'dejo de escuchar');
    require('../lib/atencion').reiniciar();
  }],
]);
