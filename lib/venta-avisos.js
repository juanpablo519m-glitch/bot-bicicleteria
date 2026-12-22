'use strict';
// LO QUE SE DICE DE UNA VENTA QUE NO SALIO REDONDA (regla 18: los textos aparte; lib/venta-operacion.js decide). Puro: sin planilla ni Telegram.
// Ronda 4 y 5 de la auditoria del stock (24/11/2026), regla del director: UNA VENTA NUNCA SE PIERDE NI SE DUPLICA.
//  - "a medias": el stock bajo pero no se pudo confirmar su renglon (VENTAS_*, FACTURAS) -> queda como OPERACION SIN TERMINAR (lib/operacion.js): ✅ Terminar
//    (o cualquier otro toque) la completa sin descontar otra vez ni repetir lo que ya quedo. Ronda 7 (R2): SIN "Cancelar" (la venta ya bajo el stock: no se
//    abandona) y se les avisa a los admins. Nunca "registrada" ni "anotala a mano" (si el renglon habia quedado, seria doble).
//  - "a verificar": no se pudo confirmar si el stock bajo (ni leer la planilla) -> la venta se anota IGUAL, marcada, su producto queda retenido y los admins
//    la resuelven con "🔄 Revisar venta" (ronda 12: el bot lee la planilla y le muestra al admin el stock de ahora; el decide y el bot escribe -nadie resta a
//    ojo-; con la prueba del id, el bot lo anota solo).
//  - (ronda 11) la venta RETOMADA (tras un reinicio, o con ✅ Terminar) dice que es LA MISMA y el stock de ahora; lo que decidio un admin con "Revisar venta"
//    queda anotado (si no se pudo anotar, se dice: sigue retenida).
const { MARCA } = require('./venta-retenidas');
const { BOTONES_OP } = require('./operacion-puerta');
const { botonesAmbigua } = require('./operacion-ambigua');
const { ARREGLO } = require('./sesion-ilegible');

const MENU = [[{ text: '🏠 Menú', callback_data: 'main_menu' }]];
/** No encontrar la fila NO es "no hay stock que bajar" (22/12/2026): puede seguir ahi con otra serie. */
const SIN_FILA = 'No encuentro su fila en STOCK: le pudieron cambiar la serie u otro dato, o la borraron.';
/** El boton de un admin para resolver la venta a verificar de esa serie. */
const revisarVenta = serie => [[{ text: '🔄 Revisar venta', callback_data: `vver_${serie}` }], ...MENU];

/** El stock bajo pero no se pudo confirmar esos renglones: la venta queda como operacion sin terminar. { texto, botones, admins } (admins: lo que se les avisa). */
const ventaAMedias = (hojas, detalle, stockTexto, vendedor) => ({
  texto: `⚠️ <b>Venta a medias</b>\n${detalle}\n\n${stockTexto}\n❌ No pude confirmar que quedó anotada en ${hojas.join(' ni en ')} (Google no contestó). Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero). El stock no se descuenta otra vez y lo que ya quedó no se repite. NO la cargues de nuevo.`,
  botones: BOTONES_OP,
  admins: `⚠️ <b>Venta a medias</b> (de ${vendedor})\n${detalle}\n\n${stockTexto}\nNo pude confirmar que quedó anotada en ${hojas.join(' ni en ')}. Quedó anotada como operación sin terminar: la completo apenas Google conteste (no la carguen de nuevo).`,
});

/** El stock DUDOSO: { operador, admins } (los textos; a los admins va con revisarVenta). v: { producto, serie, antes, queda, sinFila }; hojas: donde se anoto (marcada);
 *  faltan: las que no se pudieron confirmar. */
function ventaAVerificar(v, detalle, hojas, faltan, vendedor) {
  const duda = `No pude confirmar con Google si el stock de <b>${v.producto}</b> (${v.serie}) bajó de ${v.antes} a ${v.queda}.${v.sinFila ? ` ${SIN_FILA} Hay que mirar su stock en la planilla a mano.` : ''}`;
  const anotada = faltan.length ? `❌ Tampoco pude confirmar que quedó anotada en ${faltan.join(' ni en ')}: quedó como operación sin terminar y la anoto (marcada «${MARCA}») apenas Google conteste.` : `La anoté igual en ${hojas.join(' y en ')} marcada «${MARCA}».`;
  return {
    operador: `⚠️ <b>Venta a verificar</b>\n${detalle}\n\n⚠️ ${duda} ${anotada} Ya les avisé a los admins: NO la repitas.`,
    admins: `⚠️ <b>Venta a verificar</b> (de ${vendedor})\n${detalle}\n\n${duda} ${anotada}\nHasta que la revises, <b>${v.serie}</b> no se vende ni se traslada. Tocá 🔄 Revisar venta: te muestro el stock de ahora y decidís vos (lo que elijas queda anotado: no se vuelve a bajar).`,
  };
}

