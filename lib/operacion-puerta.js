'use strict';
// LA PUERTA DE LA OPERACION (ronda 7 de la auditoria del stock, 24/11/2026, decision del director R2 y R5; sondas R6-1, R6-5, R6-6 y R6-7 del revisor r6).
// Regla 18: su propio archivo; handlers.js la consulta ANTES de atender cualquier toque o mensaje. Pura: no escribe ni habla; dice que hacer.
//  - Con una operacion EN CURSO (en este proceso): cualquier toque o mensaje recibe "⏳ Ya lo estoy haciendo: <que>" (nunca un toque sin respuesta).
//  - Con una operacion ABIERTA (anotada en su sesion y sin terminar: una venta a medias, un alta que Google no confirmo, el bot que se cayo en el medio):
//    Cancelar, una busqueda, aprobar u otro boton NO la pisan ni la abandonan: primero se TERMINA (se retoma con su boton: mira en la planilla, por su id, lo
//    que quedo y completa solo lo que falta) y se le dice; lo que el queria hacer, lo toca de nuevo. Si no se puede terminar, queda abierta con
//    [✅ Terminar] [🔎 Revisar]. "Revisar" muestra lo que se sabe de ella sin tocar nada.
//  - Con la fila de su sesion ILEGIBLE (09/12/2026, lib/sesiones.js sesionIlegible): se le dice que su operacion en curso no se pudo leer y que avise a un admin, y no se atiende nada.
//  - "✅ Sí, es otra" (lib/operacion.js preguntarOtra): la confirmacion que se pregunto se hace, ya sabiendo que es otra.
const { enCurso } = require('./operacion');
const { opAbierta, filaDeSesion, datosDeSesion, sesionIlegible } = require('./sesiones');
const { TEXTO_USUARIO } = require('./sesion-ilegible');
const { ajenaViva } = require('./dueno');
const { decidida, stockProbado } = require('./venta-retenidas');   // (ronda 14: "ya bajó" solo con prueba)

const MENU = [[{ text: '🏠 Menú', callback_data: 'main_menu' }]];
/** Los botones de una operacion sin terminar (no hay Cancelar: lo que pudo quedar escrito no se abandona). */
const BOTONES_OP = [[{ text: '✅ Terminar', callback_data: 'op_terminar' }, { text: '🔎 Revisar', callback_data: 'op_revisar' }]];

const IDS = ['ts', 'movId', 'factura', 'serie', 'trf'];   // (los ids que puede tener una operacion: lib/operacion.js, op.id)
/** Lo que se sabe de una operacion abierta, sin tocar nada. */
function revisarOp(op) {
  const ids = IDS.filter(k => op[k] !== undefined).map(k => `${k}: ${op[k]}`).join(' · ');
  const stock = stockProbado(op) ? `\n📦 El stock de ${op.stockHecho.p.numero_serie} ya bajó (de ${op.stockHecho.antes} a ${op.stockHecho.queda}): falta anotarla.`
    : decidida(op) ? `\n📦 Un admin ya decidió el stock de ${(op.verificada.p || op.stock.p).numero_serie} (con 🔄 Revisar venta): al terminarla solo anoto su renglón.`
    // (ronda 12: la que quedo a verificar -tambien la de un "Bajar" que no se pudo escribir- la decide un admin mirando el numero)
    : op.dudosa ? '\n📦 Su stock quedó A VERIFICAR: lo decide un admin con 🔄 Revisar venta, mirando el número de ahora (no se descuenta dos veces).'
    // (ronda 11, (A): sin una prueba por su id de que no bajo, la retomada no baja: queda a verificar)
    : op.stock ? `\n📦 Intenté bajar el stock de ${op.stock.serie} y Google no lo confirmó: al terminarla miro su marca en STOCK; si no puedo probar que no bajó, la decide un admin (no se descuenta dos veces).` : '';
  return `🔎 <b>Operación sin terminar</b>: ${op.que}\nEmpezó: ${op.desde} · intentos: ${op.intentos}\n${ids}${stock}\n\nCon ✅ Terminar miro en la planilla, por su id, lo que quedó y completo solo lo que falta (nunca lo repito).`;
}

/** Que hacer con este toque (cb; '' si es un mensaje) de ese usuario, antes de atenderlo:
 *  { seguir: true } (atenderlo normal) · { seguir: true, cb, text, aviso, otra } (atender ESO en su lugar: retomar la operacion, o la confirmacion de "es otra";
 *  aviso: lo que se le dice antes; otra: anotar en su sesion que dijo que es otra) · { seguir: false, texto, botones } (contestar eso y nada mas). */
function puerta(uid, cb) {
  const ya = enCurso(uid);
  if (ya) return { seguir: false, texto: `⏳ Ya lo estoy haciendo: ${ya.que}. Esperá la respuesta (no hace falta tocar de nuevo).`, botones: [] };
  // (09/12/2026) con la fila de su sesion ILEGIBLE no se atiende nada: no se sabe si tenia una operacion abierta y nada la pisa (lib/sesiones.js); se le dice (lib/sesion-ilegible.js)
  if (sesionIlegible(uid)) return { seguir: false, texto: TEXTO_USUARIO, botones: [] };
  const op = opAbierta(uid);
  if (!op) {
    if (cb === 'op_terminar' || cb === 'op_revisar') return { seguir: false, texto: 'ℹ️ No tenés ninguna operación sin terminar.', botones: MENU };
    const rep = cb === 'op_otra' ? datosDeSesion(filaDeSesion(uid)).repetida : null;
    if (cb === 'op_otra' && !rep) return { seguir: false, texto: 'Esa pregunta ya no está: confirmá de nuevo.', botones: MENU };
    return rep ? { seguir: true, cb: rep.boton, text: rep.texto, otra: true } : { seguir: true };
  }
  // (ronda 8: la de OTRO proceso vivo -un deploy en "start-first"- no se toca; la que espera a un admin -dos candidatos- tampoco)
  if (ajenaViva(op)) return { seguir: false, texto: `⏳ ${op.que} la está terminando el bot anterior (me estoy reiniciando). Probá de nuevo en un minuto.`, botones: MENU };
  if (op.preguntada) return { seguir: false, texto: `⏸️ ${op.que} espera que un admin decida (en la planilla hay dos candidatos iguales y no elijo yo). Apenas conteste, la termino.`, botones: MENU };
  if (cb === 'op_revisar') return { seguir: false, texto: revisarOp(op), botones: BOTONES_OP };
  const suya = cb === 'op_terminar' || (Boolean(op.boton) && cb === op.boton);
  return { seguir: true, cb: op.boton, text: op.boton ? '' : op.texto, aviso: suya ? null : `🔄 Tenés una operación sin terminar: <b>${op.que}</b>. La termino primero; lo que querías hacer, tocalo de nuevo después.` };
}

module.exports = { puerta, revisarOp, BOTONES_OP };
