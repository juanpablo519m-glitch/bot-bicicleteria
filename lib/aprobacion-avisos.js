'use strict';
// LO QUE SE LE DICE AL ADMIN (y al operador) despues de aprobar o rechazar un movimiento (regla 18: los textos aparte de lib/aprobacion.js, que decide).
// Puro: recibe lo que devolvio la aprobacion o el rechazo ({ r, ... }) y arma los mensajes; el que llama los manda FUERA de la fila del producto.
// Lo que quedo a medio aprobar lleva el boton "🔄 Revisar de nuevo" (vuelve a aprobar: relee la planilla y decide con la regla), nunca "rechazalo".

const VER = [[{ text: '📋 Ver más', callback_data: 'pendientes' }, { text: '🏠 Menú', callback_data: 'main_menu' }]];
const PENDIENTES = [[{ text: '📋 Ver pendientes', callback_data: 'pendientes' }, { text: '🏠 Menú', callback_data: 'main_menu' }]];
/** El boton que relee la planilla y decide (es el mismo "Aprobar": un "aprobando" se retoma con la regla). */
const revisar = id => [[{ text: '🔄 Revisar de nuevo', callback_data: esVenta(id) ? `vver_${id.slice(4)}` : `apr_${id}` }], ...PENDIENTES];
/** Lo que toma un producto puede ser una venta a verificar (ronda 5: lib/stock-movimientos.js retenerVenta), con id VTA-<serie>: su "Revisar" es otro boton. */
const { ARREGLO } = require('./sesion-ilegible');
const { esApodo, filaCambiada } = require('./serie-repetida');
const { esc } = require('./utils');
const esVenta = id => String(id).startsWith('VTA-');
const loTiene = id => (esVenta(id) ? 'una venta a verificar (no se pudo confirmar si bajó su stock)' : `el movimiento <b>${id}</b> a medio aprobar`);
const idDe = x => (x.mov ? x.mov.id_movimiento : x.movId);
/** Un "aprobando" TRABADO (su producto ya no esta, o ahora es una bici) se puede rechazar (ronda 4): el boton, arriba de los de siempre. */
const conRechazar = id => [[{ text: '❌ Rechazar', callback_data: `rej_${id}` }], ...VER];
/** Lo que se agrega al rechazo de un "aprobando" trabado: por que se pudo rechazar. */
const POR_QUE_TRABA = {
  'sin-producto': serie => `(Estaba a medio aprobar, pero su producto <b>${serie}</b> ya no está en STOCK: no había stock que deshacer.)`,
  'cambio-tipo': serie => `(Estaba a medio aprobar, pero <b>${serie}</b> ahora es una bici o un cuadro (una sola unidad) y su stock no se había tocado.)`,
  'fila-cambiada': (serie, mov) => `⚠️ Estaba a medio aprobar. ${filaCambiada(serie)} ${deCuanto(mov)}: si ya había cambiado, quedó cambiado. Miralo en la planilla y corregilo a mano si hace falta.`,
};
/** El stock de antes de ese movimiento y lo que mueve, para mirarlo a mano (22/12/2026: el bot no encuentra su fila, asi que no sabe si ya cambio). */
const deCuanto = mov => {
  const antes = mov.stock_antes.trim();   // (siempre texto: lib/sheets.js loadSheet)
  return `Cuando empezó${antes ? `, su stock era <b>${esc(antes)}</b>` : ' no quedó anotado cuánto stock tenía,'} y el movimiento es ${esc(mov.tipo)} de <b>${esc(mov.cantidad)}</b>`;
};
const mirarAntes = mov => `${deCuanto(mov)}. Antes de rechazarlo mirá en la planilla cuánto dice ahora: si ya cambió, el rechazo no lo vuelve atrás (corregilo a mano).`;
/** Lo que se le pide al admin para rechazar; traba: la de uno "aprobando" (lib/aprobacion.js trabaDelMovimiento). */
const pedirMotivo = (traba, mov) => `${traba === 'fila-cambiada' ? `⚠️ ${filaCambiada(mov.numero_serie || mov.id_producto)}\n${mirarAntes(mov)}\n\n` : ''}Motivo del rechazo:`;

