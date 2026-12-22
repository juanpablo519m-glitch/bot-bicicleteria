'use strict';
// lib/venta-avisos.js: lo que se dice de una venta que no salio redonda (rondas 4 y 5 de la auditoria del stock, 24/11/2026). Puro: sin planilla ni Telegram.
// "A medias" se confirma de nuevo (nunca "anotala a mano": si el renglon habia quedado, seria doble); "a verificar" la resuelve un admin con "🔄 Revisar venta"
// (el bot mira la planilla: no se le pide a nadie que reste a ojo). Todo inventado. Correr desde bot-node:  node tests/correr.js venta-avisos
const assert = require('assert');
const V = require('../lib/venta-avisos');

const MENU = [[{ text: '🏠 Menú', callback_data: 'main_menu' }]];
const REVISAR = [[{ text: '🔄 Revisar venta', callback_data: 'vver_A01' }], ...MENU];
const LIBRE = 'Ya se puede vender y trasladar <b>A01</b>.';
const v = { ts: 'x', cantidad: 1, antes: 5, queda: 4 };

const pruebas = [
  ['revisarVenta: el boton del admin (la marca de la venta a verificar: tests/venta-retenidas.test.js)', () => {
    assert.deepStrictEqual(V.revisarVenta('A01'), REVISAR);
    assert.strictEqual(V.MARCA, '⚠️ verificar stock');
  }],

  ['ventaAMedias (ronda 7, R2): no se confirmo el renglon; queda como operacion sin terminar con [Terminar] [Revisar] y SIN Cancelar; a los admins tambien se les avisa', () => {
    assert.deepStrictEqual(V.ventaAMedias(['FACTURAS', 'VENTAS_BICICLETAS'], 'detalle', 'stock', 'Ana'), {
      texto: '⚠️ <b>Venta a medias</b>\ndetalle\n\nstock\n❌ No pude confirmar que quedó anotada en FACTURAS ni en VENTAS_BICICLETAS (Google no contestó). Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero). El stock no se descuenta otra vez y lo que ya quedó no se repite. NO la cargues de nuevo.',
      botones: [[{ text: '✅ Terminar', callback_data: 'op_terminar' }, { text: '🔎 Revisar', callback_data: 'op_revisar' }]],
      admins: '⚠️ <b>Venta a medias</b> (de Ana)\ndetalle\n\nstock\nNo pude confirmar que quedó anotada en FACTURAS ni en VENTAS_BICICLETAS. Quedó anotada como operación sin terminar: la completo apenas Google conteste (no la carguen de nuevo).',
    });
  }],

  ['ventaAVerificar: al operador "NO la repitas"; a los admins, que el producto queda retenido y el boton revisa la planilla (sin "resta a mano")', () => {
    const a = V.ventaAVerificar({ producto: 'Casco', serie: 'A01', antes: 5, queda: 4 }, 'detalle', ['VENTAS_ACCESORIOS'], [], 'Ana');
    assert.strictEqual(a.operador, '⚠️ <b>Venta a verificar</b>\ndetalle\n\n⚠️ No pude confirmar con Google si el stock de <b>Casco</b> (A01) bajó de 5 a 4. La anoté igual en VENTAS_ACCESORIOS marcada «⚠️ verificar stock». Ya les avisé a los admins: NO la repitas.');
    assert.strictEqual(a.admins, '⚠️ <b>Venta a verificar</b> (de Ana)\ndetalle\n\nNo pude confirmar con Google si el stock de <b>Casco</b> (A01) bajó de 5 a 4. La anoté igual en VENTAS_ACCESORIOS marcada «⚠️ verificar stock».\nHasta que la revises, <b>A01</b> no se vende ni se traslada. Tocá 🔄 Revisar venta: te muestro el stock de ahora y decidís vos (lo que elijas queda anotado: no se vuelve a bajar).');
    assert.ok(!/a mano/.test(a.admins));
    assert.match(V.ventaAVerificar({ producto: 'B', serie: 'B01', antes: 1, queda: 0 }, 'd', ['FACTURAS', 'VENTAS_BICICLETAS'], ['FACTURAS', 'VENTAS_BICICLETAS'], 'Ana').operador,
      /❌ Tampoco pude confirmar que quedó anotada en FACTURAS ni en VENTAS_BICICLETAS: quedó como operación sin terminar y la anoto \(marcada «⚠️ verificar stock»\) apenas Google conteste\./);
  }],

  ['ventaResuelta: cada resultado de "Revisar venta", con su boton (los que siguen retenidos, otra vez "Revisar venta")', () => {
    const r = x => V.ventaResuelta(x, 'A01');
    assert.deepStrictEqual(r({ r: 'no-retenida' }), { texto: 'ℹ️ No tengo ninguna venta a verificar de <b>A01</b> (ya se resolvió). Si hace falta, mirá STOCK a mano.', botones: MENU });
    assert.deepStrictEqual(r({ r: 'sin-leer', v }), { texto: '⚠️ No pude leer STOCK (Google no contestó): la venta de <b>A01</b> sigue a verificar. Probá de nuevo en un rato.', botones: REVISAR });
    assert.deepStrictEqual(r({ r: 'sin-nota', v }), { texto: '⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de <b>A01</b> lo que vi (Google no contestó): no decidí nada. Probá de nuevo en un rato.', botones: REVISAR });
    // (ronda 16, (a) y (b) del director: donde no se pudo anotar el pedido; 'no' -comprobado- y 'dudoso' -no se sabe: nunca "No pude"-, con el numero que vio)
    assert.deepStrictEqual(r({ r: 'sin-anotar', v, donde: 'operacion' }), { texto: '❌ No pude anotar tu decisión en su operación (Google no contestó): no toqué el stock. Tocá 🔄 Revisar venta de nuevo en un rato.', botones: REVISAR });
    assert.strictEqual(r({ r: 'sin-anotar', v, donde: 'renglon' }).texto, '❌ No pude anotar tu decisión en su renglón de VENTAS (Google no contestó): no toqué el stock. Tocá 🔄 Revisar venta de nuevo en un rato.');
    assert.deepStrictEqual(r({ r: 'no', v, n: 5 }), { texto: '❌ No pude escribir el stock de <b>A01</b> (Google no contestó; lo releí y sigue en 5): no bajó. Tocá 🔄 Revisar venta en un rato: te muestro el número de ahora y elegís.', botones: REVISAR });
    assert.deepStrictEqual(r({ r: 'dudoso', v, n: 5, donde: 'operacion' }), { texto: '❓ No sé si quedó escrito el stock de <b>A01</b> (Google no contestó después de mandarlo). En su operación quedó anotado que tocaste ⬇️ Bajar cuando STOCK decía 5: tocá 🔄 Revisar venta en un rato, te muestro el número de ahora y elegís (no lo bajo solo).', botones: REVISAR });
    assert.deepStrictEqual(r({ r: 'sin-renglon', v }), { texto: '⚠️ No pude leer el renglón de la venta de <b>A01</b> en VENTAS (Google no contestó): no decidí nada. Probá de nuevo en un rato.', botones: REVISAR });
    assert.deepStrictEqual(r({ r: 'renglon-ambiguo', v }), { texto: '⚠️ Hay más de un renglón marcado de <b>A01</b> que puede ser el de esta venta, y son distintos: no elijo yo. Corregilo a mano en VENTAS (no toqué nada).', botones: MENU });
    // (ronda 12) lo que decidio el admin (o la prueba del id), con el producto libre, con OTRA venta a verificar, o con su operacion que se termina ahora
    assert.deepStrictEqual(r({ r: 'bajo', v, actual: 4, anotada: true }), { texto: `✅ Anotado: bajé <b>A01</b> de 5 a 4 (lo decidiste vos mirando el número).\n${LIBRE}`, botones: MENU });
    assert.strictEqual(r({ r: 'ya-bajo', v, actual: 4, anotada: true }).texto, `✅ Anotado: ya estaba bajado; no toqué <b>A01</b> (sigue en 4).\n${LIBRE}`);
    assert.strictEqual(r({ r: 'ya-bajo', v, actual: 4, anotada: true, auto: 'anotado' }).texto, `✅ Verificado: su operación ya tenía anotado que el stock de <b>A01</b> bajó (STOCK dice 4). No hacía falta preguntarte.\n${LIBRE}`);
    assert.strictEqual(r({ r: 'ya-bajo', v, actual: 4, anotada: true, auto: 'id' }).texto, `✅ Verificado por su id: la fila de <b>A01</b> tiene la marca de esa venta, así que el stock ya había bajado (STOCK dice 4). No hacía falta preguntarte.\n${LIBRE}`);
    assert.strictEqual(r({ r: 'sin-tocar', v, actual: 5, anotada: true }).texto, `✅ Anotado: la cerré sin tocar el stock de <b>A01</b> (sigue en 5). Si hace falta, corregilo a mano.\n${LIBRE}`);
    assert.strictEqual(r({ r: 'sin-tocar', v, actual: null, anotada: true }).texto, `✅ Anotado: la cerré sin tocar el stock de <b>A01</b> (no encuentro su fila en STOCK). Si hace falta, corregilo a mano.\n${LIBRE}`);
    assert.deepStrictEqual(r({ r: 'bajo', v, actual: 4, anotada: true, otra: true }), { texto: '✅ Anotado: bajé <b>A01</b> de 5 a 4 (lo decidiste vos mirando el número).\n⚠️ Todavía hay otra venta a verificar de <b>A01</b>: tocá 🔄 Revisar venta.', botones: REVISAR });
    assert.strictEqual(r({ r: 'bajo', v, actual: 4, anotada: true, cerrar: '7' }).texto, `✅ Anotado: bajé <b>A01</b> de 5 a 4 (lo decidiste vos mirando el número).\n${LIBRE}\nAhora termino su operación (su renglón queda «stock verificado por admin»).`);
    // (lo hecho no se pudo ANOTAR: sigue retenida. ronda 16: nada en la memoria -el "Bajar" quedo pedido en su renglon; lo demas no toco el stock-)
    const NO_ANOTE = ', pero no pude anotarlo (Google no contestó): sigue retenida. ';
    assert.deepStrictEqual(r({ r: 'bajo', v, actual: 4, anotada: false }), { texto: `⚠️ Bajé <b>A01</b> a 4${NO_ANOTE}Tu Bajar quedó anotado en su renglón: con 🔄 Revisar venta lo anotás sin bajarlo de nuevo.`, botones: REVISAR });
    assert.strictEqual(r({ r: 'ya-bajo', v, actual: 4, anotada: false }).texto, `⚠️ El stock de <b>A01</b> ya estaba bajado (está en 4)${NO_ANOTE}El stock no lo toqué: tocá 🔄 Revisar venta de nuevo en un rato.`);
    assert.strictEqual(r({ r: 'sin-tocar', v, actual: 5, anotada: false }).texto, `⚠️ No toqué el stock de <b>A01</b>${NO_ANOTE}El stock no lo toqué: tocá 🔄 Revisar venta de nuevo en un rato.`);
    assert.deepStrictEqual(r({ r: 'en-curso', v }), { texto: '⏳ La venta de <b>A01</b> se está terminando ahora mismo: probá 🔄 Revisar venta de nuevo en un momento.', botones: REVISAR });
    assert.deepStrictEqual(r({ r: 'ambigua', v, uid: '7', hoja: 'VENTAS_ACCESORIOS' }).botones.map(f => f.map(b => b.callback_data)), [['opdec_7_VENTAS_ACCESORIOS_si', 'opdec_7_VENTAS_ACCESORIOS_no'], ['main_menu']]);
  }],
  ['ventaResuelta (ronda 12, "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA"): la pregunta y la pregunta de nuevo si algo cambio', () => {
    const q = { r: 'preguntar', v: { ...v, fecha: '20-11-2026 10:00:00', cantidad: 2 }, huella: '0123456789', actual: 7, producto: 'Bell Casco', quien: '', opciones: ['b', 'y', 'c'] };
    const P = V.ventaResuelta(q, 'A01');
    assert.strictEqual(P.texto, '❓ <b>Venta a verificar</b>: <b>Bell Casco</b> (A01)\n🧾 La venta: 2 u., del 20-11-2026 10:00:00. Cuando se vendió, STOCK decía 5 y tenía que quedar en 4.\n📦 STOCK dice AHORA <b>7</b> (lo acabo de leer).\nNo tengo prueba de si esa venta ya lo bajó: decidí vos mirando el número. Lo que elijas queda anotado y no se vuelve a preguntar.');
    assert.deepStrictEqual(P.botones, [[{ text: '⬇️ Bajar 2 (queda 5)', callback_data: 'vdec_b_0123456789_A01' }], [{ text: '✅ Ya estaba bajado (queda 7)', callback_data: 'vdec_y_0123456789_A01' }], [{ text: '✖️ Cerrar sin tocar', callback_data: 'vdec_c_0123456789_A01' }], ...MENU]);
    const C = V.ventaResuelta({ ...q, r: 'cambio', quien: 'Rafa', actual: 1, opciones: ['y', 'c'] }, 'A01');
    assert.match(C.texto, /^🔄 El stock de <b>A01<\/b> \(o la venta\) cambió desde que te pregunté: no hice nada\. Mirá el número de ahora y decidí de nuevo\.\n\n❓ <b>Venta a verificar<\/b>: <b>Bell Casco<\/b> \(A01\)\n🧾 La venta: 2 u\. de Rafa, del 20-11-2026 10:00:00\. .*\n📦 STOCK dice AHORA <b>1<\/b> \(lo acabo de leer\): no alcanza para bajar 2\.\n/);
    assert.deepStrictEqual(C.botones.map(f => f[0].text), ['✅ Ya estaba bajado (queda 1)', '✖️ Cerrar sin tocar', '🏠 Menú']);
    assert.match(V.ventaResuelta({ ...q, actual: null, producto: 'A01', opciones: ['c'] }, 'A01').texto, /\n📦 No encuentro su fila en STOCK: le pudieron cambiar la serie u otro dato, o la borraron\. Antes de cerrarla mirá en la planilla cuánto dice su stock\.\n/);
    // (ronda 16, (c): un "Bajar" ya pedido -leido de su renglon-: el numero de ahora contra el de antes, "anotarlo" o "bajar ahora")
    const D = V.ventaResuelta({ ...q, actual: 5, pedido: { por: 'Juan', n: 7 }, opciones: ['a', 'b', 'c'] }, 'A01');
    assert.match(D.texto, /^⬇️ Juan ya tocó Bajar en esta venta cuando STOCK decía 7: no sé si quedó escrito\.\n❓ <b>Venta a verificar<\/b>[\s\S]*\nMirá el número: si quedó bajado, tocá ✅ y lo anoto \(no lo bajo de nuevo\); si no bajó, ⬇️ lo bajo ahora\.$/);
    assert.deepStrictEqual(D.botones.map(f => f[0].text), ['✅ Quedó bajado: anotarlo (queda 5)', '⬇️ No bajó: bajar ahora (queda 3)', '✖️ Cerrar sin tocar', '🏠 Menú']);
    // (r17, M2: sin bajar desde el pedido, "no bajó"; y con el producto que ya no esta en STOCK, solo lo que se pidio)
    const E = V.ventaResuelta({ ...q, actual: 7, pedido: { por: 'Juan', n: 7 }, opciones: ['b', 'c'] }, 'A01');
    assert.match(E.texto, /^⬇️ Juan ya tocó Bajar en esta venta cuando STOCK decía 7, y ahora dice 7: no bajó\.\n[\s\S]*\nSi hace falta, ⬇️ bajalo ahora; si no, cerrala sin tocar\.$/);
    assert.strictEqual(E.botones[0][0].text, '⬇️ Bajar ahora (queda 5)');
    assert.match(V.ventaResuelta({ ...q, actual: null, producto: 'A01', pedido: { por: 'Juan', n: 7 }, opciones: ['c'] }, 'A01').texto, /^⬇️ Juan ya tocó Bajar en esta venta cuando STOCK decía 7\.\n/);
    assert.strictEqual(V.ventaResuelta({ r: 'sin-anotar', v, donde: 'marca' }, 'A01').texto, '❌ No pude anotar tu decisión en su renglón de VENTAS: después de cambiarla, su marca no se lee. No toqué el stock: corregilo a mano.');
  }],
  ['ventaRetomada (ronda 11, (F)): la MISMA venta, con el stock de ahora (ya habia bajado, lo verifico un admin o bajo ahora); sin producto, lo que se dijo del stock', () => {
    const P = { numero_serie: 'A01' }, INI = '✅ <b>Terminé la venta que quedó a medias</b> (es la misma: no es otra venta)\nd\n\n';
    assert.strictEqual(V.ventaRetomada('d', { p: P, yaBajo: true }, 6, 'x'), `${INI}📦 El stock de A01 ya había bajado; ahora STOCK dice 6.`);
    // (ronda 16, (d): lo que decidio el admin, dicho; una decision de una version anterior ('cambio'), "lo verificó un admin")
    assert.strictEqual(V.ventaRetomada('d', { p: P, verificada: 'bajo' }, undefined, 'x'), `${INI}📦 El stock de A01 lo bajó un admin.`);
    assert.strictEqual(V.ventaRetomada('d', { p: P, verificada: 'ya-bajo' }, undefined, 'x'), `${INI}📦 El stock de A01 ya estaba bajado (lo verificó un admin).`);
    assert.strictEqual(V.ventaRetomada('d', { p: P, verificada: 'sin-tocar' }, 5, 'x'), `${INI}📦 El stock de A01 no se tocó (un admin cerró la venta sin tocarlo); ahora STOCK dice 5.`);
    assert.strictEqual(V.ventaRetomada('d', { p: P, verificada: 'cambio' }, undefined, 'x'), `${INI}📦 El stock de A01 lo verificó un admin.`);
    assert.strictEqual(V.ventaRetomada('d', { p: P, antes: 5, queda: 4 }, 4, 'x'), `${INI}📦 El stock de A01 bajó ahora de 5 a 4; ahora STOCK dice 4.`);
    assert.strictEqual(V.ventaRetomada('d', null, undefined, '⚠️ No bajé el stock.'), `${INI}⚠️ No bajé el stock.`);
  }],
];

let ok = 0;
for (const [nombre, fn] of pruebas) {
  try { fn(); ok++; console.log('  ok  ' + nombre); } catch (e) { console.error(`  FALLO  ${nombre}\n    ${e.message}`); }
}
console.log(`\n${ok} tests OK${ok < pruebas.length ? `, ${pruebas.length - ok} FALLARON` : ''}`);
process.exit(ok === pruebas.length ? 0 : 1);
