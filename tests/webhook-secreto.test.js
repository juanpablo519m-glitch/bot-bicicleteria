'use strict';
// Pruebas de lib/webhook-secreto.js: el secreto que hace que al /webhook SOLO le pueda hablar Telegram (18/11/2026). Sin red.
// Antes cualquiera que supiera la direccion (esta en config.js, repo PUBLICO) podia mandarle al bot un "mensaje de un admin" inventado.
// Correr desde bot-node:  node tests/webhook-secreto.test.js
const assert = require('assert');
const crypto = require('crypto');
const { resolver, vieneDeTelegram, avisarAlArrancar, anotarRechazo } = require('../lib/webhook-secreto');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };
const TOKEN = '111111:TOKEN-DE-PRUEBA';
const PROPIO = 'secreto-de-mentira-del-webhook-para-las-pruebas';
const LO_QUE_ACEPTA_TELEGRAM = /^[A-Za-z0-9_-]{1,256}$/;
/** Anota lo que sale por console.error mientras corre fn. */
function conConsola(fn) {
  const guardado = console.error, dicho = [];
  console.error = (...a) => dicho.push(a.join(' '));
  try { fn(); } finally { console.error = guardado; }
  return dicho;
}
/** Corre fn con estas variables puestas (undefined = sin definir) y despues las deja como estaban. */
function conVariables(vars, fn) {
  const antes = {};
  for (const [k, v] of Object.entries(vars)) { antes[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return fn(); } finally { for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

t('con la variable WEBHOOK_SECRET bien puesta, ese es el secreto (los espacios y saltos de los costados no cuentan)', () => {
  assert.deepStrictEqual(resolver({ WEBHOOK_SECRET: PROPIO, BOT_TOKEN: TOKEN }), { secreto: PROPIO, origen: 'propio' });
  assert.deepStrictEqual(resolver({ WEBHOOK_SECRET: `  ${PROPIO}\r\n`, BOT_TOKEN: TOKEN }), { secreto: PROPIO, origen: 'propio' });
  assert.deepStrictEqual(conVariables({ WEBHOOK_SECRET: PROPIO, BOT_TOKEN: TOKEN }, () => resolver()), { secreto: PROPIO, origen: 'propio' }, 'sin parametro lee las variables del servicio');
});

t('SIN la variable el webhook NO queda abierto: rige un secreto derivado del BOT_TOKEN, que Telegram acepta y que no deja ver el token', () => {
  for (const sinVariable of [{ BOT_TOKEN: TOKEN }, { BOT_TOKEN: TOKEN, WEBHOOK_SECRET: '' }, { BOT_TOKEN: TOKEN, WEBHOOK_SECRET: '   ' }]) {
    const r = resolver(sinVariable);
    assert.deepStrictEqual([r.origen, r.falla], ['derivado', 'ausente']);
    assert.match(r.secreto, /^[0-9a-f]{64}$/);
    assert.match(r.secreto, LO_QUE_ACEPTA_TELEGRAM);
    assert.ok(!r.secreto.includes('TOKEN') && !TOKEN.includes(r.secreto), 'del secreto no se saca el token');
    assert.strictEqual(r.secreto, resolver({ BOT_TOKEN: TOKEN }).secreto, 'siempre el mismo: sobrevive un reinicio sin tener que guardarlo');
  }
  assert.notStrictEqual(resolver({ BOT_TOKEN: TOKEN }).secreto, resolver({ BOT_TOKEN: TOKEN + 'x' }).secreto, 'otro token, otro secreto (al rotar el token cambia solo)');
  assert.notStrictEqual(resolver({ BOT_TOKEN: TOKEN }).secreto, crypto.createHash('sha256').update(TOKEN).digest('hex'), 'no es la huella pelada del token');
});

t('una variable MAL ESCRITA (algo que Telegram rechazaria, o demasiado corta para ser un secreto) no se usa: rige el derivado y se sabe por que', () => {
  const derivado = resolver({ BOT_TOKEN: TOKEN }).secreto;
  for (const mala of ['con espacios en el medio de un secreto que parece largo', 'con.puntos.y/barras+que+telegram+no+acepta==', 'ñandú-ñandú-ñandú-ñandú-ñandú-ñandú', 'corta', 'a'.repeat(31), 'a'.repeat(257)])
    assert.deepStrictEqual(resolver({ BOT_TOKEN: TOKEN, WEBHOOK_SECRET: mala }), { secreto: derivado, origen: 'derivado', falla: 'mal escrita' }, mala);
  // los bordes de lo que SI vale: de 32 a 256 de A-Z a-z 0-9 _ -
  for (const buena of ['a'.repeat(32), 'Z9_-'.repeat(64)]) assert.strictEqual(resolver({ BOT_TOKEN: TOKEN, WEBHOOK_SECRET: buena }).origen, 'propio');
});

t('vieneDeTelegram: solo el secreto EXACTO pasa; sin encabezado, vacio, parecido, mas largo, mas corto o que no es texto, no', () => {
  const env = { WEBHOOK_SECRET: PROPIO, BOT_TOKEN: TOKEN };
  assert.strictEqual(vieneDeTelegram(PROPIO, env), true);
  for (const malo of [undefined, null, '', ' ', PROPIO + 'x', PROPIO.slice(0, -1), PROPIO.toUpperCase(), ` ${PROPIO}`, 'undefined', 'null', [PROPIO], { secreto: PROPIO }, 12345, true])
    assert.strictEqual(vieneDeTelegram(malo, env), false, JSON.stringify(malo));
  assert.strictEqual(conVariables({ WEBHOOK_SECRET: PROPIO, BOT_TOKEN: TOKEN }, () => vieneDeTelegram(PROPIO)), true, 'sin parametro lee las variables del servicio');
});

t('vieneDeTelegram sin la variable: pasa SOLO el derivado (ni vacio, ni el token, ni "undefined"): nunca queda abierto', () => {
  const env = { BOT_TOKEN: TOKEN };
  assert.strictEqual(vieneDeTelegram(resolver(env).secreto, env), true);
  for (const malo of [undefined, '', 'undefined', TOKEN, PROPIO]) assert.strictEqual(vieneDeTelegram(malo, env), false, JSON.stringify(malo));
});

t('la comparacion es en TIEMPO CONSTANTE: siempre pasa por crypto.timingSafeEqual con dos huellas del mismo largo, mida lo que mida lo que vino', () => {
  const real = crypto.timingSafeEqual, vistos = [];
  crypto.timingSafeEqual = (a, b) => { vistos.push([a.length, b.length]); return real(a, b); };
  try {
    const env = { WEBHOOK_SECRET: PROPIO, BOT_TOKEN: TOKEN };
    for (const vino of [PROPIO, 'x', '', PROPIO + PROPIO, 'z'.repeat(5000)]) vieneDeTelegram(vino, env);
  } finally { crypto.timingSafeEqual = real; }
  assert.deepStrictEqual(vistos, Array(5).fill([32, 32]));
});

t('al arrancar: con la variable bien puesta no dice nada; si falta o esta mal lo dice FUERTE, con el nombre de la variable y como arreglarlo, y sin mostrar ninguna clave', () => {
  let aviso;
  assert.deepStrictEqual(conConsola(() => { aviso = avisarAlArrancar({ WEBHOOK_SECRET: PROPIO, BOT_TOKEN: TOKEN }); }), []);
  assert.strictEqual(aviso, false);
  for (const [env, falla] of [[{ BOT_TOKEN: TOKEN }, 'AUSENTE'], [{ BOT_TOKEN: TOKEN, WEBHOOK_SECRET: 'x1y2z3' }, 'MAL ESCRITA']]) {
    const dicho = conConsola(() => { aviso = avisarAlArrancar(env); });
    assert.strictEqual(aviso, true);
    assert.strictEqual(dicho.length, 1, 'un solo aviso, entero');
    assert.match(dicho[0], new RegExp(`ATENCION.*WEBHOOK_SECRET.*${falla}`));
    assert.match(dicho[0], /={20,}/, 'con un recuadro que se vea en el registro');
    assert.match(dicho[0], /el bot SIGUE ANDANDO/);
    assert.match(dicho[0], /easypanel\.js --poner WEBHOOK_SECRET/);
    assert.ok(!dicho[0].includes(TOKEN) && !dicho[0].includes(resolver(env).secreto) && !dicho[0].includes('x1y2z3'), 'ni el token, ni el secreto, ni lo que habia en la variable');
  }
  assert.deepStrictEqual(conConsola(() => { aviso = conVariables({ WEBHOOK_SECRET: PROPIO, BOT_TOKEN: TOKEN }, () => avisarAlArrancar()); }), [], 'sin parametro lee las variables del servicio');
});

t('los pedidos rechazados se anotan sin inundar el registro: el primero enseguida, despues uno por minuto con la cuenta de los que hubo', () => {
  let ahora = 10_000_000;
  let dicho = conConsola(() => anotarRechazo(ahora));
  assert.strictEqual(dicho.length, 1);
  assert.match(dicho[0], /\[webhook\] RECHAZADO \(401\): 1 pedido/);
  assert.match(dicho[0], /WEBHOOK_SECRET/, 'dice donde mirar si el bot quedo sordo');
  dicho = conConsola(() => { for (let i = 0; i < 500; i++) anotarRechazo(ahora += 100); });      // 50 segundos de pedidos falsos
  assert.deepStrictEqual(dicho, [], 'dentro del minuto no repite');
  dicho = conConsola(() => anotarRechazo(ahora += 10_001));
  assert.strictEqual(dicho.length, 1);
  assert.match(dicho[0], /RECHAZADO \(401\): 501 pedidos/);
  dicho = conConsola(() => anotarRechazo());                                                      // sin parametro: la hora de verdad (paso mucho mas de un minuto)
  assert.match(dicho[0], /RECHAZADO \(401\): 1 pedido/);
});

console.log(`\n${ok} tests OK`);