/** La venta retomada (la MISMA que quedo a medias, no otra): su texto, con su detalle y el stock. v: lo que devolvio venderOperacion (null: una venta que no baja
 *  stock -se dice sinStock-); ahora: el stock que el bot tiene leido de ese producto (undefined si no lo tiene). */
function ventaRetomada(detalle, v, ahora, sinStock) {
  return `✅ <b>Terminé la venta que quedó a medias</b> (es la misma: no es otra venta)\n${detalle}\n\n${v ? stockRetomado(v, ahora) : sinStock}`;
}
// (ronda 16, (d) del director: lo que se dice del stock sale de lo que se decidio y escribio de verdad -sonda P3 del revisor r15: "ya bajó" de uno sin tocar-)
const DECIDIDO = { bajo: 'lo bajó un admin', 'ya-bajo': 'ya estaba bajado (lo verificó un admin)', 'sin-tocar': 'no se tocó (un admin cerró la venta sin tocarlo)' };
const stockRetomado = (v, ahora) => `📦 El stock de ${v.p.numero_serie} ${v.yaBajo ? 'ya había bajado' : v.verificada ? DECIDIDO[v.verificada] || 'lo verificó un admin' : `bajó ahora de ${v.antes} a ${v.queda}`}${ahora === undefined ? '' : `; ahora STOCK dice ${ahora}`}.`;

// ── "🔄 REVISAR VENTA" (ronda 12, DECISION DE RAIZ del director: "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA") ─────────────────────────────────
/** La pregunta al admin (q: lo que armo lib/venta-operacion.js pregunta): el producto, la venta y el stock de AHORA, con un boton por decision (cada uno lleva la
 *  huella de lo mostrado: "vdec_<b|y|c>_<huella>_<serie>"). { texto, botones }. */
function preguntaVenta(q, serie) {
  const { v, actual } = q, c = v.cantidad;
  const ahora = actual === null ? `📦 ${SIN_FILA} Antes de cerrarla mirá en la planilla cuánto dice su stock.`
    : `📦 STOCK dice AHORA <b>${actual}</b> (lo acabo de leer)${actual < c ? `: no alcanza para bajar ${c}` : ''}.`;
  // (ronda 14: el boton lleva el sufijo de SU operacion -decide esa venta, no la primera retenida-. ronda 16, (c): con un "Bajar" ya pedido (q.pedido, leido de su
  // renglon), el numero de ahora contra el de antes y "Quedó bajado: anotarlo" / "No bajó: bajar ahora")
  const boton = (a, text) => [{ text, callback_data: `vdec_${a}_${q.huella}_${serie}${q.suf ? `~${q.suf}` : ''}` }];
  // (r17, M2: con un pedido, "anotarlo" solo si STOCK bajo desde entonces -bajo-; si no, "no bajó")
  const bajo = q.opciones.includes('a');
  const BOTON = { b: () => boton('b', `${!q.pedido ? `⬇️ Bajar ${c}` : bajo ? '⬇️ No bajó: bajar ahora' : '⬇️ Bajar ahora'} (queda ${actual - c})`), a: () => boton('a', `✅ Quedó bajado: anotarlo (queda ${actual})`), y: () => boton('y', `✅ Ya estaba bajado (queda ${actual})`), c: () => boton('c', '✖️ Cerrar sin tocar') };
  const ya = bajo ? ': no sé si quedó escrito' : actual === null ? '' : `, y ahora dice ${actual}: no bajó`;
  const antes = q.pedido ? `⬇️ ${q.pedido.por} ya tocó Bajar en esta venta cuando STOCK decía ${q.pedido.n}${ya}.\n` : '';
  const cierre = q.pedido ? (bajo ? 'Mirá el número: si quedó bajado, tocá ✅ y lo anoto (no lo bajo de nuevo); si no bajó, ⬇️ lo bajo ahora.' : 'Si hace falta, ⬇️ bajalo ahora; si no, cerrala sin tocar.')
    : `No tengo prueba de si esa venta ya lo bajó: decidí vos mirando el número.${q.sinDonde ? '\n(No encuentro su renglón en VENTAS ni su operación: lo que elijas no queda escrito en ningún lado y no ofrezco Bajar. Si hace falta, corregilo a mano.)' : ' Lo que elijas queda anotado y no se vuelve a preguntar.'}`;
  return {
    texto: `${antes}❓ <b>Venta a verificar</b>: <b>${q.producto}</b> (${serie})\n🧾 La venta: ${c} u.${q.quien ? ` de ${q.quien}` : ''}, del ${v.fecha}. Cuando se vendió, STOCK decía ${v.antes} y tenía que quedar en ${v.queda}.\n${ahora}\n${cierre}`,
    botones: [...q.opciones.map(a => BOTON[a]()), ...MENU],
  };
}

