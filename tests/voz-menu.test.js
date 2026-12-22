'use strict';
// QUE PIDE UNA NOTA DE VOZ (lib/voz-menu.js), caso por caso. Los tres casos de siempre, en rechazo-texto.test.js. Todo inventado.
const { sim, assert } = require('./ayudas');
const { menuDeVoz } = require('../lib/voz-menu');

const abre = (texto, cb) => assert.deepStrictEqual(menuDeVoz(texto), { cb }, texto);

sim.correr([
  ['un pago o algo hecho por transferencia no abre los traslados; pedir un traslado, sí', () => {
    abre('pague la transferencia', 'voice_search');
    abre('cobre 30.000 por transferencia', 'voice_search');
    abre('transferencia al galpon', 'transf2');
    abre('propaganda, transferencia al local', 'transf2');   // ("pag" en el medio de otra palabra no es un pago)
    abre('vapor transferencia', 'transf2');
  }],
  ['nombrar un pago no tapa los otros menús', () => {
    abre('registrar el pago de una salida', 'movimiento');
    abre('buscar por transferencia', 'stock');
  }],
  ['si lo niega, lo deja para después, se corrige o pone una condición, no abre nada y dice por qué palabra', () => {
    for (const [texto, palabra] of [['no registrar nada', 'no'], ['mañana voy a registrar una entrada', null], ['registrar una salida, perdon, nada', null], ['si llega la bici registrar la entrada', null]]) {
      const r = menuDeVoz(texto);
      assert.match(r.decir || JSON.stringify(r), /^🤔 Leí «[^»]+», así que no abrí nada\. Si querés hacer algo, tocá 🏠 Menú o decímelo de nuevo\.$/, texto);
      if (palabra) assert.ok(r.decir.includes(`«${palabra}»`), texto);
    }
  }],
]);
