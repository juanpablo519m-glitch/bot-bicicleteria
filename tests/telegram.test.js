'use strict';
// Pruebas de lib/telegram.js: enviar mensajes (con el reintento en texto plano), el webhook, el menu y el freno de mensajes.
// Telegram es el de mentira (tests/simulador.js). Correr desde bot-node:  node tests/telegram.test.js
const assert = require('assert');
const sim = require('./simulador');
const axios = require('axios');
const { tgPost, tgSend, tgAnswer, asegurarWebhook, webhookAlArrancar, mainMenu, rateLimit } = require('../lib/telegram');

const WEBHOOK = process.env.WEBHOOK_URL;
const SECRETO = process.env.WEBHOOK_SECRET;                                // (lo pone tests/simulador.js)
const BIEN = () => ({ url: WEBHOOK, allowed_updates: ['message', 'callback_query'] });
const registros = () => sim.llamadas.filter(l => l.url.endsWith('/setWebhook'));
const postSim = axios.post, getSim = axios.get;
const restaurar = () => { axios.post = postSim; axios.get = getSim; };
const rechazo = (status, description, message = 'Request failed') => Object.assign(new Error(message), { response: status ? { status, data: { description } } : undefined });
/** Anota lo que sale por console.error / console.warn / console.log mientras corre fn. */
async function conConsola(fn) {
  const guardado = { error: console.error, warn: console.warn, log: console.log }, dicho = { error: [], warn: [], log: [] };
  for (const k of Object.keys(dicho)) console[k] = (...a) => dicho[k].push(a.join(' '));
  try { await fn(); } finally { Object.assign(console, guardado); }
  return dicho;
}

