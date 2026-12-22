'use strict';
const axios = require('axios');
const { TG, WEBHOOK_URL, BOT_TOKEN } = require('./config');
const { resolver: secretoDelWebhook } = require('./webhook-secreto');
const { enPartes } = require('./texto-largo');

// TOPE DE TIEMPO (ronda 3 del stock, 24/11/2026): un pedido a Telegram que no contesta no puede dejar colgado al que lo espera (antes no tenia tope:
// un aviso colgado dentro de la fila de un producto frenaba para siempre la venta de ese producto). 15 s, como getWebhookInfo y setWebhook.
const TOPE_TELEGRAM_MS = 15000;
async function tgPost(method, body) {
  try { return (await axios.post(`${TG}/${method}`, body, { timeout: TOPE_TELEGRAM_MS })).data; }
  catch (e) { console.error(`[tg] ${method}:`, e.response?.data?.description || e.message); return null; }
}
// Si Telegram rechaza el HTML (un "<" o "&" suelto en una marca, modelo, descripcion o nombre de cliente)
// el mensaje se perdia entero y el bot parecia colgado. Ahora se reintenta como texto plano, con el mismo
// teclado, y se anota el motivo exacto (simulacros 06/10/2026; mismo arreglo que Pandora).
function aTextoPlano(t) {
  return String(t == null ? '' : t)
    .replace(/<\/?(b|strong|i|em|u|ins|s|strike|del|code|pre|a|span|tg-spoiler|blockquote)(\s[^>]*)?>/gi, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}
/** Manda el texto con sus botones. Si no entra en un mensaje (lib/texto-largo.js) sale en varios, en orden, con los botones en el ultimo; devuelve lo que contesto ese. */
async function tgSend(chatId, text, kb) {
  const partes = enPartes(text);
  for (const parte of partes.slice(0, -1)) await mandarUno(chatId, parte);
  return mandarUno(chatId, partes[partes.length - 1], kb);
}
async function mandarUno(chatId, text, kb) {
  const b = { chat_id: String(chatId), text, parse_mode: 'HTML' };
  if (kb) b.reply_markup = { inline_keyboard: kb };
  try { return (await axios.post(`${TG}/sendMessage`, b, { timeout: TOPE_TELEGRAM_MS })).data; }
  catch (e) {
    const motivo = e.response?.data?.description || e.message;
    if (e.response?.status === 400 && /parse entities/i.test(motivo)) {
      console.warn(`[tg] sendMessage: HTML rechazado (${motivo}): va como texto plano`);
      const plano = { chat_id: b.chat_id, text: aTextoPlano(text) };
      if (b.reply_markup) plano.reply_markup = b.reply_markup;
      return tgPost('sendMessage', plano);
    }
    console.error('[tg] sendMessage:', motivo);
    return null;
  }
}
// LA BAJADA DE UN ARCHIVO DE TELEGRAM (C9, 21/12/2026): la unica que arma la direccion `file/bot<TOKEN>/...`, la que lleva el token del bot adentro. El token
// no sale nunca de aca hacia otro lugar: ni a Groq ni a Drive (este repo es publico). Quien la necesita (la voz, la factura, la foto de un producto) pide
// los bytes (Buffer) con el `file_path` que dio getFile y se los pasa a quien los use. La falla sube: cada llamador dice lo suyo.
async function bajarDeTelegram(filePath) {
  const resp = await axios.get(`https://api.telegram.org/file/bot${BOT_TOKEN}/${filePath}`, { responseType: 'arraybuffer', timeout: 60000 });
  return Buffer.from(resp.data);
}
async function tgAnswer(cbId) { return tgPost('answerCallbackQuery', { callback_query_id: cbId, text: '' }); }

// El webhook es lo unico que hace que Telegram le entregue mensajes y botones al bot. El 06/10/2026 aparecio
// BORRADO (url vacia; no se sabe quien ni cuando) y ademas sin los botones: el bot estaba sordo y nada lo
// avisaba. Ahora se revisa al arrancar y cada 10 min; si no apunta aca o le faltan los botones, se restaura
// y queda anotado en el log lo que habia (sirve para saber si algo de afuera lo vuelve a tocar).
//
// EL SECRETO (18/11/2026): el webhook se registra SIEMPRE con secret_token, el secreto que /webhook exige en cada pedido
// (lib/webhook-secreto.js). Telegram NO deja leer el secreto que tiene guardado (getWebhookInfo no lo trae): solo se le puede
// volver a decir. Por eso se le dice (1) en el primer control de cada arranque, este como este la direccion; (2) si el secreto
// que rige cambio; y (3) si Telegram cuenta que el bot le contesto 401 hace poco (alguien, con el token, lo registro con otro).
// Hasta que el setWebhook no sale bien el secreto NO se da por dicho: el control siguiente lo vuelve a intentar.
// Un 401 de ANTES de haberselo dicho (los segundos del arranque, hasta que Telegram se entera) ya esta atendido: no cuenta.
const TIPOS_WEBHOOK = ['message', 'callback_query'];
let secretoDicho = null;   // el secreto que ESTE proceso ya le dijo a Telegram (null = todavia ninguno)
let dichoCuando = 0;       // y cuando se lo dijo (en segundos, como las fechas de Telegram)
async function asegurarWebhook(alArrancar) {
  try {
    const { secreto } = secretoDelWebhook();
    const info = (await axios.get(`${TG}/getWebhookInfo`, { timeout: TOPE_TELEGRAM_MS })).data.result;
    const tipos = info.allowed_updates && info.allowed_updates.length ? info.allowed_updates : null; // null = todos
    const faltan = tipos ? TIPOS_WEBHOOK.filter(t => !tipos.includes(t)) : [];
    const falloHacePoco = Boolean(info.last_error_date) && Date.now() / 1000 - info.last_error_date < 11 * 60;
    if (falloHacePoco) console.error(`[webhook] Telegram no pudo entregar un mensaje: ${info.last_error_message}`);
    const mal = info.url !== WEBHOOK_URL || faltan.length > 0;
    const rechazado = info.last_error_date > dichoCuando && /\b401\b/.test(String(info.last_error_message));
    if (!mal && !rechazado && secretoDicho === secreto) {
      if (alArrancar) console.log(`[webhook] OK -> ${WEBHOOK_URL}`);
      return true;
    }
    if (mal) console.error(`[webhook] estaba mal (url: "${info.url || '(vacia)'}", tipos: ${tipos ? tipos.join(',') : 'todos'}): se restaura`);
    else if (rechazado) console.error('[webhook] Telegram esta mandando un secreto que este bot rechaza (401): se le vuelve a decir el de este bot');
    await axios.post(`${TG}/setWebhook`, { url: WEBHOOK_URL, allowed_updates: TIPOS_WEBHOOK, secret_token: secreto }, { timeout: TOPE_TELEGRAM_MS });
    secretoDicho = secreto;
    dichoCuando = Date.now() / 1000;
    console.log(`[webhook] ${mal ? 'restaurado' : 'registrado'} con su secreto -> ${WEBHOOK_URL}`);
    return true;
  } catch (e) {
    console.error('[webhook] no se pudo revisar:', e.response?.data?.description || e.message);
    return false;
  }
}

// Al arrancar, el secreto TIENE que quedar dicho: mientras Telegram no lo sepa, este bot le rechaza los mensajes (Telegram los
// guarda y los reintenta, no se pierden, pero el bot parece sordo). Si Telegram no contesta, no se espera al control de cada
// 10 min: se reintenta enseguida, con estas pausas (ms).
async function webhookAlArrancar(pausas = [5000, 15000, 30000, 60000, 120000]) {
  for (let i = 0; ; i++) {
    if (await asegurarWebhook(true)) return true;
    if (i >= pausas.length) return false;
    console.error(`[webhook] se reintenta en ${pausas[i] / 1000} s (hasta que Telegram no sepa el secreto, este bot no recibe mensajes)`);
    await new Promise(seguir => setTimeout(seguir, pausas[i]));
  }
}

function mainMenu(rol) {
  const kb = [[{ text: '📦 Consultar Stock', callback_data: 'stock' }]];
  if (['operador','aprobador','administrador'].includes(rol)) {
    kb.push([{ text: '💰 Registrar Venta', callback_data: 'venta_rapida' }]);
    kb.push([{ text: '🔄 Transferir Producto', callback_data: 'transf2' }]);
  }
  if (rol === 'administrador') kb.push([{ text: '⚙️ Panel Admin', callback_data: 'admin' }]);
  return kb;
}

const _rl = {};
function rateLimit(userId) {
  const now = Date.now();
  if (!_rl[userId] || now - _rl[userId].ts > 60000) _rl[userId] = { count: 0, ts: now };
  _rl[userId].count++;
  return _rl[userId].count > 30;
}

module.exports = { TOPE_TELEGRAM_MS, tgPost, tgSend, tgAnswer, bajarDeTelegram, asegurarWebhook, webhookAlArrancar, mainMenu, rateLimit };
