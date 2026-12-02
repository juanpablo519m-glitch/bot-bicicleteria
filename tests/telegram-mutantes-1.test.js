'use strict';
// Pruebas de lib/telegram.js que atrapan los mutantes que se escapaban de Stryker (ola 5, 21/11/2026): el texto plano de reintento (con atributos en las
// etiquetas), cuando SI y cuando NO se reintenta, los topes de tiempo de las llamadas, el borde de los 11 minutos, el texto del menu y el borde del minuto
// del freno de mensajes. Telegram es el de mentira (tests/simulador.js). Correr desde bot-node:  node tests/telegram-mutantes-1.test.js
const assert = require('assert');
const sim = require('./simulador');
const axios = require('axios');
const { tgPost, tgSend, tgAnswer, asegurarWebhook, webhookAlArrancar, mainMenu, rateLimit } = require('../lib/telegram');

const postSim = axios.post, getSim = axios.get;
const restaurar = () => { axios.post = postSim; axios.get = getSim; };
const rechazo = (status, description, message = 'Request failed') => Object.assign(new Error(message), { response: status ? { status, data: { description } } : undefined });
async function conConsola(fn) {
  const guardado = { error: console.error, warn: console.warn, log: console.log }, dicho = { error: [], warn: [], log: [] };
  for (const k of Object.keys(dicho)) console[k] = (...a) => dicho[k].push(a.join(' '));
  try { await fn(); } finally { Object.assign(console, guardado); }
  return dicho;
}

