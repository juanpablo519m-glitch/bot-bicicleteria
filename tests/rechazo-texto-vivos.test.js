'use strict';
// lib/rechazo-texto.js, lo que dejaba escapar la mutacion (Stryker, 22/12/2026): una frase que NO vuelve sin rechazar porque la palabra esta en otro lado, las formas de "aprobalo" y
// de "no rechaces", los botones de "no rechace nada" y el producto sin marca. Todo inventado.
// Correr desde bot-node:  node tests/correr.js rechazo-texto-vivos
const { sim, assert, bici, mov } = require('./ayudas');
const { vuelveSinRechazar, noRechace, vistaDelRechazo } = require('../lib/rechazo-texto');

sim.correr([
  ['"dale" y las palabras sueltas vuelven solo si son TODO lo escrito; dentro de un motivo, no', () => {
    for (const t of ['dale', 'Dale!', 'dale gracias', 'dale, entregalo', 'si', 'ok', 'okey', 'gracias', 'perdon', 'por que', 'cual', 'quien', 'cuando', 'mañana', 'despues', 'luego']) assert.strictEqual(vuelveSinRechazar(t), true, t);
    for (const t of ['vino roto, dale de baja', 'no llegó ok', 'faltan dos cuadros, si', 'llegó tarde y roto, despues', 'no era lo pedido, perdón', 'se devuelve luego', 'vino roto, gracias', 'el remito no dice cuando',
      'no vino y no sé por qué, cual']) {
      assert.strictEqual(vuelveSinRechazar(t), false, t);
    }
  }],
  ['"está ok" y "está bien" vuelven solo si es todo lo escrito', () => {
    for (const t of ['está ok', 'esta bien', 'si esta ok', 'ok esta bien', 'sí, ok, está bien']) assert.strictEqual(vuelveSinRechazar(t), true, t);
    for (const t of ['está bien pero vino roto', 'esta ok la cantidad y falta el remito', 'si esta bien cargado, pero no llegó']) assert.strictEqual(vuelveSinRechazar(t), false, t);
  }],
  ['todas las formas de "aprobalo" vuelven; si "aprobar" esta en medio de un motivo, no', () => {
    for (const t of ['aprobala', 'aprobalo', 'aprobalas', 'aprobalos', 'aprobar', 'aprobarlo', 'aprobarla', 'aprobarlos', 'aprobarlas', 'mejor aprobarlo', 'si, aprobala',
      'quiero aprobarlo', 'perdon aprobarlas', 'ok aprobalos']) {
      assert.strictEqual(vuelveSinRechazar(t), true, t);
    }
    for (const t of ['el proveedor dice que no se puede aprobar', 'vino roto, no se puede aprobarlo', 'falta el remito y hay que aprobarla despues del control']) assert.strictEqual(vuelveSinRechazar(t), false, t);
    assert.strictEqual(vuelveSinRechazar('no aprobar'), false, 'no aprobar es un motivo (lo quiere rechazar)');
  }],
  ['"perdon era ese" y "que movimiento" vuelven solo al principio y completos; dentro de un motivo, no', () => {
    for (const t of ['no no era ese', 'perdon era este', 'perdon era el otro', 'no no era la otra', 'perdon era otro', 'que movimiento', 'que movimiento es', 'qué movimiento era?']) assert.strictEqual(vuelveSinRechazar(t), true, t);
    for (const t of ['el cliente dijo no no era ese', 'se lo dije perdon era este', 'perdon era ese pero vino roto', 'no no era ese sino otro distinto', 'no se de que movimiento viene', 'duplicado, que movimiento raro']) {
      assert.strictEqual(vuelveSinRechazar(t), false, t);
    }
  }],
  ['"no rechaces" y "no quiero rechazar" vuelven con o sin el "lo/la/los", y cortados a la mitad tambien', () => {
    for (const t of ['no rechaces', 'no lo rechaces', 'no la rechaces', 'no los rechaces', 'no rechac', 'no lo rechac', 'no quiero rechazar', 'no quiero rechaz', 'no quiero rechazarlo', 'me equivoque', 'dejalo', 'lo veo']) {
      assert.strictEqual(vuelveSinRechazar(t), true, t);
    }
    assert.strictEqual(vuelveSinRechazar('no quiero recibirlo'), false);
  }],
  ['lo que se contesta cuando no se rechaza nada deja ir a los pendientes o al menu', () => {
    assert.strictEqual(noRechace.texto, '↩️ No rechacé nada: el movimiento sigue pendiente.');
    assert.deepStrictEqual(noRechace.botones, [[{ text: '✅ Ver pendientes', callback_data: 'pendientes' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
  }],
  ['la pantalla del rechazo de un producto sin marca nombra solo el modelo, sin espacio de mas', () => {
    assert.strictEqual(vistaDelRechazo(mov(), 'vino roto', [bici({ marca: '' })]).texto, '❓ ¿Rechazo la entrada de 2 de Mojave 2.0 (B01) por: «vino roto»?');
    assert.strictEqual(vistaDelRechazo(mov(), 'vino roto', [bici({ modelo: '' })]).texto, '❓ ¿Rechazo la entrada de 2 de Raleigh (B01) por: «vino roto»?');
  }],
]);