/** "ya fue aprobado por X" / "ya no está pendiente". */
function yaProcesado(mov) {
  const est = String(mov.estado || '').trim().toLowerCase();
  const quien = mov.nombre_aprobador ? ` por ${mov.nombre_aprobador}` : '';
  return { texto: `⚠️ El movimiento <b>${mov.id_movimiento}</b> ${est ? 'ya fue ' + est + quien : 'ya no está pendiente'}. No se tocó nada.`, botones: PENDIENTES };
}
/** A medio aprobar: no se rechaza ni se aprueba "de cero"; se revisa. */
const aMedio = mov => ({ texto: `⚠️ El movimiento <b>${mov.id_movimiento}</b> quedó a medio aprobar: no se puede rechazar así (el stock pudo haber cambiado ya). Tocá 🔄 Revisar de nuevo: relee la planilla y lo termina, o te dice lo que ve.`, botones: revisar(mov.id_movimiento) });

/** Una venta o un traslado de un producto TOMADO (tiene el movimiento `otroId` a medio aprobar): no se hace. Al admin, el boton para revisarlo; al operador, el menu. */
const productoTomado = (nombre, serie, otroId, esAdmin, que) => ({
  texto: `⏳ <b>${nombre}</b> (${serie}) tiene ${loTiene(otroId)}: hasta que un admin lo resuelva (🔄 Revisar de nuevo) no ${que}. No toqué nada.`,
  botones: esAdmin ? revisar(otroId) : [[{ text: '🏠 Menú', callback_data: 'main_menu' }]],
});

/** Lo que pasa con lo que esta a medio aprobar cuando lo revisen (una sola version del texto). */
const LA_REGLA = (antes, nuevo) => `Tocá 🔄 Revisar de nuevo: relee la planilla y, si el stock ya está en ${nuevo}, solo lo cierra (no suma dos veces); si sigue en ${antes}, lo aplica; si dice otra cosa, no toca nada y te avisa.`;