sim.correr([
  ['tgPost devuelve lo que contesta Telegram; si falla, null y el motivo en el log (el de Telegram, o el del error si no hubo respuesta)', async () => {
    assert.deepStrictEqual(await tgPost('sendPhoto', { chat_id: '1' }), { ok: true, result: true });
    let r;
    axios.post = async () => { throw rechazo(403, 'bot was blocked by the user'); };
    const a = await conConsola(async () => { r = await tgPost('sendPhoto', {}); });
    assert.strictEqual(r, null);
    assert.match(a.error[0], /\[tg\] sendPhoto: bot was blocked by the user/);
    axios.post = async () => { throw new Error('socket hang up'); };
    const b = await conConsola(async () => { r = await tgPost('sendPhoto', {}); });
    assert.strictEqual(r, null);
    assert.match(b.error[0], /sendPhoto: socket hang up/);
    restaurar();
  }],

  ['tgSend manda HTML con su teclado; sin teclado no manda el campo; tgAnswer contesta el boton', async () => {
    await sim.planilla({});
    await tgSend(7, 'Hola <b>mundo</b>', [[{ text: 'Menu', callback_data: 'main_menu' }]]);
    await tgSend(8, 'Sin teclado');
    const [a, b] = sim.telegram.enviados;
    assert.deepStrictEqual([a.chat_id, a.parse_mode, a.reply_markup.inline_keyboard[0][0].callback_data], ['7', 'HTML', 'main_menu']);
    assert.strictEqual('reply_markup' in b, false);
    assert.deepStrictEqual(await tgAnswer('cb1'), { ok: true, result: true });
  }],

  ['si Telegram rechaza el HTML (400 "parse entities") el mensaje se reintenta como texto plano, con el mismo teclado, y no se pierde', async () => {
    const llamadas = [];
    axios.post = async (url, body) => {
      llamadas.push(body);
      if (body.parse_mode) throw rechazo(400, "Bad Request: can't parse entities: Unsupported start tag at byte offset 5");
      return { data: { ok: true, result: { message_id: 1 } } };
    };
    const kb = [[{ text: 'Ver', callback_data: 'x' }]];
    let r;
    const dicho = await conConsola(async () => { r = await tgSend(7, 'Marca <b>A&amp;B</b> &lt;x&gt; &quot;hola&quot;', kb); });
    assert.deepStrictEqual(r, { ok: true, result: { message_id: 1 } });
    assert.strictEqual(llamadas.length, 2);
    assert.strictEqual(llamadas[1].text, 'Marca A&B <x> "hola"');
    assert.strictEqual(llamadas[1].parse_mode, undefined);
    assert.deepStrictEqual(llamadas[1].reply_markup.inline_keyboard, kb);
    assert.match(dicho.warn[0], /HTML rechazado/);
    // sin teclado y sin texto (null): va vacio, no revienta
    llamadas.length = 0;
    await conConsola(async () => { await tgSend(7, null); });
    assert.strictEqual(llamadas[1].text, '');
    assert.strictEqual('reply_markup' in llamadas[1], false);
    restaurar();
  }],

  ['cualquier otra falla al enviar devuelve null y queda en el log (un 400 que no es de HTML, un 429, o la red caida)', async () => {
    for (const [e, motivo] of [[rechazo(400, 'chat not found'), /chat not found/], [rechazo(429, 'Too Many Requests'), /Too Many Requests/], [rechazo(0, '', 'ECONNRESET'), /ECONNRESET/]]) {
      axios.post = async () => { throw e; };
      let r = 'sin tocar';
      const dicho = await conConsola(async () => { r = await tgSend(7, 'hola'); });
      assert.strictEqual(r, null);
      assert.match(dicho.error[0], motivo);
    }
    restaurar();
  }],

  // ── El secreto del webhook (18/11/2026): Telegram NO deja leer el secreto que tiene (getWebhookInfo no lo trae), solo volver a decirselo ──
  ['asegurarWebhook: el PRIMER control de cada arranque le dice a Telegram el secreto SIEMPRE, aunque la direccion y los botones ya esten bien', async () => {
    await sim.planilla({});
    sim.telegram.webhook = BIEN(); sim.telegram.secreto = null;            // como queda hoy en produccion: bien apuntado, pero registrado SIN secreto
    let r;
    const dicho = await conConsola(async () => { r = await asegurarWebhook(true); });
    assert.strictEqual(r, true);
    assert.strictEqual(registros().length, 1);
    assert.deepStrictEqual(registros()[0].body, { url: WEBHOOK, allowed_updates: ['message', 'callback_query'], secret_token: SECRETO });
    assert.strictEqual(sim.telegram.secreto, SECRETO, 'desde ahora Telegram manda el secreto en cada pedido');
    assert.deepStrictEqual(dicho.error, [], 'no estaba "mal": no es un error');
    assert.match(dicho.log[0], /\[webhook\] registrado con su secreto -> /);
    assert.ok(!dicho.log.join('\n').includes(SECRETO), 'el secreto no va al registro');
  }],

  ['asegurarWebhook: si ya apunta aca con los botones (y el secreto ya esta dicho), no toca nada (y al arrancar lo dice)', async () => {
    await sim.planilla({});
    sim.telegram.webhook = { url: WEBHOOK, allowed_updates: ['message', 'callback_query', 'inline_query'] };
    let r;
    const dicho = await conConsola(async () => { r = await asegurarWebhook(true); });
    assert.strictEqual(r, true);
    assert.match(dicho.log[0], /\[webhook\] OK/);
    assert.ok(!sim.llamadas.some(l => l.url.endsWith('/setWebhook')));
    // sin lista de tipos = Telegram entrega todos: esta bien; y si no es el arranque, no hace ruido
    sim.telegram.webhook = { url: WEBHOOK, allowed_updates: [] };
    const callado = await conConsola(async () => { r = await asegurarWebhook(); });
    assert.strictEqual(r, true);
    assert.deepStrictEqual(callado.log, []);
    assert.ok(!sim.llamadas.some(l => l.url.endsWith('/setWebhook')));
  }],

  ['asegurarWebhook: si Telegram no pudo entregar hace poco lo anota; un error viejo no', async () => {
    sim.telegram.webhook = { url: WEBHOOK, allowed_updates: ['message', 'callback_query'], last_error_date: Math.floor(Date.now() / 1000) - 60, last_error_message: 'Connection refused' };
    let dicho = await conConsola(async () => { await asegurarWebhook(); });
    assert.match(dicho.error[0], /no pudo entregar un mensaje: Connection refused/);
    sim.telegram.webhook = { url: WEBHOOK, allowed_updates: ['message', 'callback_query'], last_error_date: Math.floor(Date.now() / 1000) - 3600, last_error_message: 'viejo' };
    dicho = await conConsola(async () => { await asegurarWebhook(); });
    assert.deepStrictEqual(dicho.error, []);
  }],

  ['asegurarWebhook: si estaba borrado, apuntaba a otro lado o le faltaban los botones, lo restaura y lo deja anotado', async () => {
    for (const [info, esperado] of [
      [{}, /url: "\(vacia\)", tipos: todos/],
      [{ url: 'https://otro.example.invalid/x', allowed_updates: ['message', 'callback_query'] }, /otro\.example\.invalid/],
      [{ url: WEBHOOK, allowed_updates: ['message'] }, /tipos: message\)/],
    ]) {
      sim.telegram.webhook = info; sim.telegram.secreto = null;
      let r;
      const dicho = await conConsola(async () => { r = await asegurarWebhook(); });
      assert.strictEqual(r, true);
      assert.match(dicho.error[0], esperado);
      assert.match(dicho.log[0], /restaurado con su secreto/);
      assert.deepStrictEqual(sim.telegram.webhook, { url: WEBHOOK, allowed_updates: ['message', 'callback_query'] });
      assert.strictEqual(sim.telegram.secreto, SECRETO, 'restaurar es SIEMPRE con el secreto (sin el, el bot rechazaria a Telegram)');
    }
  }],

  ['asegurarWebhook: si Telegram cuenta que el bot le contesto 401 DESPUES de haberle dicho el secreto (alguien se lo cambio con el token), se lo vuelve a decir; un 401 de antes (los del arranque), otro error o uno viejo, no', async () => {
    await sim.planilla({});
    const real = Date.now, RECHAZO = 'Wrong response from the webhook: 401 Unauthorized';
    let ahora = real() + 3600 * 1000;                                       // una hora despues del ultimo registro (el de las pruebas de arriba)
    Date.now = () => ahora;
    try {
      const hace = (seg, mensaje) => ({ ...BIEN(), last_error_date: Math.floor(ahora / 1000) - seg, last_error_message: mensaje });
      const rechazoViejo = hace(60, RECHAZO);
      sim.telegram.webhook = rechazoViejo; sim.telegram.secreto = 'el-que-puso-otro';
      let r;
      const dicho = await conConsola(async () => { r = await asegurarWebhook(); });
      assert.strictEqual(r, true);
      assert.match(dicho.error[0], /no pudo entregar un mensaje: Wrong response from the webhook: 401/);
      assert.match(dicho.error[1], /\[webhook\] Telegram esta mandando un secreto que este bot rechaza \(401\)/);
      assert.match(dicho.log[0], /registrado con su secreto/);
      assert.strictEqual(sim.telegram.secreto, SECRETO);
      // 9 minutos despues Telegram sigue mostrando ESE mismo 401 (es de ANTES de decirle el secreto, como los del arranque): ya esta atendido, no se toca
      ahora += 9 * 60 * 1000;
      sim.telegram.webhook = rechazoViejo; sim.llamadas.length = 0;
      const callado = await conConsola(async () => { r = await asegurarWebhook(); });
      assert.deepStrictEqual(registros(), []);
      assert.ok(!callado.error.some(l => /rechaza \(401\)/.test(l)));
      // pero un 401 NUEVO (posterior al registro) si: se vuelve a decir
      sim.telegram.webhook = hace(30, RECHAZO);
      await conConsola(async () => { r = await asegurarWebhook(); });
      assert.strictEqual(registros().length, 1);
      // y tambien si el 401 es posterior al registro pero el control recien lo ve mucho despues (Telegram no contestaba): no se deja pasar por "viejo"
      ahora += 2 * 3600 * 1000;
      sim.telegram.webhook = hace(3600, RECHAZO); sim.llamadas.length = 0;
      const tarde = await conConsola(async () => { r = await asegurarWebhook(); });
      assert.strictEqual(registros().length, 1);
      assert.ok(!tarde.error.some(l => /no pudo entregar un mensaje/.test(l)), 'el aviso de "no pudo entregar" sigue siendo solo para lo reciente');
      assert.ok(tarde.error.some(l => /rechaza \(401\)/.test(l)));
      // un error reciente que NO es un rechazo del secreto, un 401 de antes del ultimo registro, uno sin fecha, o un numero que contiene 401: no se toca
      ahora += 3600 * 1000;
      for (const info of [hace(60, 'Connection timed out'), hace(7200, RECHAZO), { ...BIEN(), last_error_message: RECHAZO }, hace(60, 'Wrong response from the webhook: 502 Bad Gateway (id 14012)')]) {
        sim.telegram.webhook = info; sim.llamadas.length = 0;
        await conConsola(async () => { r = await asegurarWebhook(); });
        assert.strictEqual(r, true);
        assert.deepStrictEqual(registros(), [], info.last_error_message);
      }
    } finally { Date.now = real; }
  }],

  ['asegurarWebhook: si el secreto que rige cambia (falta la variable: rige el derivado), se registra el nuevo; con la variable de vuelta, el suyo', async () => {
    await sim.planilla({});
    sim.telegram.webhook = BIEN();
    delete process.env.WEBHOOK_SECRET;
    try {
      await conConsola(async () => { await asegurarWebhook(); });
      assert.strictEqual(registros().length, 1);
      assert.match(sim.telegram.secreto, /^[0-9a-f]{64}$/, 'nunca se registra SIN secreto');
      assert.notStrictEqual(sim.telegram.secreto, SECRETO);
    } finally { process.env.WEBHOOK_SECRET = SECRETO; }
    await conConsola(async () => { await asegurarWebhook(); });
    assert.strictEqual(sim.telegram.secreto, SECRETO);
    assert.strictEqual(registros().length, 2);
  }],

  ['asegurarWebhook: si decirle el secreto a Telegram FALLA, no queda por dicho: devuelve false y el control siguiente lo vuelve a intentar', async () => {
    await sim.planilla({});
    sim.telegram.webhook = BIEN();
    process.env.WEBHOOK_SECRET = 'otro-secreto-de-mentira-para-probar-que-se-reintenta';
    try {
      let r;
      axios.post = async () => { throw rechazo(502, 'Bad Gateway'); };
      const dicho = await conConsola(async () => { r = await asegurarWebhook(); });
      assert.strictEqual(r, false);
      assert.match(dicho.error[0], /no se pudo revisar: Bad Gateway/);
      restaurar();
      await conConsola(async () => { r = await asegurarWebhook(); });
      assert.strictEqual(r, true);
      assert.strictEqual(sim.telegram.secreto, 'otro-secreto-de-mentira-para-probar-que-se-reintenta');
    } finally { restaurar(); process.env.WEBHOOK_SECRET = SECRETO; }
    await conConsola(async () => { await asegurarWebhook(); });
    assert.strictEqual(sim.telegram.secreto, SECRETO);
  }],

  ['webhookAlArrancar: registra el webhook al arrancar; si Telegram no contesta, REINTENTA enseguida (hasta que sepa el secreto el bot no recibe nada) y avisa', async () => {
    await sim.planilla({});
    sim.telegram.webhook = BIEN();
    let r, dicho = await conConsola(async () => { r = await webhookAlArrancar([1, 1]); });
    assert.strictEqual(r, true);
    assert.deepStrictEqual(dicho.error, [], 'a la primera: sin reintentos');
    assert.match(dicho.log[0], /\[webhook\] OK/);
    // falla dos veces y a la tercera sale
    let intentos = 0;
    axios.get = async (...a) => { if (++intentos <= 2) throw new Error('getaddrinfo EAI_AGAIN'); return getSim(...a); };
    dicho = await conConsola(async () => { r = await webhookAlArrancar([1, 1]); });
    assert.strictEqual(r, true);
    assert.strictEqual(intentos, 3);
    assert.strictEqual(dicho.error.filter(l => /\[webhook\] se reintenta en 0.001 s/.test(l)).length, 2);
    // si no sale nunca, devuelve false despues del ultimo reintento (y queda el control de cada 10 min)
    intentos = 0;
    axios.get = async () => { intentos++; throw new Error('getaddrinfo EAI_AGAIN'); };
    dicho = await conConsola(async () => { r = await webhookAlArrancar([1]); });
    assert.strictEqual(r, false);
    assert.strictEqual(intentos, 2, 'el primer intento y un reintento por cada pausa');
    assert.strictEqual(dicho.error.filter(l => /se reintenta/.test(l)).length, 1);
    restaurar();
  }],

  ['asegurarWebhook: si no se puede revisar, devuelve false y dice por que (lo de Telegram, o el error)', async () => {
    let r;
    axios.get = async () => { throw rechazo(401, 'Unauthorized'); };
    let dicho = await conConsola(async () => { r = await asegurarWebhook(); });
    assert.strictEqual(r, false);
    assert.match(dicho.error[0], /no se pudo revisar: Unauthorized/);
    axios.get = async () => { throw new Error('timeout'); };
    dicho = await conConsola(async () => { r = await asegurarWebhook(); });
    assert.match(dicho.error[0], /no se pudo revisar: timeout/);
    restaurar();
  }],

  ['mainMenu: todos consultan; operador y aprobador ademas venden y transfieren; solo el administrador ve el panel; sin rol conocido, solo consulta', async () => {
    const textos = rol => mainMenu(rol).flat().map(b => b.callback_data);
    assert.deepStrictEqual(textos('administrador'), ['stock', 'venta_rapida', 'transf2', 'admin']);
    assert.deepStrictEqual(textos('aprobador'), ['stock', 'venta_rapida', 'transf2']);
    assert.deepStrictEqual(textos('operador'), ['stock', 'venta_rapida', 'transf2']);
    assert.deepStrictEqual(textos('curioso'), ['stock']);
  }],

  ['rateLimit: al mensaje 31 en un minuto frena; pasado el minuto empieza de nuevo; cada persona tiene su cuenta', async () => {
    const realNow = Date.now;
    let ahora = 1_000_000;
    Date.now = () => ahora;
    try {
      for (let i = 1; i <= 30; i++) assert.strictEqual(rateLimit('ana'), false, `mensaje ${i}`);
      assert.strictEqual(rateLimit('ana'), true);
      assert.strictEqual(rateLimit('beto'), false);
      ahora += 60_001;
      assert.strictEqual(rateLimit('ana'), false);
    } finally { Date.now = realNow; }
  }],
]);
