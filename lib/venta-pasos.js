'use strict';
// LO QUE SE LE DICE A CADA PASO DE UNA VENTA (ronda 7 de la auditoria del stock, 24/11/2026: salio de lib/handlers.js -regla 18: la venta en su tema y
// handlers.js no crece-). La venta con factura, la rapida y "Registrar venta" del menu: lib/venta-operacion.js decide en la fila del producto y aca se dice, y se
// deja la operacion (lib/operacion.js) como corresponde: TERMINADA, ABIERTA (pudo quedar algo escrito: se retoma) o NADA (comprobado: no se escribio nada).
// (ronda 11, (D) y (F) del director) una venta RETOMADA nunca se cierra por un "tomado" (sigue abierta) y lo que se le dice al terminarla es que es LA MISMA.
const { venderOperacion, anotarVenta } = require('./venta-operacion');
const { revisarVenta, ventaAMedias, ventaAVerificar, ventaRetomada, stockRetomado } = require('./venta-avisos');
const { productoTomado } = require('./aprobacion-avisos');
const { nombreCorto } = require('./venta-descripcion');
const { BOTONES_OP } = require('./operacion-puerta');
const { preguntarAmbigua } = require('./operacion-ambigua');
const { cache } = require('./sheets');
const { mismaSerie } = require('./stock-movimientos');

/** El stock que el bot tiene leido de esa serie (la planilla, puesta en el cache), o undefined si no la tiene. */
const stockLeido = serie => { const p = cache.stock.find(s => mismaSerie(s.numero_serie, serie)); return p ? Number(p.stock_actual) : undefined; };
const SIGUE_ABIERTA = '🔄 Tu venta sigue como operación sin terminar: la termino cuando eso se resuelva (✅ Terminar).';

