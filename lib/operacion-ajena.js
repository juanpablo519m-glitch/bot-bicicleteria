'use strict';
// "🔒 CERRAR" LA OPERACION DE ALGUIEN QUE YA NO ESTA EN USUARIOS (ronda 12 de la auditoria del stock, 25/11/2026; decision del director sobre las dudas del
// implementador, con la raiz "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA"). Regla 18: su propio archivo; lib/handlers.js solo lo enchufa y
// lib/arranque.js les avisa a los admins con este boton. Nadie la retoma (lib/arranque.js), asi que Cerrar es la forma de cerrarla:
//  - su stock YA RESUELTO (lo decidio un admin, o esta probado: lib/venta-retenidas.js stockProbado): se termina como si el tocara ✅ Terminar (anota su renglon),
//    sin tocar el stock;
//  - una venta con su stock A DECIDIR: NO se termina sola ni baja nada: se le muestra al admin LA MISMA pregunta de "🔄 Revisar venta" (lib/venta-operacion.js:
//    producto, venta, stock leido recien, Bajar / Ya estaba bajado / Cerrar sin tocar, con huella) y recien con su decision se cierra;
//  - una que no toco el stock (una venta que no llego a bajarlo, un alta, un movimiento, una compra): "Cerrar sin tocar" la cierra sin escribir nada en la planilla.
//  - (ronda 14, sonda C1 del revisor r13) la de alguien que SIGUE en USUARIOS (un boton viejo) no se toca: la termina el con ✅ Terminar. Y la pregunta es la de
//    ESA operacion, no la de la primera venta retenida del producto.
const { opAbierta, guardarSesion } = require('./sesiones');
const { causaFilaRota, ARREGLO } = require('./sesion-ilegible');
const { reservar } = require('./operacion');
const { decidida, stockProbado, retenerDeOperaciones, ventasRetenidas, soltarDeOperacion } = require('./venta-retenidas');
const { horaDe } = require('./marca');
const { resolverVenta } = require('./venta-operacion');
const { ventaResuelta } = require('./venta-avisos');
const { cerrarDe } = require('./atencion');
const { cache } = require('./sheets');
const { registrado } = require('./arranque');
const { estaActivo } = require('./utils');

const MENU = [[{ text: '🏠 Menú', callback_data: 'main_menu' }]];
const YA_NO = 'ℹ️ Esa operación ya no está abierta (ya se cerró).';
const quienDe = (op, uid) => op.quien || `usuario ${uid}`;
/** Por que su stock ya esta resuelto (decidida o stockProbado). */
const resuelto = op => (decidida(op) ? 'lo decidió un admin' : 'ya bajó: lo prueba su id o lo anotó el bot al bajarlo');

/** "🔒 Cerrar" (opcer_<uid>), de un admin (por: su nombre). { texto, botones, retomar } (retomar: el usuario cuya operacion hay que terminar ahora). */
async function cerrarAjena(uid, por) {
  const op = opAbierta(uid);
  if (!op) return { texto: YA_NO, botones: MENU };
  if (decidida(op) || stockProbado(op)) return { texto: `🔒 Su stock ya está resuelto (${resuelto(op)}): termino ${op.que} de ${quienDe(op, uid)} anotando lo que falta, sin tocar el stock.`, botones: MENU, retomar: uid };
  if (op.stock) {
    if (!ventasRetenidas(op.stock.serie).some(v => v.op === op.id)) retenerDeOperaciones([op], horaDe);   // (para preguntar, tiene que estar retenida)
    const res = await resolverVenta(op.stock.serie, por, op.id);
    return { ...ventaResuelta(res, op.stock.serie), retomar: res.cerrar };
  }
  return {
    texto: `🔒 <b>${op.que}</b> de ${quienDe(op, uid)} (empezó ${op.desde}) no tocó el stock. Si la cierro, no escribo nada en la planilla: lo que haya quedado escrito queda como está (revisalo a mano si hace falta).`,
    botones: [[{ text: '✖️ Cerrar sin tocar', callback_data: `opcerc_${uid}_${op.id}` }], ...MENU],
  };
}

/** "✖️ Cerrar sin tocar" (opcerc_<uid>_<id>): la cierra sin escribir nada mas, si sigue siendo ESA operacion. Mientras tanto queda "en curso" (nadie la retoma). */
async function cerrarSinTocar(uid, idOp) {
  const soltar = reservar(uid, 'el cierre de esta operación (lo está haciendo un admin)');
  if (!soltar) return { texto: '⏳ Esa operación se está haciendo ahora mismo: probá de nuevo en un momento.', botones: MENU };
  try {
    const op = opAbierta(uid);
    if (!op || op.id !== idOp) return { texto: YA_NO, botones: MENU };
    const causa = causaFilaRota(uid);   // (09/12/2026: la fila rota no se pisa, ni para cerrar; se dice el motivo real)
    if (causa) return { texto: `❌ No pude cerrarla porque ${causa}. ${ARREGLO}.`, botones: cerrarDe(uid) };
    if (!(await guardarSesion(uid, '', {}, { esperar: true, deLaOperacion: true }))) return { texto: '❌ No pude cerrarla (Google no contestó): tocá 🔒 Cerrar de nuevo en un rato.', botones: cerrarDe(uid) };
    soltarDeOperacion(idOp);
    return { texto: `✅ Cerré ${op.que} de ${quienDe(op, uid)} sin tocar nada de la planilla.`, botones: MENU };
  } finally { soltar(); }
}

/** El boton de un admin: "opcer_<uid>" o "opcerc_<uid>_<id de la operacion>". */
async function atenderCerrar(cb, por) {
  const m = /^opcerc_(\d+)_(.+)$/.exec(cb), uid = m ? m[1] : cb.slice(6), op = opAbierta(uid);
  const u = op && registrado(uid) ? cache.usuarios.find(x => String(x.telegram_id) === uid) || {} : null, nombre = u && (u.nombre || quienDe(op, uid));
  // (ronda 16, posible (6) del revisor r15: el INACTIVO -sigue en USUARIOS, no puede tocar Terminar-: se dice la verdad; su venta, con Revisar; lo demas, Cerrar)
  // (r17, B2: tambien con una venta -stock probado, decidido o a decidir-: lo mismo que la de un ex empleado, con el texto del inactivo adelante)
  if (u && !m && !estaActivo(u)) {
    const c = await cerrarAjena(uid, por);
    return { ...c, texto: `ℹ️ ${nombre} está inactivo: no puede terminar su operación (${op.que}).\n${c.texto}` };
  }
  if (u && estaActivo(u)) return { texto: `ℹ️ ${nombre} sigue activo en el bot: su operación (${op.que}) la termina él con ✅ Terminar. No la toco.`, botones: MENU };
  return m ? cerrarSinTocar(m[1], m[2]) : cerrarAjena(uid, por);
}

module.exports = { atenderCerrar };