sim.correr([
  ['el reintento en texto plano saca las etiquetas CON atributos (un link, un bloque de codigo con clase) y deja lo que no es una etiqueta de Telegram', async () => {
    const enviados = [];
    axios.post = async (url, body) => {
      enviados.push({ url, body });
      if (body.parse_mode) throw rechazo(400, "Bad Request: can't parse entities: Unsupported start tag");
      return { data: { ok: true } };
    };
    await conConsola(async () => { await tgSend(7, 'Mira <a href="https://example.invalid/x?a=1&amp;b=2">este link</a> y <pre class="lang-js">codigo</pre> y <span class="tg-spoiler">oculto</span> y <x>nada</x> y 3 < 4'); });
    restaurar();
    assert.strictEqual(enviados.length, 2);
    assert.strictEqual(enviados[1].body.text, 'Mira este link y codigo y oculto y <x>nada</x> y 3 < 4');
    assert.ok(enviados[1].url.endsWith('/sendMessage'), 'el reintento va al mismo sendMessage');
    assert.ok(enviados[0].url.endsWith('/sendMessage'));
  }],

  ['solo se reintenta cuando Telegram dice 400 Y "parse entities": un 400 de otra cosa o un "parse entities" que no es 400 se pierden sin repetir (una sola llamada)', async () => {
    for (const [status, motivo] of [[400, 'chat not found'], [500, "can't parse entities"], [429, 'Too Many Requests'], [400, 'message is too long']]) {
      let llamadas = 0;
      axios.post = async (url, body) => { llamadas++; throw rechazo(status, motivo); };
      let r = 'sin tocar';
      const dicho = await conConsola(async () => { r = await tgSend(7, 'hola'); });
      restaurar();
      assert.strictEqual(llamadas, 1, `${status} ${motivo}`);
      assert.strictEqual(r, null);
      assert.strictEqual(dicho.warn.length, 0);
      assert.strictEqual(dicho.error[0], `[tg] sendMessage: ${motivo}`, 'el aviso lleva su prefijo');
    }
  }],

  ['un error sin cuerpo de respuesta (el servidor corto: solo el estado) no rompe los avisos: se usa el mensaje del error', async () => {
    const sinCuerpo = (status, message) => Object.assign(new Error(message), { response: { status } });
    let r;
    axios.post = async () => { throw sinCuerpo(502, 'Bad Gateway sin cuerpo'); };
    let dicho = await conConsola(async () => { r = await tgPost('sendPhoto', {}); });
    assert.strictEqual(r, null);
    assert.match(dicho.error[0], /\[tg\] sendPhoto: Bad Gateway sin cuerpo/);
    dicho = await conConsola(async () => { r = await tgSend(7, 'hola'); });
    assert.strictEqual(r, null);
    assert.strictEqual(dicho.error[0], '[tg] sendMessage: Bad Gateway sin cuerpo');
    restaurar();
    axios.get = async () => { throw sinCuerpo(500, 'Telegram sin cuerpo'); };
    let ok;
    dicho = await conConsola(async () => { ok = await asegurarWebhook(); });
    restaurar();
    assert.strictEqual(ok, false);
    assert.match(dicho.error[0], /no se pudo revisar: Telegram sin cuerpo/);
  }],

  ['tgAnswer contesta el boton con su id y sin texto (para que Telegram deje de mostrar el relojito)', async () => {
    await sim.planilla({});
    await tgAnswer('cb-77');
    const l = sim.llamadas.filter(x => x.url.endsWith('/answerCallbackQuery')).pop();
    assert.deepStrictEqual(l.body, { callback_query_id: 'cb-77', text: '' });
  }],

  ['asegurarWebhook: las dos llamadas a Telegram llevan tope de 15 segundos (si no, un Telegram colgado dejaba al bot esperando para siempre)', async () => {
    await sim.planilla({});
    sim.telegram.webhook = { url: 'https://otro.example.invalid/x', allowed_updates: ['message', 'callback_query'] };
    const opciones = [];
    axios.get = async (url, o) => { opciones.push(['get', url.split('/').pop(), o]); return getSim(url, o); };
    axios.post = async (url, b, o) => { opciones.push(['post', url.split('/').pop(), o]); return postSim(url, b, o); };
    await conConsola(async () => { await asegurarWebhook(); });
    restaurar();
    assert.deepStrictEqual(opciones, [['get', 'getWebhookInfo', { timeout: 15000 }], ['post', 'setWebhook', { timeout: 15000 }]]);
  }],

  ['asegurarWebhook: el aviso de "estaba mal" nombra los tipos que tenia, separados por coma, y la direccion que tenia', async () => {
    await sim.planilla({});
    sim.telegram.webhook = { url: 'https://otro.example.invalid/x', allowed_updates: ['message', 'callback_query', 'inline_query'] };
    const dicho = await conConsola(async () => { await asegurarWebhook(); });
    assert.strictEqual(dicho.error[0], '[webhook] estaba mal (url: "https://otro.example.invalid/x", tipos: message,callback_query,inline_query): se restaura');
  }],

  ['asegurarWebhook: un error de entrega de hace JUSTO 11 minutos ya no es reciente (el borde es estricto)', async () => {
    await sim.planilla({});
    const real = Date.now;
    Date.now = () => 1_800_000_000_000;       // un instante redondo, en milisegundos
    try {
      const ahoraS = 1_800_000_000;
      const info = (hace) => ({ url: process.env.WEBHOOK_URL, allowed_updates: ['message', 'callback_query'], last_error_date: ahoraS - hace, last_error_message: 'Connection refused' });
      sim.telegram.webhook = info(11 * 60 - 1);
      let dicho = await conConsola(async () => { await asegurarWebhook(); });
      assert.ok(dicho.error.some(l => /no pudo entregar un mensaje: Connection refused/.test(l)), 'a los 10:59 si');
      sim.telegram.webhook = info(11 * 60);
      dicho = await conConsola(async () => { await asegurarWebhook(); });
      assert.ok(!dicho.error.some(l => /no pudo entregar un mensaje/.test(l)), 'a los 11:00 justos, no');
    } finally { Date.now = real; }
  }],

  ['asegurarWebhook: un 401 que Telegram fecha EN EL MISMO SEGUNDO en que se le dijo el secreto es de antes (el del arranque): no se vuelve a decir', async () => {
    await sim.planilla({});
    const real = Date.now;
    Date.now = () => 2_000_000_000_000;       // un instante redondo: el segundo del registro es exacto
    try {
      sim.telegram.webhook = { url: 'https://otro.example.invalid/x', allowed_updates: ['message', 'callback_query'] };   // mal apuntado: se registra ahora, en ese segundo
      await conConsola(async () => { await asegurarWebhook(); });
      const registros = () => sim.llamadas.filter(l => l.url.endsWith('/setWebhook')).length;
      const antes = registros();
      sim.telegram.webhook = { url: process.env.WEBHOOK_URL, allowed_updates: ['message', 'callback_query'], last_error_date: 2_000_000_000, last_error_message: 'Wrong response from the webhook: 401 Unauthorized' };
      await conConsola(async () => { await asegurarWebhook(); });
      assert.strictEqual(registros(), antes, 'el 401 del mismo segundo ya esta atendido');
      sim.telegram.webhook = { url: process.env.WEBHOOK_URL, allowed_updates: ['message', 'callback_query'], last_error_date: 2_000_000_001, last_error_message: 'Wrong response from the webhook: 401 Unauthorized' };
      Date.now = () => 2_000_000_100_000;
      await conConsola(async () => { await asegurarWebhook(); });
      assert.strictEqual(registros(), antes + 1, 'uno de un segundo despues si');
    } finally { Date.now = real; }
  }],

  ['webhookAlArrancar con sus pausas de siempre: si Telegram no contesta reintenta a los 5, 15, 30, 60 y 120 segundos y despues se rinde', async () => {
    const avisos = [];
    axios.get = async () => { throw new Error('Telegram no contesta'); };
    let r;
    const dicho = await conConsola(async () => {
      const p = webhookAlArrancar().then((x) => { r = x; });
      for (let i = 0; i < 20 && r === undefined; i++) { await new Promise(s => setImmediate(s)); await sim.correrDiferidos(); }
      await p;
    });
    restaurar();
    assert.strictEqual(r, false);
    for (const l of dicho.error) if (/se reintenta/.test(l)) avisos.push(l.match(/en (\d+) s/)[1]);
    assert.deepStrictEqual(avisos, ['5', '15', '30', '60', '120']);
  }],

  ['mainMenu: el texto exacto de cada boton y su orden', async () => {
    const texto = (rol) => mainMenu(rol).map(f => f.map(b => `${b.text}|${b.callback_data}`));
    assert.deepStrictEqual(texto('administrador'), [['📦 Consultar Stock|stock'], ['💰 Registrar Venta|venta_rapida'], ['🔄 Transferir Producto|transf2'], ['⚙️ Panel Admin|admin']]);
    assert.deepStrictEqual(texto('operador'), [['📦 Consultar Stock|stock'], ['💰 Registrar Venta|venta_rapida'], ['🔄 Transferir Producto|transf2']]);
    assert.deepStrictEqual(texto('aprobador'), texto('operador'));
    assert.deepStrictEqual(texto(undefined), [['📦 Consultar Stock|stock']]);
  }],

  ['rateLimit: pasado EXACTAMENTE el minuto todavia cuenta en la misma ventana (se reinicia recien despues)', async () => {
    const realNow = Date.now;
    let ahora = 5_000_000;
    Date.now = () => ahora;
    try {
      for (let i = 1; i <= 30; i++) assert.strictEqual(rateLimit('carla'), false, `mensaje ${i}`);
      ahora += 60_000;
      assert.strictEqual(rateLimit('carla'), true, 'a los 60 s justos sigue la misma ventana: el mensaje 31 se frena');
      ahora += 1;
      assert.strictEqual(rateLimit('carla'), false, 'a los 60,001 s empieza una ventana nueva');
    } finally { Date.now = realNow; }
  }],
]);
