'use strict';
// lib/aprobacion-avisos.js: lo que se le dice al admin (y al operador) despues de aprobar o rechazar, para CADA cosa que puede devolver lib/aprobacion.js
// (ronda 3 de la auditoria del stock, 24/11/2026). Puro: sin planilla ni Telegram. Lo que quedo a medio aprobar lleva "🔄 Revisar de nuevo", nunca "rechazalo";
// el operador se entera SOLO de lo que quedo en la planilla. Todo inventado. Correr desde bot-node:  node tests/correr.js aprobacion-avisos
const assert = require('assert');
const V = require('../lib/aprobacion-avisos');

const VER = [[{ text: '📋 Ver más', callback_data: 'pendientes' }, { text: '🏠 Menú', callback_data: 'main_menu' }]];
const PEND = [[{ text: '📋 Ver pendientes', callback_data: 'pendientes' }, { text: '🏠 Menú', callback_data: 'main_menu' }]];
const REVISAR = [[{ text: '🔄 Revisar de nuevo', callback_data: 'apr_M1' }], ...PEND];
const RECHAZAR = [[{ text: '❌ Rechazar', callback_data: 'rej_M1' }], ...VER];
const QUIEN = { nombre: 'Juan Pablo' };
const mov = (o) => ({ id_movimiento: 'M1', estado: 'pendiente', telegram_id_operador: 33, cantidad: 2, numero_serie: 'A01', ...o });
const apr = (x) => V.avisoDeAprobacion(x, QUIEN);
const rej = (x) => V.avisoDeRechazo(x, QUIEN, 'no corresponde');
const soloAdmin = (aviso, texto, botones) => { assert.deepStrictEqual(aviso, { admin: { texto, botones }, operador: null }); };