/** Los pasos de una venta para ese chat. ctx: { chatId, user, esAdmin, tgSend, avisarAdmins, avisarSinStock }. */
function pasosDeVenta({ chatId, user, esAdmin, tgSend, avisarAdmins, avisarSinStock }) {
  const MENU = [[{ text: '🏠 Menú', callback_data: 'main_menu' }]];
  /** Dos candidatos en esa hoja (ronda 8): queda esperando y se les pregunta a los admins (lib/operacion-ambigua.js). */
  const ambigua = (op, hoja) => preguntarAmbigua(op, hoja, { uid: String(user.telegram_id), nombre: user.nombre, esAdmin, chatId, tgSend, avisarAdmins });
  /** Baja el stock (con la operacion ya tomada) y, si no se pudo, dice por que. Devuelve lo de venderOperacion, o null si ya le dijo por que no. hoja: la de su renglon. */
  async function venderEnFila(op, serie, cantidad, noEncontrado, hoja) {
    const v = await venderOperacion(op, serie, cantidad, hoja);
    if (!v.falla) return v;
    // ('no': la escritura salio y Google pudo aplicarla tarde; 'sin-leer' / 'sin-nota' despues de haber intentado bajarlo: no se sabe. Quedan ABIERTAS con su marca)
    // (sin producto o sin stock no hay nada que reintentar: la confirmacion se cierra, sin contarla como hecha)
    // ((D): un "tomado" no cierra una venta RETOMADA -pudo haber escrito algo antes del reinicio-: sigue abierta)
    const sinLeer = ['sin-leer', 'sin-nota', 'repetida'].includes(v.falla);
    if (v.falla === 'no' || v.falla === 'pendiente' || (sinLeer && op.info().stock) || (v.falla === 'tomado' && op.reintento)) await op.reintentar(); else if (['no-encontrado', 'sin-stock'].includes(v.falla)) op.nada('', {}); else op.nada();
    const abierta = op.fase === 'reintentar';
    // ((5) del director, revisor r12: "No pude leer STOCK" solo si no se pudo leer; si fallo la nota a otra operacion abierta, se dice eso)
    // (09/12/2026: si la nota fallo porque la fila de SESIONES de la otra operacion esta ilegible, se dice eso: lo arregla un admin)
    const porQue = v.falla === 'sin-leer' ? '⚠️ No pude leer STOCK en la planilla (Google no contestó)' : v.falla === 'repetida' ? `⚠️ No sé qué producto es: ${v.rota} (un admin tiene que arreglarlo en la planilla)` : `⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de este producto lo que vi ${v.rota ? `porque ${v.rota} (un admin tiene que arreglarla en la planilla)` : '(Google no contestó)'}`;
    // (ronda 14, B1: un admin toco "Bajar" y falta anotar que quedo: la operacion sigue abierta con esa decision -no se cierra como dudosa- y lo termina el admin)
    if (v.falla === 'pendiente') { await tgSend(chatId, '⏸️ Tu venta espera que un admin termine de anotar su stock (ya tocó ⬇️ Bajar). Queda como operación sin terminar: NO la cargues de nuevo.', MENU); await avisarAdmins(`⚠️ <b>Venta a verificar</b> (de ${user.nombre}): ya tocaste ⬇️ Bajar y falta anotar que quedó. Tocá 🔄 Revisar venta.`, revisarVenta(v.p.numero_serie)); }
    else if (sinLeer) await tgSend(chatId, abierta ? `${porQue}: no sé todavía si el stock bajó. Quedó como operación sin terminar: con ✅ Terminar miro su marca; si no puedo probar que no bajó, la decide un admin (no se descuenta dos veces).` : `${porQue}: ${v.falla !== 'sin-nota' ? 'no vendí nada' : 'para no pisarla, no vendí nada'} y la venta sigue abierta. Tocá Confirmar de nuevo en un rato.`, abierta ? BOTONES_OP : MENU);
    else if (v.falla === 'no-encontrado') await tgSend(chatId, noEncontrado, MENU);
    else if (v.falla === 'sin-stock') await avisarSinStock(v.p);
    else if (v.falla === 'tomado') { const a = productoTomado(nombreCorto(v.p), v.p.numero_serie, v.otro, esAdmin, 'se vende'); await tgSend(chatId, abierta ? `${a.texto}\n${SIGUE_ABIERTA}` : a.texto, abierta ? BOTONES_OP : a.botones); }
    else if (v.falla === 'sin-anotar') await tgSend(chatId, '❌ No pude anotar la venta en la planilla antes de bajar el stock (Google no contestó): no toqué nada. Tocá Confirmar de nuevo en un rato.', MENU);
    else await tgSend(chatId, `❌ No pude escribir el stock de <b>${nombreCorto(v.p)}</b> (${v.p.numero_serie}) (Google no contestó): sigue en ${Number(v.p.stock_actual)}. La venta quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero). Al terminarla miro su marca en STOCK: si no puedo probar que no bajó, la decide un admin (nunca la descuento dos veces).`, BOTONES_OP);
    return null;
  }
  /** Los renglones de la venta (cada uno UNA vez, por su id) y lo que se dice. La venta DUDOSA se anota marcada, retiene su producto y los admins la resuelven con
   *  "🔄 Revisar venta"; un renglon que no se pudo confirmar deja la operacion ABIERTA (Terminar o cualquier toque la completa: no descuenta otra vez ni repite). */
  async function cerrarVenta(op, v, filas, detalle, stockTexto, okTexto, botones) {
    const { faltan, ambigua: hoja } = await anotarVenta(op, v, filas);
    if (hoja) return ambigua(op, hoja);   // (lo que falta se hace cuando un admin conteste)
    if (faltan.length) await op.reintentar();   // (lo que ya hizo -el stock- esta anotado en la operacion: el reintento no lo toca)
    if (v && v.dudosa) {
      const serie = v.p.numero_serie;
      const a = ventaAVerificar({ producto: nombreCorto(v.p), serie, antes: v.antes, queda: v.queda, sinFila: v.sinFila }, detalle, filas.map(x => x[0]), faltan, user.nombre);
      await tgSend(chatId, a.operador, faltan.length ? BOTONES_OP : esAdmin ? revisarVenta(serie) : botones);
      await avisarAdmins(a.admins, revisarVenta(serie));
      return;
    }
    if (faltan.length) {
      const a = ventaAMedias(faltan, detalle, v ? stockRetomado(v) : stockTexto, user.nombre);   // (ronda 16, (d): lo que se hizo de verdad, no un texto fijo)
      await tgSend(chatId, a.texto, a.botones);
      await avisarAdmins(a.admins, MENU);
      return;
    }
    await tgSend(chatId, op.reintento ? ventaRetomada(detalle, v, v ? stockLeido(v.p.numero_serie) : undefined, stockTexto) : okTexto, botones);   // ((F): es LA MISMA)
  }
  return { venderEnFila, cerrarVenta };
}

module.exports = { pasosDeVenta };