/** Despues de aprobar: { admin: { texto, botones }, operador: { chatId, texto } | null }. quien: el admin que toco ({ nombre }). */
function avisoDeAprobacion(x, quien) {
  const id = idDe(x);
  const solo = (texto, botones = VER) => ({ admin: { texto, botones }, operador: null });
  switch (x.r) {
    case 'no-encontrado': return solo('Movimiento no encontrado.', null);
    // (09/12/2026: si la nota a OTRA operacion abierta fallo porque la fila de SESIONES de su usuario esta ilegible, se dice eso y que hacer, no "Google no contestó")
    case 'sin-leer': return solo(x.rota ? `⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de ese producto lo que vi porque ${x.rota}: no toqué nada del movimiento <b>${id}</b>. ${ARREGLO}.` : `⚠️ No pude leer la planilla (Google no contestó), así que no toqué nada del movimiento <b>${id}</b>. Probá de nuevo en un rato.`, revisar(id));
    case 'repetida': return solo(`⚠️ No toqué nada del movimiento <b>${id}</b>: ${x.rota}. Dejá una sola con ese número en la planilla, o rechazá el movimiento y cargalo de nuevo eligiendo el producto.`, revisar(id));
    case 'ya-procesado': { const y = yaProcesado(x.mov); return solo(y.texto, y.botones); }
    case 'sin-producto': if (esApodo(x.serie)) return x.estado === 'aprobando'
      ? solo(`⚠️ ${filaCambiada(x.serie)} No toqué nada del movimiento <b>${id}</b>: sigue a medio aprobar.\n${mirarAntes(x.mov)}`, conRechazar(id))
      : solo(`⚠️ ${filaCambiada(x.serie)} No aprobé el movimiento <b>${id}</b> ni toqué el stock: sigue pendiente. Rechazalo y cargalo de nuevo eligiendo el producto.`);
      return x.estado === 'aprobando'
      ? solo(`❌ No encontré el producto <b>${x.serie || '(sin número de serie)'}</b> en STOCK, así que no aprobé el movimiento <b>${id}</b>: sigue a medio aprobar. Revisá el número de serie en la planilla o rechazalo (su stock no se puede deshacer: el producto no está).`, conRechazar(id))
      : solo(`❌ No encontré el producto <b>${x.serie || '(sin número de serie)'}</b> en STOCK, así que no aprobé el movimiento <b>${id}</b>: sigue pendiente. Revisá el número de serie en la planilla.`);
    case 'tipo-malo': return solo(`❌ El tipo del movimiento <b>${id}</b> es "<code>${x.tipo.replace(/[<>&]/g, ' ')}</code>": tiene que ser entrada o salida. No lo aprobé ni toqué el stock: corregilo en la planilla${x.estado === 'aprobando' ? ' y tocá 🔄 Revisar de nuevo' : ' o rechazalo'}.`);
    case 'cantidad-mala': return solo(`❌ La cantidad del movimiento <b>${id}</b> es "<code>${String(x.mov.cantidad).replace(/[<>&]/g, ' ')}</code>": tiene que ser un número entero mayor a 0. No lo aprobé ni toqué el stock: corregilo en la planilla o rechazalo.`);
    case 'salida-de-mas': return solo(`❌ El movimiento <b>${id}</b> saca ${x.cant} de <b>${x.serie}</b> pero en stock hay ${x.antes}. No lo aprobé ni toqué el stock: revisalo o rechazalo.`);
    case 'unidad-unica': return x.estado === 'aprobando'
      ? solo(`❌ <b>${x.serie}</b> es una bici (o cuadro) con su propio número de serie: no se le suman unidades (quedaría con ${x.nuevo}). El movimiento <b>${id}</b> quedó a medio aprobar con el stock sin tocar: rechazalo y cargá cada unidad nueva como producto nuevo, con su serie.`, conRechazar(id))
      : solo(`❌ <b>${x.serie}</b> es una bici (o cuadro) con su propio número de serie: no se le suman unidades (quedaría con ${x.nuevo}). No aprobé el movimiento <b>${id}</b>: cada unidad nueva se carga como producto nuevo, con su serie.`);
    case 'no-empezo': return solo(`❌ No pude empezar la aprobación del movimiento <b>${id}</b> (Google no contestó): no toqué el stock de <b>${x.serie}</b> (sigue en ${x.antes}) y el movimiento sigue pendiente. Tocá Aprobar de nuevo.`);
    case 'tomado': return solo(`⏳ <b>${x.serie}</b> tiene ${loTiene(x.otro)}: hasta resolverlo no apruebo otro movimiento de ese producto (ni se vende ni se traslada). Tocá 🔄 Revisar de nuevo y después aprobá <b>${id}</b>.`, revisar(x.otro));
    case 'sin-columna-t': return solo(`❌ Falta la columna T en MOVIMIENTOS_PENDIENTES (ahí anoto el stock de antes de cada aprobación): no aprobé el movimiento <b>${id}</b> ni toqué el stock. Hay que agregarla en la planilla (título <code>stock_antes</code> en T1): avisale a Juan Pablo. Lo demás (altas, rechazos, ventas) sigue andando.`);
    case 'dudoso-marca': return solo(`⚠️ No pude confirmar con Google si el movimiento <b>${id}</b> quedó marcado "aprobando". El stock de <b>${x.serie}</b> NO se tocó (sigue en ${x.antes}). Tocá 🔄 Revisar de nuevo: relee la planilla y sigue desde donde quedó.`, revisar(id));
    case 'dudoso': return solo(`⚠️ No pude confirmar con Google si quedó escrito el stock de <b>${x.serie}</b>. El movimiento <b>${id}</b> quedó a medio aprobar (el stock de antes era ${x.antes}). ${LA_REGLA(x.antes, x.nuevo)}`, revisar(id));
    case 'stock-no': return solo(`❌ No pude escribir el stock de <b>${x.serie}</b> (Google no contestó): sigue en ${x.antes}. El movimiento <b>${id}</b> quedó a medio aprobar: tocá 🔄 Revisar de nuevo (si el stock sigue en ${x.antes}, lo aplica).`, revisar(id));
    case 'no-toco': return solo(x.antes === null
      ? `⚠️ El movimiento <b>${id}</b> quedó a medio aprobar pero no tiene anotado el stock de antes (columna stock_antes), y STOCK dice ${x.actual} para <b>${x.serie}</b>. No toqué nada: revisá STOCK y MOVIMIENTOS_PENDIENTES a mano.`
      : `⚠️ El movimiento <b>${id}</b> quedó a medio aprobar y no lo toco: cuando empezó, el stock de <b>${x.serie}</b> era ${x.antes} (tenía que quedar en ${x.nuevo}) y ahora STOCK dice ${x.actual}. Algo más lo cambió en el medio: revisá STOCK y MOVIMIENTOS_PENDIENTES a mano y después tocá 🔄 Revisar de nuevo.`, revisar(id));
    case 'sin-cerrar': return solo(`⚠️ Movimiento <b>${id}</b>: el stock de <b>${x.serie}</b> SÍ quedó en ${x.final}, pero no pude marcarlo aprobado en la planilla. Tocá 🔄 Revisar de nuevo: ve que el stock ya está y solo lo cierra (no suma dos veces).`, revisar(id));
    default: return {   // 'aprobado'
      admin: { texto: x.historial ? `✅ Movimiento <b>${id}</b> aprobado.\nStock actualizado.` : `✅ Movimiento <b>${id}</b> aprobado: el stock de <b>${x.serie}</b> quedó en ${x.final}.\n⚠️ No pude escribir su renglón en HISTORIAL.`, botones: VER },
      operador: x.mov.telegram_id_operador ? { chatId: x.mov.telegram_id_operador, texto: `✅ Tu movimiento <b>${id}</b> fue aprobado por ${quien.nombre}.` } : null,
    };
  }
}

