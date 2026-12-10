'use strict';
// DOS CANDIDATOS: EL BOT NO ELIGE, LE PREGUNTA A UN ADMIN (ronda 8 de la auditoria del stock, 25/11/2026, decision del director "UN NOMBRE PROPIO", punto 1).
// Regla 18: su propio archivo. Una operacion se reconoce en la planilla por su id; sin la columna id_operacion, por su hora y sus datos, como ULTIMO RECURSO. Si
// eso da DOS candidatos (dos renglones iguales a la misma hora; dos operaciones abiertas con la misma marca en la fila de STOCK), el bot no decide:
//  - la operacion queda abierta esperando (op.ambigua: la hoja; op.preguntada), se le dice al que la hizo y a los admins se les pregunta con dos botones;
//  - la respuesta queda anotada en la operacion y se retoma con ella. STOCK (ronda 14: 'si' tambien; antes era stockHecho sin prueba), 'no' = no bajo: (ronda 12, DECISION DE RAIZ
//    del director "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA"; sonda Z2 del revisor r12: sacarle op.stock la dejaba trabada y Revisar/Terminar
//    reventaban) conserva su intento y pasa A VERIFICAR: "🔄 Revisar venta" le muestra el stock de ahora y el admin decide bajar o no.
//    Las otras hojas: op.decisiones[hoja] ('si' = lo que esta es de esta operacion, no se escribe; 'no' = no es suyo, se escribe), que vale para UN intento
//    (lib/operacion.js reintentar la borra): si ese intento tampoco se confirma, se vuelve a preguntar (nunca se escribe dos veces a ciegas).
const { filaDeSesion, datosDeSesion, guardarSesion } = require('./sesiones');
const { causaFilaRota, ARREGLO } = require('./sesion-ilegible');

const MENU = [[{ text: '🏠 Menú', callback_data: 'main_menu' }]];
// (ronda 12: dos candidatos en STOCK ya no se preguntan aca -la venta pasa A VERIFICAR y "🔄 Revisar venta" le muestra el stock al admin, lib/venta-operacion.js-;
// la respuesta a una pregunta de STOCK que haya quedado de antes se sigue entendiendo en decidirAmbigua)
const QUE = { COMPRAS: 'si sus productos ya están en COMPRAS' };
const queDe = hoja => QUE[hoja] || `si su renglón ya está en ${hoja}`;
const botones = (uid, hoja) => [[{ text: '✅ Sí, ya está', callback_data: `opdec_${uid}_${hoja}_si` }, { text: '✍️ No, falta', callback_data: `opdec_${uid}_${hoja}_no` }], ...MENU];

/** La operacion op (el manejador) quedo con dos candidatos en `hoja`: queda abierta esperando y se pregunta. ctx: { uid, nombre, esAdmin, chatId, tgSend,
 *  avisarAdmins } (uid: el que la hizo; si es admin, la pregunta le llega a el tambien). */
async function preguntarAmbigua(op, hoja, { uid, nombre, esAdmin, chatId, tgSend, avisarAdmins }) {
  await op.reintentar({ ambigua: hoja, preguntada: true });
  const duda = `no puedo saber ${queDe(hoja)} para ${op.que}: en ${hoja} hay DOS candidatos iguales (sin la columna id_operacion la reconozco por la hora y los datos) y no elijo yo.`;
  await tgSend(chatId, `⏸️ Quedó esperando: ${duda} ${esAdmin ? 'Decime vos:' : 'Les pregunté a los admins: apenas uno conteste, la termino. No la cargues de nuevo.'}`, esAdmin ? botones(uid, hoja) : MENU);
  await avisarAdmins(`❓ <b>${nombre}</b>: ${duda} Mirá la planilla y decime:`, botones(uid, hoja));
}

/** El boton de un admin ("opdec_<uid>_<hoja>_<si|no>"): anota la respuesta en la operacion de ese usuario y la retoma (retomar(uid)). */
async function decidirAmbigua(cb, { esAdmin, chatId, tgSend, retomar }) {
  if (!esAdmin) return tgSend(chatId, 'Sin permiso.');
  // Stryker disable next-line ArrayDeclaration: equivalente: sin calce, el destructuring toma los lugares 1, 2 y 3, y tanto [] como un texto de relleno los dejan en undefined
  const [, uid, hoja, resp] = /^opdec_(\d+)_([A-Z_]+)_(si|no)$/.exec(cb) || [];
  const fila = filaDeSesion(uid), d = datosDeSesion(fila), op = d.op;
  if (!op || op.ambigua !== hoja) return tgSend(chatId, 'ℹ️ Esa pregunta ya no está: la operación ya terminó, o ya contestó otro admin.', MENU);
  const { ambigua, preguntada, ...resto } = op;
  const nueva = hoja !== 'STOCK' ? { ...resto, decisiones: { ...op.decisiones, [hoja]: resp } }
    : { ...resto, dudosa: true };   // (ronda 14, sonda H4 del revisor r13: tambien el "Si": un "ya bajo" sin el numero a la vista no es prueba -bajaba dos veces-)
  const antes = fila.datos;
  if (!await guardarSesion(uid, fila.estado, { ...d, op: nueva }, { esperar: true, deLaOperacion: true })) {
    fila.datos = antes;   // (el cache vuelve a lo que dice la planilla: la pregunta sigue abierta)
    const causa = causaFilaRota(uid);   // (09/12/2026: su fila de SESIONES ilegible no se pisa: se dice el motivo real)
    return tgSend(chatId, causa ? `❌ No pude anotar tu respuesta porque ${causa}. ${ARREGLO}.` : '❌ No pude anotar tu respuesta en la planilla (Google no contestó): tocá de nuevo en un rato.', botones(uid, hoja));
  }
  await tgSend(chatId, `✅ Anotado: ${resp === 'si' ? 'ya estaba' : 'faltaba'}. Termino ${op.que}.${hoja === 'STOCK' ? ' Su stock lo decidís con 🔄 Revisar venta: te muestro el número de ahora.' : ''}`, MENU);
  return retomar(uid);
}

module.exports = { preguntarAmbigua, decidirAmbigua, botonesAmbigua: botones };
