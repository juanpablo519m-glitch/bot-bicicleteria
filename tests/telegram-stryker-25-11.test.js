'use strict';
// Pruebas de lib/telegram.js para los mutantes que quedaban vivos el 25/11/2026: el tope de tiempo de tgPost (las otras llamadas ya lo controlan) y
// el teclado de tgSend (que viaje entero, tal cual, y que el reintento en texto plano lo conserve). Telegram es el de mentira (tests/simulador.js);
// los ids y los textos son inventados. Correr desde bot-node:  node tests/correr.js telegram-stryker
const assert = require('assert');
const sim = require('./simulador');
const axios = require('axios');
const { TOPE_TELEGRAM_MS, tgPost, tgSend } = require('../lib/telegram');

const postSim = axios.post;
const restaurar = () => { axios.post = postSim; };
const rechazo = (status, description) => Object.assign(new Error('Request failed'), { response: { status, data: { description } } });
async function sinConsola(fn) {
  const guardado = { error: console.error, warn: console.warn };
  console.error = () => {}; console.warn = () => {};
  try { return await fn(); } finally { Object.assign(console, guardado); }
}

sim.correr([
  ['TOPE_TELEGRAM_MS son 15 segundos', async () => {
    assert.strictEqual(TOPE_TELEGRAM_MS, 15000);
  }],

  ['tgPost: lleva el metodo en la direccion, el cuerpo tal cual y el tope de 15 s (un Telegram colgado no deja esperando para siempre)', async () => {
    const vistos = [];
    axios.post = async (url, body, opciones) => { vistos.push({ url, body, opciones }); return { data: { ok: true, result: 7 } }; };
    let r;
    try { r = await tgPost('sendPhoto', { chat_id: '111', photo: 'abc' }); } finally { restaurar(); }
    assert.deepStrictEqual(r, { ok: true, result: 7 });
    assert.strictEqual(vistos.length, 1);
    assert.ok(vistos[0].url.endsWith('/sendPhoto'), vistos[0].url);
    assert.deepStrictEqual(vistos[0].body, { chat_id: '111', photo: 'abc' });
    assert.deepStrictEqual(vistos[0].opciones, { timeout: 15000 });
  }],

  ['tgSend: el pedido lleva el tope de 15 s, el chat como texto, el HTML y SIN teclado cuando no se pide', async () => {
    const vistos = [];
    axios.post = async (url, body, opciones) => { vistos.push({ url, body, opciones }); return { data: { ok: true } }; };
    try { await tgSend(4242, 'hola'); } finally { restaurar(); }
    assert.strictEqual(vistos.length, 1);
    assert.ok(vistos[0].url.endsWith('/sendMessage'));
    assert.deepStrictEqual(vistos[0].body, { chat_id: '4242', text: 'hola', parse_mode: 'HTML' });
    assert.ok(!('reply_markup' in vistos[0].body), 'sin teclado no hay reply_markup');
    assert.deepStrictEqual(vistos[0].opciones, { timeout: 15000 });
  }],

  ['tgSend con teclado: viaja ENTERO como inline_keyboard (los botones con su texto y su callback), no vacio', async () => {
    const kb = [[{ text: 'Si', callback_data: 'ok_1' }, { text: 'No', callback_data: 'no_1' }], [{ text: 'Despues', callback_data: 'luego' }]];
    const vistos = [];
    axios.post = async (url, body, opciones) => { vistos.push({ body, opciones }); return { data: { ok: true } }; };
    try { await tgSend('777', 'elegi', kb); } finally { restaurar(); }
    assert.deepStrictEqual(vistos[0].body, { chat_id: '777', text: 'elegi', parse_mode: 'HTML', reply_markup: { inline_keyboard: kb } });
    assert.strictEqual(vistos[0].body.reply_markup.inline_keyboard.length, 2);
    assert.deepStrictEqual(vistos[0].body.reply_markup.inline_keyboard[0][1], { text: 'No', callback_data: 'no_1' });
  }],

  ['tgSend con teclado: si Telegram rechaza el HTML, el reintento en texto plano lleva el MISMO teclado y el tope de 15 s', async () => {
    const kb = [[{ text: 'Aprobar', callback_data: 'apr_9' }]];
    const vistos = [];
    axios.post = async (url, body, opciones) => {
      vistos.push({ url, body, opciones });
      if (body.parse_mode) throw rechazo(400, "Bad Request: can't parse entities: Unsupported start tag");
      return { data: { ok: true } };
    };
    try { await sinConsola(() => tgSend(55, '<b>Marca & <Modelo></b>', kb)); } finally { restaurar(); }
    assert.strictEqual(vistos.length, 2);
    assert.deepStrictEqual(vistos[1].body, { chat_id: '55', text: 'Marca & <Modelo>', reply_markup: { inline_keyboard: kb } });
    assert.ok(!('parse_mode' in vistos[1].body), 'el reintento va sin HTML');
    assert.deepStrictEqual(vistos[1].opciones, { timeout: 15000 });
  }],
]);