const pruebas = [
  ['revisar, yaProcesado y aMedio', () => {
    assert.deepStrictEqual(V.revisar('M1'), REVISAR);
    assert.deepStrictEqual(V.yaProcesado(mov({ estado: ' Aprobado ', nombre_aprobador: 'Rafa' })), { texto: '⚠️ El movimiento <b>M1</b> ya fue aprobado por Rafa. No se tocó nada.', botones: PEND });
    assert.deepStrictEqual(V.yaProcesado(mov({ estado: 'rechazado' })).texto, '⚠️ El movimiento <b>M1</b> ya fue rechazado. No se tocó nada.');
    assert.deepStrictEqual(V.yaProcesado(mov({ estado: '' })).texto, '⚠️ El movimiento <b>M1</b> ya no está pendiente. No se tocó nada.');
    assert.deepStrictEqual(V.yaProcesado({ id_movimiento: 'M1' }).texto, '⚠️ El movimiento <b>M1</b> ya no está pendiente. No se tocó nada.');
    const tomado = '⏳ <b>Bell Casco</b> (A01) tiene el movimiento <b>M0</b> a medio aprobar: hasta que un admin lo resuelva (🔄 Revisar de nuevo) no se vende. No toqué nada.';
    assert.deepStrictEqual(V.productoTomado('Bell Casco', 'A01', 'M0', true, 'se vende'), { texto: tomado, botones: [[{ text: '🔄 Revisar de nuevo', callback_data: 'apr_M0' }], ...PEND] });
    assert.deepStrictEqual(V.productoTomado('Bell Casco', 'A01', 'M0', false, 'se vende'), { texto: tomado, botones: [[{ text: '🏠 Menú', callback_data: 'main_menu' }]] }, 'al operador, sin el boton de aprobar');
    assert.deepStrictEqual(V.aMedio(mov()),{ texto: '⚠️ El movimiento <b>M1</b> quedó a medio aprobar: no se puede rechazar así (el stock pudo haber cambiado ya). Tocá 🔄 Revisar de nuevo: relee la planilla y lo termina, o te dice lo que ve.', botones: REVISAR });
  }],

  ['aprobar: cada resultado con su texto y sus botones; el operador solo con "aprobado"', () => {
    soloAdmin(apr({ r: 'no-encontrado', movId: 'M1' }), 'Movimiento no encontrado.', null);
    soloAdmin(apr({ r: 'sin-leer', movId: 'M1' }), '⚠️ No pude leer la planilla (Google no contestó), así que no toqué nada del movimiento <b>M1</b>. Probá de nuevo en un rato.', REVISAR);
    soloAdmin(apr({ r: 'ya-procesado', mov: mov({ estado: 'aprobado', nombre_aprobador: 'Rafa' }) }), '⚠️ El movimiento <b>M1</b> ya fue aprobado por Rafa. No se tocó nada.', PEND);
    soloAdmin(apr({ r: 'sin-producto', mov: mov(), serie: 'X9', estado: 'pendiente' }), '❌ No encontré el producto <b>X9</b> en STOCK, así que no aprobé el movimiento <b>M1</b>: sigue pendiente. Revisá el número de serie en la planilla.', VER);
    soloAdmin(apr({ r: 'sin-producto', mov: mov(), serie: '', estado: 'aprobando' }), '❌ No encontré el producto <b>(sin número de serie)</b> en STOCK, así que no aprobé el movimiento <b>M1</b>: sigue a medio aprobar. Revisá el número de serie en la planilla o rechazalo (su stock no se puede deshacer: el producto no está).', RECHAZAR);
    soloAdmin(apr({ r: 'tipo-malo', mov: mov(), tipo: 'Entradas', estado: 'pendiente' }),
      '❌ El tipo del movimiento <b>M1</b> es "<code>Entradas</code>": tiene que ser entrada o salida. No lo aprobé ni toqué el stock: corregilo en la planilla o rechazalo.', VER);
    soloAdmin(apr({ r: 'tipo-malo', mov: mov(), tipo: '<x>', estado: 'aprobando' }), '❌ El tipo del movimiento <b>M1</b> es "<code> x </code>": tiene que ser entrada o salida. No lo aprobé ni toqué el stock: corregilo en la planilla y tocá 🔄 Revisar de nuevo.', VER);
    soloAdmin(apr({ r: 'cantidad-mala', mov: mov({ cantidad: '<3>&' }) }), '❌ La cantidad del movimiento <b>M1</b> es "<code> 3  </code>": tiene que ser un número entero mayor a 0. No lo aprobé ni toqué el stock: corregilo en la planilla o rechazalo.', VER);
    soloAdmin(apr({ r: 'salida-de-mas', mov: mov(), serie: 'A01', cant: 9, antes: 5 }), '❌ El movimiento <b>M1</b> saca 9 de <b>A01</b> pero en stock hay 5. No lo aprobé ni toqué el stock: revisalo o rechazalo.', VER);
    soloAdmin(apr({ r: 'unidad-unica', mov: mov(), serie: 'B01', nuevo: 2, estado: 'pendiente' }), '❌ <b>B01</b> es una bici (o cuadro) con su propio número de serie: no se le suman unidades (quedaría con 2). No aprobé el movimiento <b>M1</b>: cada unidad nueva se carga como producto nuevo, con su serie.', VER);
    soloAdmin(apr({ r: 'unidad-unica', mov: mov(), serie: 'B01', nuevo: 2, estado: 'aprobando' }), '❌ <b>B01</b> es una bici (o cuadro) con su propio número de serie: no se le suman unidades (quedaría con 2). El movimiento <b>M1</b> quedó a medio aprobar con el stock sin tocar: rechazalo y cargá cada unidad nueva como producto nuevo, con su serie.', RECHAZAR);
    soloAdmin(apr({ r: 'no-empezo', mov: mov(), serie: 'A01', antes: 5 }), '❌ No pude empezar la aprobación del movimiento <b>M1</b> (Google no contestó): no toqué el stock de <b>A01</b> (sigue en 5) y el movimiento sigue pendiente. Tocá Aprobar de nuevo.', VER);
    soloAdmin(apr({ r: 'dudoso', mov: mov(), serie: 'A01', antes: 5, nuevo: 7 }), '⚠️ No pude confirmar con Google si quedó escrito el stock de <b>A01</b>. El movimiento <b>M1</b> quedó a medio aprobar (el stock de antes era 5). Tocá 🔄 Revisar de nuevo: relee la planilla y, si el stock ya está en 7, solo lo cierra (no suma dos veces); si sigue en 5, lo aplica; si dice otra cosa, no toca nada y te avisa.', REVISAR);
    soloAdmin(apr({ r: 'stock-no', mov: mov(), serie: 'A01', antes: 5 }), '❌ No pude escribir el stock de <b>A01</b> (Google no contestó): sigue en 5. El movimiento <b>M1</b> quedó a medio aprobar: tocá 🔄 Revisar de nuevo (si el stock sigue en 5, lo aplica).', REVISAR);
    soloAdmin(apr({ r: 'no-toco', mov: mov(), serie: 'A01', antes: 5, nuevo: 7, actual: 4 }), '⚠️ El movimiento <b>M1</b> quedó a medio aprobar y no lo toco: cuando empezó, el stock de <b>A01</b> era 5 (tenía que quedar en 7) y ahora STOCK dice 4. Algo más lo cambió en el medio: revisá STOCK y MOVIMIENTOS_PENDIENTES a mano y después tocá 🔄 Revisar de nuevo.', REVISAR);
    soloAdmin(apr({ r: 'no-toco', mov: mov(), serie: 'A01', antes: null, nuevo: null, actual: 7 }), '⚠️ El movimiento <b>M1</b> quedó a medio aprobar pero no tiene anotado el stock de antes (columna stock_antes), y STOCK dice 7 para <b>A01</b>. No toqué nada: revisá STOCK y MOVIMIENTOS_PENDIENTES a mano.', REVISAR);
    // revision r3: producto TOMADO por otro "aprobando", la pestana sin columna T, la duda de la fase 1 (el stock NO se toco)
    soloAdmin(apr({ r: 'tomado', mov: mov(), serie: 'A01', otro: 'M0' }), '⏳ <b>A01</b> tiene el movimiento <b>M0</b> a medio aprobar: hasta resolverlo no apruebo otro movimiento de ese producto (ni se vende ni se traslada). Tocá 🔄 Revisar de nuevo y después aprobá <b>M1</b>.',
      [[{ text: '🔄 Revisar de nuevo', callback_data: 'apr_M0' }], ...PEND]);
    // ronda 5: lo que lo toma puede ser una venta a verificar (VTA-<serie>): su "Revisar" es el de la venta
    soloAdmin(apr({ r: 'tomado', mov: mov(), serie: 'A01', otro: 'VTA-A01' }), '⏳ <b>A01</b> tiene una venta a verificar (no se pudo confirmar si bajó su stock): hasta resolverlo no apruebo otro movimiento de ese producto (ni se vende ni se traslada). Tocá 🔄 Revisar de nuevo y después aprobá <b>M1</b>.',
      [[{ text: '🔄 Revisar de nuevo', callback_data: 'vver_A01' }], ...PEND]);
    soloAdmin(apr({ r: 'sin-columna-t', mov: mov(), serie: 'A01' }), '❌ Falta la columna T en MOVIMIENTOS_PENDIENTES (ahí anoto el stock de antes de cada aprobación): no aprobé el movimiento <b>M1</b> ni toqué el stock. Hay que agregarla en la planilla (título <code>stock_antes</code> en T1): avisale a Juan Pablo. Lo demás (altas, rechazos, ventas) sigue andando.', VER);
    soloAdmin(apr({ r: 'dudoso-marca', mov: mov(), serie: 'A01', antes: 5 }), '⚠️ No pude confirmar con Google si el movimiento <b>M1</b> quedó marcado "aprobando". El stock de <b>A01</b> NO se tocó (sigue en 5). Tocá 🔄 Revisar de nuevo: relee la planilla y sigue desde donde quedó.', REVISAR);
    soloAdmin(apr({ r: 'sin-cerrar', mov: mov(), serie: 'A01', final: 7 }), '⚠️ Movimiento <b>M1</b>: el stock de <b>A01</b> SÍ quedó en 7, pero no pude marcarlo aprobado en la planilla. Tocá 🔄 Revisar de nuevo: ve que el stock ya está y solo lo cierra (no suma dos veces).', REVISAR);
    assert.deepStrictEqual(apr({ r: 'aprobado', mov: mov(), serie: 'A01', final: 7, historial: true }), { admin: { texto: '✅ Movimiento <b>M1</b> aprobado.\nStock actualizado.', botones: VER }, operador: { chatId: 33, texto: '✅ Tu movimiento <b>M1</b> fue aprobado por Juan Pablo.' } });
    assert.deepStrictEqual(apr({ r: 'aprobado', mov: mov({ telegram_id_operador: '' }), serie: 'A01', final: 7, historial: false }), { admin: { texto: '✅ Movimiento <b>M1</b> aprobado: el stock de <b>A01</b> quedó en 7.\n⚠️ No pude escribir su renglón en HISTORIAL.', botones: VER }, operador: null });
  }],

  ['rechazar: cada resultado; el operador se entera SOLO si quedo "rechazado"; lo que falta (HISTORIAL, la fila del producto nuevo) se dice', () => {
    soloAdmin(rej({ r: 'no-encontrado', movId: 'M1' }), 'Movimiento no encontrado.', null);
    soloAdmin(rej({ r: 'sin-leer', movId: 'M1' }), '⚠️ No pude leer la planilla (Google no contestó): no rechacé el movimiento <b>M1</b>. Probá de nuevo en un rato.', VER);
    soloAdmin(rej({ r: 'a-medio', mov: mov({ estado: 'aprobando' }) }), V.aMedio(mov()).texto, REVISAR);
    soloAdmin(rej({ r: 'ya-procesado', mov: mov({ estado: 'aprobado' }) }), '⚠️ El movimiento <b>M1</b> ya fue aprobado. No se tocó nada.', PEND);
    soloAdmin(rej({ r: 'rechazo-no', mov: mov() }), '❌ No pude marcar el movimiento <b>M1</b> como rechazado (Google no contestó): sigue pendiente y no le avisé a nadie. Rechazalo de nuevo.', VER);
    soloAdmin(rej({ r: 'rechazo-dudoso', mov: mov() }), '⚠️ No pude confirmar con Google si el movimiento <b>M1</b> quedó rechazado, así que no le avisé al operador. Mirá MOVIMIENTOS_PENDIENTES: si no dice "rechazado", rechazalo de nuevo.', VER);
    const operador = { chatId: 33, texto: '❌ Tu movimiento <b>M1</b> fue rechazado por Juan Pablo.\nMotivo: no corresponde' };
    assert.deepStrictEqual(rej({ r: 'rechazado', mov: mov(), historial: true, sacado: null }), { admin: { texto: '❌ Movimiento <b>M1</b> rechazado.', botones: VER }, operador });
    assert.deepStrictEqual(rej({ r: 'rechazado', mov: mov(), historial: true, sacado: true }).admin.texto, '❌ Movimiento <b>M1</b> rechazado.');
    assert.deepStrictEqual(rej({ r: 'rechazado', mov: mov({ numero_serie: '', id_producto: 'A09' }), historial: false, sacado: false }),
      { admin: { texto: '❌ Movimiento <b>M1</b> rechazado.\n⚠️ No pude escribir su renglón en HISTORIAL.\n⚠️ No pude sacar de STOCK la fila del producto nuevo <b>A09</b> (queda con stock 0): sacala a mano.', botones: VER }, operador });
    assert.strictEqual(rej({ r: 'rechazado', mov: mov({ telegram_id_operador: undefined }), historial: true, sacado: null }).operador, null);
    // ronda 4: un "aprobando" TRABADO se rechaza y se dice por que se pudo
    assert.strictEqual(rej({ r: 'rechazado', mov: mov(), historial: true, sacado: null, traba: 'sin-producto' }).admin.texto, '❌ Movimiento <b>M1</b> rechazado.\n(Estaba a medio aprobar, pero su producto <b>A01</b> ya no está en STOCK: no había stock que deshacer.)');
    assert.strictEqual(rej({ r: 'rechazado', mov: mov({ numero_serie: '', id_producto: 'B01' }), historial: false, sacado: null, traba: 'cambio-tipo' }).admin.texto, '❌ Movimiento <b>M1</b> rechazado.\n(Estaba a medio aprobar, pero <b>B01</b> ahora es una bici o un cuadro (una sola unidad) y su stock no se había tocado.)\n⚠️ No pude escribir su renglón en HISTORIAL.');
    assert.match(rej({ r: 'rechazado', mov: mov({ numero_serie: '', id_producto: '' }), historial: true, sacado: null, traba: 'sin-producto' }).admin.texto, /su producto <b>\(sin número de serie\)<\/b> ya no está/);
  }],
];

let ok = 0;
for (const [nombre, fn] of pruebas) {
  try { fn(); ok++; console.log('  ok  ' + nombre); } catch (e) { console.error(`  FALLO  ${nombre}\n    ${e.message}`); }
}
console.log(`\n${ok} tests OK${ok < pruebas.length ? `, ${pruebas.length - ok} FALLARON` : ''}`);
process.exit(ok === pruebas.length ? 0 : 1);
