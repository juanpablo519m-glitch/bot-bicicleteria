'use strict';
// server.js: lo que dejaba escapar la mutacion (Stryker, 07/12/2026). /pandora-data y /reportes/vista sin el encabezado "Authorization" NUNCA entran, sea cual sea el secreto del
// servicio: aunque el secreto fuera justo un texto de relleno como "Stryker was here!", la falta del encabezado no vale como ese texto. Express de verdad en un puerto libre de la
// PC (sin salir a internet), planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js sf-botnode-server
const assert = require('assert');
const http = require('http');
const realRequest = http.request;          // el de verdad, ANTES de que el simulador lo bloquee: para hablar con NUESTRO servidor
const expressReal = require('express');
const sim = require('./simulador');

Object.assign(process.env, { CM_SECRET: 'secreto-cm-de-prueba', PANDORA_SECRET: 'secreto-pandora-de-prueba' });

// express de verdad, pero escuchando en un puerto libre de la PC y avisando cuando termina el arranque (el callback de listen es async)
let servidor, arranque;
require.cache[require.resolve('express')].exports = Object.assign(function () {
  const app = expressReal();
  app.listen = (puerto, alArrancar) => {
    arranque = new Promise((ok, mal) => { servidor = http.createServer(app).listen(0, '127.0.0.1', () => alArrancar().then(ok, mal)); });
    return servidor;
  };
  return app;
}, expressReal);

const pedir = (ruta, headers = {}) => new Promise((ok, mal) => {
  const req = realRequest({ host: '127.0.0.1', port: servidor.address().port, method: 'GET', path: ruta, headers }, (res) => {
    let texto = '';
    res.on('data', (d) => { texto += d; });
    res.on('end', () => ok({ status: res.statusCode, texto }));
  });
  req.on('error', mal);
  req.setTimeout(4000, () => req.destroy(new Error('el servidor no contesto en 4 s (colgado)')));
  req.end();
});
const bici = o => ({ tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Mojave', numero_serie: 'B01', ubicacion: 'local', stock_actual: 1, stock_minimo: 1, estado_unidad: 'disponible', precio_max: 300000, ...o });
const { state } = require('../lib/sheets');

sim.correr([
  ['sin el encabezado Authorization no se entra a /pandora-data ni a /reportes/vista, ni siquiera si el secreto del servicio fuera un texto de relleno (y con el secreto bueno SI se entra)', async () => {
    await sim.planilla({ STOCK: [bici()], USUARIOS: [{ telegram_id: 11, nombre: 'Juan Pablo', rol: 'administrador', activo: 'TRUE' }] });
    state.cacheReady = false;
    const reportes = require('../lib/reportes'), iniciar = reportes.iniciarReportes;
    reportes.iniciarReportes = () => {};
    const intervalo = global.setInterval;
    global.setInterval = () => ({ unref() {} });
    const alProceso = process.on;
    process.on = function (ev, fn, ...resto) { return ev === 'SIGTERM' ? process : alProceso.call(this, ev, fn, ...resto); };
    const guardado = { log: console.log, error: console.error };
    console.log = () => {}; console.error = () => {};
    try { require('../server.js'); await arranque; } finally { global.setInterval = intervalo; reportes.iniciarReportes = iniciar; process.on = alProceso; Object.assign(console, guardado); }
    process.env.PANDORA_SECRET = 'Stryker was here!';
    for (const ruta of ['/pandora-data', '/reportes/vista']) {
      const sin = await pedir(ruta);
      assert.deepStrictEqual([sin.status, sin.texto], [401, '{"error":"Unauthorized"}'], `${ruta} sin encabezado`);
      const con = await pedir(ruta, { authorization: 'Bearer Stryker was here!' });
      assert.strictEqual(con.status, 200, `${ruta} con el secreto bueno`);
    }
    servidor.close();
    process.env.PANDORA_SECRET = 'secreto-pandora-de-prueba';
  }],
]);