/** Despues de rechazar (mismo formato). El operador se entera SOLO si el movimiento quedo "rechazado" en la planilla. */
function avisoDeRechazo(x, quien, motivo) {
  const id = idDe(x);
  const solo = (texto, botones = VER) => ({ admin: { texto, botones }, operador: null });
  switch (x.r) {
    case 'no-encontrado': return solo('Movimiento no encontrado.', null);
    case 'sin-leer': return solo(x.rota ? `⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de ese producto lo que vi porque ${x.rota}: no rechacé el movimiento <b>${id}</b>. ${ARREGLO}.` : `⚠️ No pude leer la planilla (Google no contestó): no rechacé el movimiento <b>${id}</b>. Probá de nuevo en un rato.`);
    case 'repetida': return solo(`⚠️ No rechacé el movimiento <b>${id}</b>: ${x.rota}. Dejá una sola con ese número en la planilla y probá de nuevo.`);
    case 'a-medio': { const a = aMedio(x.mov); return solo(a.texto, a.botones); }
    case 'ya-procesado': { const y = yaProcesado(x.mov); return solo(y.texto, y.botones); }
    case 'rechazo-no': return solo(`❌ No pude marcar el movimiento <b>${id}</b> como rechazado (Google no contestó): sigue pendiente y no le avisé a nadie. Rechazalo de nuevo.`);
    case 'rechazo-dudoso': return solo(`⚠️ No pude confirmar con Google si el movimiento <b>${id}</b> quedó rechazado, así que no le avisé al operador. Mirá MOVIMIENTOS_PENDIENTES: si no dice "rechazado", rechazalo de nuevo.`);
    default: {   // 'rechazado'
      const faltas = [];
      if (x.traba) faltas.push(POR_QUE_TRABA[x.traba](x.mov.numero_serie || x.mov.id_producto || '(sin número de serie)', x.mov));
      if (!x.historial) faltas.push('⚠️ No pude escribir su renglón en HISTORIAL.');
      if (x.sacado === false) faltas.push(`⚠️ No pude sacar de STOCK la fila del producto nuevo <b>${x.mov.numero_serie || x.mov.id_producto}</b> (queda con stock 0): sacala a mano.`);
      return {
        admin: { texto: [`❌ Movimiento <b>${id}</b> rechazado.`, ...faltas].join('\n'), botones: VER },
        operador: x.mov.telegram_id_operador ? { chatId: x.mov.telegram_id_operador, texto: `❌ Tu movimiento <b>${id}</b> fue rechazado por ${quien.nombre}.\nMotivo: ${motivo}` } : null,
      };
    }
  }
}

module.exports = { yaProcesado, aMedio, pedirMotivo, revisar, productoTomado, avisoDeAprobacion, avisoDeRechazo };
