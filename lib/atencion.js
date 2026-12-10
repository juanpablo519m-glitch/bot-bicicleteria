'use strict';
// LA ENTRADA DE CADA TOQUE (ronda 8 de la auditoria del stock, 25/11/2026, decision del director "UNA SOLA MANO Y UN NOMBRE PROPIO", puntos 3, 4 y 5; sondas S2,
// S4 y S5 del revisor r7). Regla 18: su propio archivo; lib/handlers.js exporta su processUpdate envuelto por aca (server.js y las pruebas lo llaman igual).
//  - NUNCA SILENCIO: el boton se contesta siempre (tgAnswer) y a quien toca de mas (rateLimit: mas de 30 por minuto) se le dice que vaya despacio.
//  - MIENTRAS ARRANCA NO SE ATIENDE NADA: sin la planilla cargada, con SESIONES sin leer o con el arranque (lib/arranque.js) sin terminar se contesta "Estoy
//    arrancando..." (antes: "No estas registrado" en la primera carga, y una venta podia entrar antes de que el arranque retuviera lo que habia que retener).
//    Lo unico que pasa es lo que arma el propio arranque (retomar una operacion: DEL_ARRANQUE).
//  - LA SESION ILEGIBLE (09/12/2026): en cada toque se mira si alguna fila de SESIONES quedo ilegible (lib/sesion-ilegible.js): si la del que toca lo esta, se vuelve a leer
//    (con un respiro) por si ya la arreglaron y, si sigue rota, los admins reciben UN aviso por fila (no uno por mensaje).
//  - AL APAGAR: cuenta los toques en curso (lib/arranque.js alApagar los espera antes de salir) y a los que llegan despues les dice que se esta reiniciando.
const { state } = require('./sheets');
const { tgSend, tgAnswer, rateLimit } = require('./telegram');
const { opAbierta } = require('./sesiones');
const { revisarIlegibles } = require('./sesion-ilegible');

const ARRANCANDO = '⏳ Estoy arrancando / no puedo leer la planilla todavía: probá de nuevo en un ratito.';
const RAPIDO = '✋ Vas muy rápido: esperá un momento y probá de nuevo.';
const REINICIANDO = '🔄 Me estoy reiniciando: probá de nuevo en un minuto.';
/** La marca de los toques que arma el propio arranque (retomar una operacion): se atienden aunque el arranque no haya terminado. */
const DEL_ARRANQUE = Symbol('del arranque');
/** El toque con que se retoma la operacion abierta de ese usuario (como si tocara ✅ Terminar), marcado DEL_ARRANQUE. chat: a quien se le dice lo que pasa (el
 *  mismo; o el admin que la pidio, si el ya no esta en USUARIOS: ronda 11). */
const retomarDe = (uid, chat = uid) => ({ [DEL_ARRANQUE]: true, callback_query: { id: null, from: { id: String(uid), first_name: '' }, message: { chat: { id: String(chat) } }, data: 'op_terminar' } });
/** (ronda 11, (C) del director) La retomada que un admin pide para alguien que ya no esta en USUARIOS (lo que pasa se le dice al admin): un usuario del sistema
 *  con el nombre que tenia al hacerla (op.quien: su renglon es el mismo) para que se pueda terminar. null si el toque no es eso. */
function usuarioDelSistema(update) {
  const q = update.callback_query;
  if (!update[DEL_ARRANQUE] || String(q.message.chat.id) === String(q.from.id)) return null;
  const uid = String(q.from.id);
  return { telegram_id: uid, nombre: (opAbierta(uid) || {}).quien || `usuario ${uid} (ya no está en USUARIOS)`, rol: 'operador', activo: 'FALSE', fecha_alta: '' };
}

/** (ronda 12, punto 4 del director) El boton con que un admin cierra la operacion abierta de alguien que ya no esta en USUARIOS ("opcer_<uid>": lib/handlers.js
 *  la termina como usuarioDelSistema), con el menu: [[cerrar], [menu]]. */
const cerrarDe = uid => [[{ text: '🔒 Cerrar', callback_data: `opcer_${uid}` }], [{ text: '🏠 Menú', callback_data: 'main_menu' }]];
/** Lo que se le manda al admin mientras termina la operacion de otro: sus botones "✅ Terminar" / "🔎 Revisar" (que en su chat serian los de SUS operaciones)
 *  pasan a "🔒 Cerrar" de esa operacion. uid: el de la operacion. Devuelve la funcion que cambia los botones. */
const botonesDelSistema = uid => botones => botones && botones.map(fila => (fila.some(b => ['op_terminar', 'op_revisar'].includes(b.callback_data)) ? cerrarDe(uid)[0] : fila));

const _enVuelo = new Set();
let _arrancando = false, _apagando = false;

/** El arranque empieza (true) o termino (false): mientras tanto no se atiende nada. */
const arrancando = si => { _arrancando = si; };
/** Desde ahora (SIGTERM) lo que llega recibe REINICIANDO. */
const apagar = () => { _apagando = true; };
/** Un reinicio del bot (las pruebas): ni arrancando ni apagando, y sin toques en curso (eran del proceso anterior). */
const reiniciar = () => { _arrancando = false; _apagando = false; _enVuelo.clear(); };

/** Lo que se le contesta en vez de atenderlo, o null si se atiende. llegoApagando: si llego despues del SIGTERM (lo que entro antes se atiende entero). */
const enVezDe = llegoApagando => (llegoApagando ? REINICIANDO : !state.cacheReady || !state.sesionesCargadas || _arrancando ? ARRANCANDO : null);

/** Envuelve el processUpdate de lib/handlers.js con todo lo de arriba. */
function atender(procesar) {
  return function processUpdate(update) {
    const llegoApagando = _apagando;
    const toque = (async () => {
      if (update[DEL_ARRANQUE]) return procesar(update);
      const q = update.callback_query, m = update.message;
      if (!q && !m) return undefined;
      const uid = String((q || m).from.id), chatId = String(q ? q.message.chat.id : m.chat.id);
      if (q) await tgAnswer(q.id);
      if (rateLimit(uid)) { console.warn('[rate-limit] bloqueado:', uid); return tgSend(chatId, RAPIDO); }
      const aviso = enVezDe(llegoApagando);
      if (aviso) return tgSend(chatId, aviso);
      await revisarIlegibles(tgSend, uid);   // (una fila de SESIONES ilegible se les avisa a los admins UNA vez; al usuario lo contesta lib/operacion-puerta.js)
      return procesar(update);
    })();
    _enVuelo.add(toque);
    const listo = () => { _enVuelo.delete(toque); };
    toque.then(listo, listo);
    return toque;
  };
}

/** Espera a que terminen los toques que ya entraron, hasta `ms`. true si terminaron todos a tiempo. */
async function esperarEnVuelo(ms) {
  let reloj;
  const tope = new Promise(r => { reloj = setTimeout(() => r(false), ms); });
  const r = await Promise.race([Promise.allSettled([..._enVuelo]).then(() => true), tope]);
  clearTimeout(reloj);
  return r;
}

module.exports = { atender, esperarEnVuelo, arrancando, apagar, reiniciar, retomarDe, usuarioDelSistema, cerrarDe, botonesDelSistema, ARRANCANDO, RAPIDO, REINICIANDO, DEL_ARRANQUE };
