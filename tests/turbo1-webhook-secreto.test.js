'use strict';
// Pruebas de lib/webhook-secreto.js, 04/12/2026, "turbo1": llevar la pieza a 95 % o mas de Stryker. Lo que las de webhook-secreto.test.js miraban con
// una expresion regular (que deja pasar un renglon cambiado) aca se mira ENTERO: el aviso fuerte del arranque, renglon por renglon (es lo que lee quien
// mire el registro para arreglar el bot sordo), el singular y el plural de los pedidos rechazados, el minuto justo, y de que se deriva el secreto de
// repuesto (el HMAC del BOT_TOKEN con su texto fijo: si cambia, cambia el secreto que Telegram tiene registrado). Sin red; claves de mentira.
// Correr desde bot-node:  node tests/correr.js turbo1-webhook-secreto
const assert = require('assert');
const crypto = require('crypto');
const { resolver, avisarAlArrancar, anotarRechazo } = require('../lib/webhook-secreto');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };
const TOKEN = '111111:TOKEN-DE-PRUEBA';
/** Anota lo que sale por console.error mientras corre fn. */
function conConsola(fn) {
  const guardado = console.error, dicho = [];
  console.error = (...a) => dicho.push(a.join(' '));
  try { fn(); } finally { console.error = guardado; }
  return dicho;
}
const RAYA = '='.repeat(100);

t('el secreto de repuesto es el HMAC-SHA256 del BOT_TOKEN con el texto fijo del bot (siempre el mismo: sobrevive un reinicio)', () => {
  const esperado = crypto.createHmac('sha256', TOKEN).update('bot-bicicleteria: secreto del webhook').digest('hex');
  assert.strictEqual(resolver({ BOT_TOKEN: TOKEN }).secreto, esperado);
  assert.notStrictEqual(esperado, crypto.createHmac('sha256', TOKEN).update('').digest('hex'));
});

t('el aviso del arranque sale ENTERO y en este orden: una linea en blanco, la raya, las cuatro lineas, la raya y otra en blanco', () => {
  for (const [env, falla] of [[{ BOT_TOKEN: TOKEN }, 'AUSENTE'], [{ BOT_TOKEN: TOKEN, WEBHOOK_SECRET: 'x1y2z3' }, 'MAL ESCRITA']]) {
    const dicho = conConsola(() => avisarAlArrancar(env));
    assert.deepStrictEqual(dicho, [[
      '',
      RAYA,
      `[webhook] ATENCION: la variable WEBHOOK_SECRET esta ${falla} en este servicio.`,
      '  - el bot SIGUE ANDANDO y el /webhook NO queda abierto: rige un secreto derivado del BOT_TOKEN, que el bot ya le registra a Telegram;',
      '  - pero ese secreto vale lo que valga el secreto del BOT_TOKEN. Hay que ponerle el suyo, de 32 a 256 caracteres de A-Z a-z 0-9 _ - :',
      '      node .claude/herramientas/easypanel.js --poner WEBHOOK_SECRET --valor-de-archivo <archivo con el secreto>',
      '    (al reiniciar, el bot le registra solo el nuevo a Telegram).',
      RAYA,
      '',
    ].join('\n')]);
  }
});

t('un rechazo: UN pedido va en singular y con el texto entero; justo a los 60 s se anota otro, a los 59,999 no', () => {
  let ahora = 50_000_000;
  let dicho = conConsola(() => anotarRechazo(ahora));
  assert.deepStrictEqual(dicho, ['[webhook] RECHAZADO (401): 1 pedido sin el secreto de Telegram (no se atendio nada). '
    + 'Si el bot esta sordo, Telegram quedo con otro secreto: se corrige solo en el control de cada 10 min; mirar tambien la variable WEBHOOK_SECRET.']);
  // (los que vienen dentro del minuto se cuentan pero no se anotan; a 59,999 s todavia no)
  assert.deepStrictEqual(conConsola(() => anotarRechazo(ahora + 59_999)), []);
  // (el que llega justo a los 60 s del anotado: se anota, con la cuenta de los dos: 59,999 y este)
  dicho = conConsola(() => anotarRechazo(ahora + 60_000));
  assert.strictEqual(dicho.length, 1, 'a los 60 s justos ya se anota');
  assert.match(dicho[0], /^\[webhook\] RECHAZADO \(401\): 2 pedidos sin el secreto de Telegram \(no se atendio nada\)\. Si el bot/, 'dos: en plural');
  // (despues de anotar, la cuenta vuelve a empezar: el siguiente, un minuto mas tarde, es "1 pedido" otra vez)
  ahora += 60_000;
  dicho = conConsola(() => anotarRechazo(ahora + 60_000));
  assert.match(dicho[0], /^\[webhook\] RECHAZADO \(401\): 1 pedido sin el secreto/, 'vuelve a empezar de uno');
});

console.log(`\n${ok} tests OK`);