/** Lo que devolvio "Revisar venta" (lib/venta-operacion.js resolverVenta / decidirVenta), para el admin: { texto, botones }. Lo hecho dice si el producto queda
 *  libre o si queda OTRA venta a verificar (x.otra), y si su operacion se termina ahora (x.cerrar). Si no se pudo anotar (x.anotada false), se dice: sigue retenida. */
function ventaResuelta(x, serie) {
  if (x.r === 'preguntar') return preguntaVenta(x, serie);
  if (x.r === 'cambio') { const q = preguntaVenta(x, serie); return { ...q, texto: `🔄 El stock de <b>${serie}</b> (o la venta) cambió desde que te pregunté: no hice nada. Mirá el número de ahora y decidí de nuevo.\n\n${q.texto}` }; }
  return HECHO[x.r] ? hecha({ ...x, s: serie }) : otroCaso(x, serie);
}
/** Lo que se hizo (x.s: la serie), dicho completo y dicho corto (para cuando no se pudo anotar). */
const HECHO = {
  bajo: [x => `✅ Anotado: bajé <b>${x.s}</b> de ${x.actual + x.v.cantidad} a ${x.actual} (lo decidiste vos mirando el número).`, x => `Bajé <b>${x.s}</b> a ${x.actual}`],
  'ya-bajo': [x => (x.auto === 'id' ? `✅ Verificado por su id: la fila de <b>${x.s}</b> tiene la marca de esa venta, así que el stock ya había bajado (STOCK dice ${x.actual}). No hacía falta preguntarte.`
    : x.auto ? `✅ Verificado: su operación ya tenía anotado que el stock de <b>${x.s}</b> bajó (STOCK dice ${x.actual}). No hacía falta preguntarte.`
      : `✅ Anotado: ya estaba bajado; no toqué <b>${x.s}</b> (sigue en ${x.actual}).`), x => `El stock de <b>${x.s}</b> ya estaba bajado (está en ${x.actual})`],
  'sin-tocar': [x => `✅ Anotado: la cerré sin tocar el stock de <b>${x.s}</b> (${x.actual === null ? 'no encuentro su fila en STOCK' : `sigue en ${x.actual}`}). Si hace falta, corregilo a mano.`, x => `No toqué el stock de <b>${x.s}</b>`],
};
function hecha(x) {
  // (ronda 16: lo que se hizo y no se pudo anotar no vive en la memoria: el "Bajar" quedo pedido en su renglon -Revisar lo muestra-; lo demas no toco el stock)
  const luego = x.r === 'bajo' ? 'Tu Bajar quedó anotado en su renglón: con 🔄 Revisar venta lo anotás sin bajarlo de nuevo.' : 'El stock no lo toqué: tocá 🔄 Revisar venta de nuevo en un rato.';
  // (09/12/2026: si fue porque la fila de SESIONES de su usuario esta ilegible, se dice eso y que hacer, no "Google no contestó")
  if (x.anotada === false) return { texto: `⚠️ ${HECHO[x.r][1](x)}, pero no pude anotarlo ${x.rota ? `porque ${x.rota}` : '(Google no contestó)'}: sigue retenida. ${x.rota ? `${ARREGLO}. ` : ''}${luego}`, botones: revisarVenta(x.s) };
  // ((6) del director: "Ya se puede vender" solo si no queda OTRA venta a verificar de ese producto)
  const libre = x.otra ? `⚠️ Todavía hay otra venta a verificar de <b>${x.s}</b>: tocá 🔄 Revisar venta.` : `Ya se puede vender y trasladar <b>${x.s}</b>.`;
  const cerrar = x.cerrar ? '\nAhora termino su operación (su renglón queda «stock verificado por admin»).' : '';
  // (r17, duda 2: sin renglon ni operacion -anotada null- no quedo escrito en ningun lado: no se dice "Anotado")
  const dicho = x.anotada === null ? `${HECHO[x.r][0](x).replace(/^✅ Anotado: (.)/, (_, l) => `✅ ${l.toUpperCase()}`)}\n(No encontré su renglón en VENTAS ni su operación: no quedó escrito en ningún lado.)` : HECHO[x.r][0](x);
  return { texto: `${dicho}\n${libre}${cerrar}`, botones: x.otra ? revisarVenta(x.s) : MENU };
}
function otroCaso(x, serie) {
  switch (x.r) {
    case 'no-retenida': return { texto: `ℹ️ No tengo ninguna venta a verificar de <b>${serie}</b> (ya se resolvió). Si hace falta, mirá STOCK a mano.`, botones: MENU };
    case 'en-curso': return { texto: `⏳ La venta de <b>${serie}</b> se está terminando ahora mismo: probá 🔄 Revisar venta de nuevo en un momento.`, botones: revisarVenta(serie) };
    case 'ambigua': return { texto: `❓ La venta de <b>${serie}</b> espera que un admin conteste la pregunta de dos candidatos (${x.hoja}): contestá esa (no la resuelvo mirando el stock).`, botones: botonesAmbigua(x.uid, x.hoja) };
    case 'sin-leer': return { texto: `⚠️ No pude leer STOCK (Google no contestó): la venta de <b>${serie}</b> sigue a verificar. Probá de nuevo en un rato.`, botones: revisarVenta(serie) };
    case 'sin-nota': return { texto: `⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de <b>${serie}</b> lo que vi ${x.rota ? `porque ${x.rota}` : '(Google no contestó)'}: no decidí nada. ${x.rota ? `${ARREGLO}.` : 'Probá de nuevo en un rato.'}`, botones: revisarVenta(serie) };
    case 'repetida': return { texto: `⚠️ No decidí nada de la venta de <b>${serie}</b>: ${x.rota}. ${ARREGLO}.`, botones: revisarVenta(serie) };
    case 'sin-renglon': return { texto: `⚠️ No pude leer el renglón de la venta de <b>${serie}</b> en VENTAS (Google no contestó): no decidí nada. Probá de nuevo en un rato.`, botones: revisarVenta(serie) };
    case 'renglon-ambiguo': return { texto: `⚠️ Hay más de un renglón marcado de <b>${serie}</b> que puede ser el de esta venta, y son distintos: no elijo yo. Corregilo a mano en VENTAS (no toqué nada).`, botones: MENU };
    case 'sin-anotar': return x.donde === 'marca' ? { texto: '❌ No pude anotar tu decisión en su renglón de VENTAS: después de cambiarla, su marca no se lee. No toqué el stock: corregilo a mano.', botones: MENU }
      : { texto: `❌ No pude anotar tu decisión en ${x.donde === 'renglon' ? 'su renglón de VENTAS' : 'su operación'} ${x.rota ? `porque ${x.rota}` : '(Google no contestó)'}: no toqué el stock. ${x.rota ? `${ARREGLO} con 🔄 Revisar venta.` : 'Tocá 🔄 Revisar venta de nuevo en un rato.'}`, botones: revisarVenta(serie) };
    // (ronda 16, (b) del director: 'dudoso' no es "No pude": no se sabe; el pedido quedo anotado y Revisar muestra el numero de ahora contra el de antes)
    case 'no': return { texto: `❌ No pude escribir el stock de <b>${serie}</b> (Google no contestó; lo releí y sigue en ${x.n}): no bajó. Tocá 🔄 Revisar venta en un rato: te muestro el número de ahora y elegís.`, botones: revisarVenta(serie) };
    default: return { texto: `❓ No sé si quedó escrito el stock de <b>${serie}</b> (Google no contestó después de mandarlo). En su ${x.donde === 'renglon' ? 'renglón' : 'operación'} quedó anotado que tocaste ⬇️ Bajar cuando STOCK decía ${x.n}: tocá 🔄 Revisar venta en un rato, te muestro el número de ahora y elegís (no lo bajo solo).`, botones: revisarVenta(serie) };   // 'dudoso'
  }
}

module.exports = { MARCA, revisarVenta, ventaAMedias, ventaAVerificar, ventaRetomada, stockRetomado, ventaResuelta };
