'use strict';
// lib/rechazo-texto.js (el motivo de un rechazo), lib/usuario-alta.js leerAlta y lib/voz-menu.js: lo escrito o dicho que no es lo que parece. Todo inventado.
const { sim, assert, bici, mov } = require('./ayudas');
const { vuelveSinRechazar, vistaDelRechazo } = require('../lib/rechazo-texto');
const { leerAlta, vistaDelAlta } = require('../lib/usuario-alta');
const { menuDeVoz } = require('../lib/voz-menu');

const alta = t => leerAlta(t, id => id === '7');

sim.correr([
  ['lo que no es un motivo vuelve sin rechazar', () => {
    for (const t of ['cancelar', 'no', 'me equivoqué', 'perdón, me equivoqué', 'aprobalo', 'no lo rechaces', 'está ok', 'dejalo', 'sí', '¿cuál es?', 'por qué', 'mañana', 'gracias', 'mañana lo veo', 'sí, está ok', 'está bien, aprobalo', 'dale, entra', 'no, no era ese', 'perdón, era el otro', 'dejalo así', 'qué movimiento era', 'pará', 'no quiero rechazarlo', 'mejor aprobalo', 'cancelar todo']) assert.ok(vuelveSinRechazar(t), t);
    for (const t of ['la cantidad está mal', 'no llegó', 'falta el remito', 'vino rota', 'Siniestrada', 'duplicado', 'cancelado por el proveedor', 'canceló el proveedor', 'la cantidad no está bien', 'no está bien cargado', 'que no vino completo', 'si no hay remito no va', 'repetido, ya aprobé el otro', 'cuando llegó estaba rota', 'ok pero falta una', 'mañana lo traen de nuevo', 'no era el modelo pedido', 'cual fuera, vino mal', 'aprobado por error']) assert.ok(!vuelveSinRechazar(t), t);
  }],
  ['la pantalla del rechazo nombra el movimiento, con su producto si está en el stock', () => {
    assert.strictEqual(vistaDelRechazo(mov(), 'vino <rota>', [bici()]).texto, '❓ ¿Rechazo la entrada de 2 de Raleigh Mojave 2.0 (B01) por: «vino &lt;rota&gt;»?');
    assert.strictEqual(vistaDelRechazo(mov({ numero_serie: '', id_producto: 'Z9' }), 'x', [bici()]).texto, '❓ ¿Rechazo la entrada de 2 de Z9 por: «x»?');
    assert.deepStrictEqual(vistaDelRechazo(mov(), 'x', []).botones[0].map(b => b.text), ['❌ Sí, rechazar', '↩️ No, volver']);
  }],
  ['un alta se lee entera: tres datos, el ID en cifras, un nombre y el rol exacto', () => {
    assert.deepStrictEqual(alta('123, Ana, operador'), { alta: { id: '123', nombre: 'Ana', rol: 'operador' } });
    assert.match(alta('123,Ana').texto, /^❌ Faltan datos\./);
    assert.match(alta('123,Ana,operador,no').texto, /^❌ Sobra «no»\./);
    assert.match(alta('123 no,Ana,operador').texto, /«123 no» no lo es/);
    for (const n of ['55', '', '--']) assert.match(alta(`123,${n},operador`).texto, /No entiendo el nombre/, n);
    for (const [escrito, rol] of [['Operador', 'operador'], [' ADMINISTRADOR ', 'administrador'], ['Aprobador', 'aprobador']]) assert.strictEqual(alta(`123,Ana,${escrito}`).alta?.rol, rol, escrito);   // (el telefono pone la mayuscula solo)
    assert.match(alta('123,Ana,Jefe').texto, /Rol inválido: «Jefe»/);
    assert.match(alta('123,Ana,jefe').texto, /Rol inválido: «jefe»/);
    assert.deepStrictEqual(alta('7,Ana,operador'), { texto: 'Ya existe ID 7.' });
    assert.strictEqual(vistaDelAlta({ id: '123', nombre: '<Ana>', rol: 'operador' }).texto, '❓ ¿Le doy acceso al bot a <b>&lt;Ana&gt;</b> (ID 123) como <b>operador</b>?');
  }],
  ['una nota de voz abre el menú que pide, busca, o dice por qué no abrió nada', () => {
    assert.deepStrictEqual(['quiero consultar el stock', 'registrar una entrada', 'volver al menú', 'transferir una bici', 'raleigh mojave', 'Juan pagó por transferencia'].map(t => menuDeVoz(t).cb), ['stock', 'movimiento', 'main_menu', 'transf2', 'voice_search', 'voice_search']);
    assert.match(menuDeVoz('no quiero registrar nada').decir, /^🤔 Leí «no», así que no abrí nada\./);
    assert.deepStrictEqual(menuDeVoz('no tengo raleigh'), { cb: 'voice_search' });
  }],
]);
