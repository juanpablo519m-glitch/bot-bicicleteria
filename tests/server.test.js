'use strict';
// server.js de punta a punta: arranca de verdad (express en un puerto local, sin salir a internet) con la planilla y Telegram de mentira
// (tests/simulador.js) y le pega a cada ruta: /health, /pandora-data, /reportes/vista y /webhook (y que /stock-report y /cm-write ya no existen); mas el arranque
// (cache, webhook, los dos intervalos) y los tres avisos FATAL de las variables que faltan. Correr desde bot-node:  node tests/server.test.js
const assert = require('assert');
const http = require('http');
const realRequest = http.request;          // el simulador bloquea http.request (sale a internet): este es el de verdad, para hablar con NUESTRO servidor
const cp = require('child_process');
const path = require('path');
const sim = require('./simulador');
const crypto = require('crypto');

const RAIZ = path.join(__dirname, '..');
Object.assign(process.env, { PANDORA_SECRET: 'secreto-de-prueba' });
const AUTH = { authorization: 'Bearer secreto-de-prueba' };
// El secreto del webhook (18/11/2026): Telegram lo manda en este encabezado en CADA pedido; sin el exacto, el bot no atiende nada.
const SECRETO_WEBHOOK = process.env.WEBHOOK_SECRET;                       // (lo pone tests/simulador.js)
const ENCABEZADO = 'x-telegram-bot-api-secret-token';
const TELEGRAM = { [ENCABEZADO]: SECRETO_WEBHOOK };
const start = (id, nombre, n = 1) => ({ update_id: n, message: { message_id: n, from: { id, first_name: nombre }, chat: { id }, text: '/start' } });
const bici = o => ({ tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Mojave', numero_serie: 'B01', ubicacion: 'local', stock_actual: 1, stock_minimo: 1, estado_unidad: 'disponible', precio_max: 300000, ...o });

// express de verdad, pero escuchando en un puerto libre de la propia PC y avisando cuando termina el arranque (el callback de listen es async)
const expressReal = require('express');
let servidor, arranque;
require.cache[require.resolve('express')].exports = Object.assign(function () {
  const app = expressReal();
  app.listen = (puerto, alArrancar) => {
    assert.ok(puerto, 'server.js escucha en el PORT de la configuracion');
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
  if (data) req.write(data);
  req.end();
});
async function conConsola(fn) {
  const guardado = { error: console.error, log: console.log }, dicho = { error: [], log: [] };
  for (const k of Object.keys(dicho)) console[k] = (...a) => dicho[k].push(a.join(' '));
  try { await fn(); } finally { Object.assign(console, guardado); }
  return dicho;
}
/** Corre fn como si fuera `horas` mas tarde (los pedidos rechazados se anotan uno por minuto: asi el de esta prueba es el que se anota). */
async function horasDespues(horas, fn) {
  const real = Date.now;
  Date.now = () => real() + horas * 3600 * 1000;
  try { await fn(); } finally { Date.now = real; }
}
const { cache, state } = require('../lib/sheets');
const intervalos = [];

sim.correr([
  ['arranca: carga el cache, deja el webhook bien puesto, programa la recarga cada 20 s y el control del webhook cada 10 min; los reportes quedan apagados', async () => {
    await sim.planilla({ STOCK: [bici()], USUARIOS: [{ telegram_id: 11, nombre: 'Juan Pablo', rol: 'administrador', activo: 'TRUE' }] });
    state.cacheReady = false;
    const guardado = global.setInterval;
    global.setInterval = (fn, ms) => { intervalos.push({ fn, ms }); return { unref() {} }; };
    // el primer registro del webhook tiene que ser el que REINTENTA (webhookAlArrancar): hasta que Telegram no sepa el secreto, el bot lo rechaza
    const telegramLib = require('../lib/telegram'), alArrancar = telegramLib.webhookAlArrancar;
    let registros = 0;
    telegramLib.webhookAlArrancar = (...a) => { registros++; assert.strictEqual(a.length, 0); return alArrancar(...a); };
    const dicho = await conConsola(async () => { require('../server.js'); await arranque; await sim.esperarRed(); });   // (el control del webhook no se espera: sale por su cuenta)
    global.setInterval = guardado;
    telegramLib.webhookAlArrancar = alArrancar;
    assert.strictEqual(registros, 1, 'al arrancar registra el webhook con reintentos');
    assert.ok(dicho.log.some(l => /Bot bicicletería en puerto \d+/.test(l)));
    assert.ok(dicho.log.some(l => /\[reportes\] APAGADOS/.test(l)));
    assert.strictEqual(state.cacheReady, true);
    assert.strictEqual(cache.stock.length, 1);
    assert.deepStrictEqual(intervalos.map(i => i.ms), [20000, 600000, 20000], 'la recarga, el webhook y el latido de las operaciones (lib/dueno.js)');
    assert.strictEqual(sim.telegram.webhook.url, process.env.WEBHOOK_URL, 'el webhook quedo apuntando al bot');
    assert.strictEqual(sim.telegram.secreto, SECRETO_WEBHOOK, 'y Telegram sabe el secreto que tiene que mandar en cada pedido');
    assert.ok(!dicho.error.some(l => /WEBHOOK_SECRET/.test(l)), 'con la variable puesta no hay ningun aviso');
    // los dos intervalos hacen lo suyo
    sim.llamadas.length = 0;
    await intervalos[0].fn();
    assert.ok(sim.llamadas.some(l => /\/values\/STOCK!/.test(l.url)), 'recarga el cache');
    sim.telegram.webhook = {}; sim.telegram.secreto = null;
    await conConsola(() => intervalos[1].fn());
    assert.strictEqual(sim.telegram.webhook.url, process.env.WEBHOOK_URL, 'y si el webhook aparece borrado, lo restaura');
    assert.strictEqual(sim.telegram.secreto, SECRETO_WEBHOOK, 'con su secreto');
  }],

  ['si FALTA la variable WEBHOOK_SECRET el servidor ARRANCA IGUAL (no deja al negocio sin bot), lo dice FUERTE en el registro y le registra a Telegram el secreto derivado', async () => {
    // server.js se carga una sola vez por proceso (arriba, con la variable puesta): este arranque va en un proceso aparte, con el mismo simulador (sin red).
    const hijo = [
      "const sim = require('./tests/simulador');",
      'delete process.env.WEBHOOK_SECRET;',
      "process.env.PORT = '0';",                                             // un puerto libre cualquiera de esta PC
      "require('./server.js');",
      '(async () => {',
      '  for (let i = 0; i < 500 && !sim.telegram.secreto; i++) await new Promise((r) => setTimeout(r, 10));',
      "  process.stdout.write('SECRETO_EN_TELEGRAM ' + /^[0-9a-f]{64}$/.test(String(sim.telegram.secreto)), () => process.exit(0));",
      '})();',
    ].join('\n');
    const r = cp.spawnSync(process.execPath, ['-e', hijo], { cwd: RAIZ, env: { ...process.env }, encoding: 'utf8', timeout: 30000 });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /Bot bicicletería en puerto \d+/, 'arranco');
    assert.match(r.stderr, /={20,}[\s\S]*ATENCION[\s\S]*WEBHOOK_SECRET[\s\S]*AUSENTE[\s\S]*el bot SIGUE ANDANDO[\s\S]*={20,}/, 'el aviso, entero y recuadrado');
    assert.ok(r.stderr.indexOf('ATENCION') >= 0 && !/FATAL/.test(r.stderr));
    assert.match(r.stdout, /SECRETO_EN_TELEGRAM true/, 'el webhook quedo registrado CON secreto: no queda abierto');
  }],

  ['GET /health contesta SOLO que esta vivo ({ ok: true }): ni si el cache esta listo ni cuantos usuarios, productos o movimientos hay (lo ve cualquiera desde internet)', async () => {
    const r = await pedir('GET', '/health');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.json, { ok: true });
    assert.strictEqual(r.texto, '{"ok":true}');
  }],

  ['GET /stock-report y POST /cm-write YA NO EXISTEN (21/12/2026): 404 aunque vengan con la clave, y no cargan el cache ni salen a la planilla', async () => {
    state.cacheReady = false;
    sim.llamadas.length = 0;
    process.env.CM_SECRET = 'valor-de-prueba';   // (la variable vieja, puesta: la ruta no tiene que volver por ella)
    try {
      for (const [metodo, ruta, opciones] of [['GET', '/stock-report', {}], ['GET', '/stock-report', { headers: AUTH }],
        ['POST', '/cm-write', { cuerpo: { secret: 'valor-de-prueba', data: [{ range: 'Dia01!A1:B1', values: [['a', 'b']] }] } }]]) {
        const r = await pedir(metodo, ruta, opciones);
        assert.strictEqual(r.status, 404, `${metodo} ${ruta}`);
        assert.ok(!/lowStock|updated|precio/.test(r.texto), 'no devuelve nada del stock ni de la planilla');
      }
    } finally { delete process.env.CM_SECRET; }
    assert.deepStrictEqual(sim.llamadas, [], 'no salio ni un pedido: ni a la planilla ni a Telegram');
    assert.strictEqual(state.cacheReady, false, 'ni siquiera cargo el cache');
  }],

  ['/pandora-data y /reportes/vista comparan la clave con crypto.timingSafeEqual (tiempo constante, no con !==): una del mismo largo no entra y la buena si', async () => {
    await sim.planilla({ STOCK: [bici()], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    const real = crypto.timingSafeEqual, vistos = [];
    crypto.timingSafeEqual = (a, b) => { vistos.push([a.toString(), b.toString()]); return real(a, b); };
    try {
      for (const ruta of ['/pandora-data', '/reportes/vista']) {
        vistos.length = 0;
        const mala = await pedir('GET', ruta, { headers: { authorization: 'Bearer secreto-de-pruebb' } });
        assert.deepStrictEqual([mala.status, vistos], [401, [['secreto-de-pruebb', 'secreto-de-prueba']]], ruta);
        vistos.length = 0;
        const buena = await pedir('GET', ruta, { headers: AUTH });
        assert.deepStrictEqual([buena.status, vistos], [200, [['secreto-de-prueba', 'secreto-de-prueba']]], ruta);
      }
    } finally { crypto.timingSafeEqual = real; }
  }],

  ['GET /pandora-data: sin el secreto (o con otro, o sin secreto configurado) 401', async () => {
    assert.strictEqual((await pedir('GET', '/pandora-data')).status, 401);
    assert.strictEqual((await pedir('GET', '/pandora-data', { headers: { authorization: 'Bearer otro' } })).status, 401);
    const secreto = process.env.PANDORA_SECRET;
    delete process.env.PANDORA_SECRET;
    try { assert.strictEqual((await pedir('GET', '/pandora-data', { headers: { authorization: 'Bearer undefined' } })).status, 401); } finally { process.env.PANDORA_SECRET = secreto; }
  }],

  ['GET /pandora-data: stock, movimientos pendientes y las ventas de hoy (hora Argentina); si no puede leer las ventas, la lista va vacia y queda en el log', async () => {
    const hoy = new Date().toLocaleDateString('en-GB', { timeZone: 'America/Argentina/Buenos_Aires' }).split('/').join('-');
    await sim.planilla({
      STOCK: [bici({ ficha_tecnica: 'Rodado 29' }), bici({ numero_serie: 'B02', ficha_tecnica: '' })],
      MOVIMIENTOS_PENDIENTES: [{ id_movimiento: 'MOV-1', tipo: 'entrada', estado: 'pendiente', descripcion_movimiento: 'entrada 2u B01', nombre_operador: 'Rafael', fecha_creacion: '01-10-2026 10:00:00' },
        { id_movimiento: 'MOV-2', tipo: 'salida', estado: 'aprobado' }],
      VENTAS_BICICLETAS: [{ fecha: `${hoy} 10:00:00`, nombre: 'Ana', descripcion: 'Mojave', precio: '300000', forma_pago: 'Efectivo', operador: 'Rafael' }],
      // (FORMATTED_VALUE: la planilla en es_AR devuelve los importes como TEXTO, con coma decimal y puntos de miles)
      VENTAS_ACCESORIOS: [{ fecha: `${hoy} 11:00:00`, nombre: 'Beto', descripcion: 'Casco', precio: '1250,5', forma_pago: 'Efectivo', operador: 'Rafael' }, { fecha: `${hoy} 12:00:00`, nombre: 'Cata', descripcion: 'Luz', precio: '$ 100.000', forma_pago: 'Tarjeta', operador: 'Rafael' }, { fecha: `${hoy} 13:00:00`, nombre: 'Dani', descripcion: 'Timbre', precio: '', forma_pago: 'Efectivo', operador: 'Rafael' }],
    });
    state.cacheReady = false;
    const r = await pedir('GET', '/pandora-data', { headers: AUTH });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.json.stock.map(p => [p.marca, p.descripcion]), [['Raleigh', 'Rodado 29'], ['Raleigh', '']]);
    assert.deepStrictEqual(r.json.movimientos_pendientes, [{ tipo: 'entrada', descripcion: 'entrada 2u B01', operador: 'Rafael', fecha: '01-10-2026 10:00:00' }]);
    // el precio va como NUMERO (Pandora hace Number(precio): con "1250,5" daba NaN y el total de ventas de hoy salia corto sin avisar)
    assert.deepStrictEqual(r.json.ventas_hoy.map(v => [v.tipo, v.nombre, v.precio]), [['bicicleta', 'Ana', 300000], ['accesorio', 'Beto', 1250.5], ['accesorio', 'Cata', 100000], ['accesorio', 'Dani', 0]]);
    sim.fallarLectura.add('VENTAS_BICICLETAS');
    let dicho2, r2;
    dicho2 = await conConsola(async () => { r2 = await pedir('GET', '/pandora-data', { headers: AUTH }); });
    assert.deepStrictEqual(r2.json.ventas_hoy, []);
    assert.ok(dicho2.error.some(l => /\[pandora-data ventas\]/.test(l)));
  }],

  ['GET /reportes/vista: sin el secreto 401; con el, como quedarian el reporte y la alerta (sin mandar nada); si algo revienta, 500 con el motivo', async () => {
    assert.strictEqual((await pedir('GET', '/reportes/vista')).status, 401);
    const secreto = process.env.PANDORA_SECRET;
    delete process.env.PANDORA_SECRET;
    try { assert.strictEqual((await pedir('GET', '/reportes/vista', { headers: { authorization: 'Bearer undefined' } })).status, 401); } finally { process.env.PANDORA_SECRET = secreto; }
    await sim.planilla({ STOCK: [bici({ stock_actual: 0, stock_minimo: 2, estado_unidad: 'vendido' })], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    const r = await pedir('GET', '/reportes/vista', { headers: AUTH });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.activo, false);
    assert.match(r.json.reporte, /Reporte diario/);
    assert.match(r.json.alerta, /Stock bajo/);
    assert.ok(!sim.telegram.enviados.length, 'solo mira: no manda nada');
    const reportes = require('../lib/reportes'), vista = reportes.vista;
    reportes.vista = async () => { throw new Error('se rompio todo'); };
    try { const mal = await pedir('GET', '/reportes/vista', { headers: AUTH }); assert.deepStrictEqual([mal.status, mal.json], [500, { error: 'se rompio todo' }]); } finally { reportes.vista = vista; }
  }],

  // ── EL /webhook SOLO LE CREE A TELEGRAM (18/11/2026) ───────────────────────────────────────────────────────────────────────────
  // Antes atendia cualquier POST: con la direccion y el id de un admin (los dos escritos en config.js, repo PUBLICO) cualquiera podia
  // hacerse pasar por el y, por ejemplo, aprobar un movimiento de stock. Ahora, sin el secreto que SOLO sabe Telegram, no se atiende nada.
  ['POST /webhook SIN el encabezado del secreto: 401, no se atiende NADA (ni un mensaje, ni una lectura de la planilla) y no contesta nada util', async () => {
    await sim.planilla({ USUARIOS: [{ telegram_id: 21, nombre: 'Rafael', rol: 'administrador', activo: 'TRUE' }] });
    state.cacheReady = false;
    sim.llamadas.length = 0;
    let r;
    const dicho = await conConsola(() => horasDespues(1, async () => { r = await pedir('POST', '/webhook', { cuerpo: start(21, 'Rafael') }); await sim.esperarRed(); }));
    assert.strictEqual(r.status, 401);
    assert.strictEqual(r.texto, 'Unauthorized', 'ni una pista de que es lo que falta');
    assert.strictEqual(sim.mensajesA(21).length, 0, 'el "mensaje del admin" inventado no entro');
    assert.deepStrictEqual(sim.llamadas, [], 'no salio ni un pedido: ni a Telegram ni a la planilla');
    assert.strictEqual(state.cacheReady, false, 'ni siquiera cargo el cache');
    assert.ok(dicho.error.some(l => /\[webhook\] RECHAZADO \(401\)/.test(l)), 'queda anotado');
    assert.strictEqual((await pedir('POST', '/webhook')).status, 401, 'sin cuerpo tampoco');
  }],

  ['POST /webhook con un encabezado MALO (otro, parecido, vacio, el nombre de la variable, o el secreto en otro lado): 401 y no se atiende nada', async () => {
    await sim.planilla({ USUARIOS: [{ telegram_id: 21, nombre: 'Rafael', rol: 'administrador', activo: 'TRUE' }] });
    sim.llamadas.length = 0;
    const malos = ['otro-secreto-cualquiera-que-no-es-el-del-bot', SECRETO_WEBHOOK + 'x', SECRETO_WEBHOOK.slice(0, -1), SECRETO_WEBHOOK.toUpperCase(), '', 'undefined', 'WEBHOOK_SECRET'];
    const dicho = await conConsola(() => horasDespues(2, async () => {
      for (const malo of malos) {
        const r = await pedir('POST', '/webhook', { headers: { [ENCABEZADO]: malo }, cuerpo: start(21, 'Rafael') });
        assert.deepStrictEqual([r.status, r.texto], [401, 'Unauthorized'], JSON.stringify(malo));
      }
      // el secreto bueno pero en otro lado (el cuerpo, la direccion, o Authorization) no vale: solo el encabezado de Telegram
      const enElCuerpo = await pedir('POST', '/webhook', { cuerpo: { ...start(21, 'Rafael'), secret_token: SECRETO_WEBHOOK, secret: SECRETO_WEBHOOK } });
      const enLaDireccion = await pedir('POST', `/webhook?secret_token=${SECRETO_WEBHOOK}`, { cuerpo: start(21, 'Rafael') });
      const enAuthorization = await pedir('POST', '/webhook', { headers: { authorization: `Bearer ${SECRETO_WEBHOOK}` }, cuerpo: start(21, 'Rafael') });
      assert.deepStrictEqual([enElCuerpo.status, enLaDireccion.status, enAuthorization.status], [401, 401, 401]);
      await sim.esperarRed();
    }));
    assert.strictEqual(sim.mensajesA(21).length, 0);
    assert.deepStrictEqual(sim.llamadas, []);
    assert.strictEqual(dicho.error.filter(l => /RECHAZADO \(401\)/.test(l)).length, 1, 'diez pedidos falsos seguidos = UN renglon en el registro (no lo inundan)');
    assert.ok(!dicho.error.join('\n').includes('otro-secreto-cualquiera'), 'lo que mando el de afuera no va al registro');
    assert.ok(!dicho.error.join('\n').includes(SECRETO_WEBHOOK), 'y el secreto tampoco');
  }],

  ['POST /webhook con el secreto BUENO (Telegram): contesta 200 al toque y despues atiende el mensaje (si el cache no estaba listo, lo carga antes)', async () => {
    await sim.planilla({ USUARIOS: [{ telegram_id: 21, nombre: 'Rafael', rol: 'administrador', activo: 'TRUE' }] });
    state.cacheReady = false;
    const r = await pedir('POST', '/webhook', { headers: TELEGRAM, cuerpo: start(21, 'Rafael', 1) });
    assert.strictEqual(r.status, 200);
    await sim.esperarRed();
    assert.match(sim.ultimo(21).text, /Hola <b>Rafael<\/b>/);
    // ya con el cache listo
    await pedir('POST', '/webhook', { headers: TELEGRAM, cuerpo: start(21, 'Rafael', 2) });
    await sim.esperarRed();
    assert.strictEqual(sim.mensajesA(21).length, 2);
  }],

  ['POST /webhook: un mensaje que rompe el bot no tira el servidor: se anota y sigue contestando', async () => {
    let r;
    const dicho = await conConsola(async () => {
      r = await pedir('POST', '/webhook', { headers: TELEGRAM, cuerpo: { update_id: 3, callback_query: {} } });     // sin "from": el bot revienta adentro
      await sim.esperarRed();
    });
    assert.strictEqual(r.status, 200);
    assert.ok(dicho.error.some(l => /\[webhook\] error:/.test(l)));
    assert.strictEqual((await pedir('GET', '/health')).status, 200);
  }],

  ['SIN la variable WEBHOOK_SECRET el bot sigue andando y el /webhook NO queda abierto: rige el secreto derivado, que el control le dice a Telegram', async () => {
    await sim.planilla({ USUARIOS: [{ telegram_id: 11, nombre: 'Juan Pablo', rol: 'administrador', activo: 'TRUE' }] });
    delete process.env.WEBHOOK_SECRET;
    try {
      await conConsola(() => intervalos[1].fn());                         // el control de cada 10 min nota que el secreto que rige cambio y lo registra
      const derivado = sim.telegram.secreto;
      assert.match(derivado, /^[0-9a-f]{64}$/);
      assert.notStrictEqual(derivado, SECRETO_WEBHOOK);
      let sin, conElViejo, conElDerivado;
      await conConsola(async () => {
        sin = await pedir('POST', '/webhook', { cuerpo: start(11, 'Juan Pablo', 50) });
        conElViejo = await pedir('POST', '/webhook', { headers: TELEGRAM, cuerpo: start(11, 'Juan Pablo', 51) });
        await sim.esperarRed();
      });
      assert.deepStrictEqual([sin.status, conElViejo.status], [401, 401]);
      assert.strictEqual(sim.mensajesA(11).length, 0, 'nadie entro');
      conElDerivado = await pedir('POST', '/webhook', { headers: { [ENCABEZADO]: derivado }, cuerpo: start(11, 'Juan Pablo', 52) });   // lo que mandaria Telegram
      await sim.esperarRed();
      assert.strictEqual(conElDerivado.status, 200);
      assert.match(sim.ultimo(11).text, /Hola <b>Juan Pablo<\/b>/, 'el negocio no se queda sin bot');
    } finally {
      process.env.WEBHOOK_SECRET = SECRETO_WEBHOOK;
      await conConsola(() => intervalos[1].fn());
    }
    assert.strictEqual(sim.telegram.secreto, SECRETO_WEBHOOK, 'y con la variable de vuelta, vuelve a regir la suya');
  }],

  ['si falta BOT_TOKEN, SHEET_ID o SA_EMAIL el servidor NO arranca y dice cual (FATAL, codigo 1)', async () => {
    for (const variable of ['BOT_TOKEN', 'SHEET_ID', 'SA_EMAIL']) {
      const r = cp.spawnSync(process.execPath, ['server.js'], { cwd: RAIZ, env: { ...process.env, [variable]: '' }, encoding: 'utf8', timeout: 20000 });
      assert.strictEqual(r.status, 1, `${variable}: ${r.stderr}`);
      assert.match(r.stderr, new RegExp(`FATAL: ${variable} no configurado`));
    }
  }],
]);
