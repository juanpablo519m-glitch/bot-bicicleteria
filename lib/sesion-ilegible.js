'use strict';
// LA SESION ILEGIBLE: LO QUE SE DICE Y A QUIEN (09/12/2026, decision del director "lo ilegible corta, nunca se toma por vacio"; encargo bici-sesion-rota). Regla 18: su propio
// archivo. Que una fila de SESIONES este ilegible (el JSON roto, o algo que no es un objeto) lo decide lib/sesiones.js (y ahi nada la pisa); aca:
//  - el texto que se le dice al usuario (lib/operacion-puerta.js lo contesta en lugar de atenderlo: su operacion en curso no se pudo leer y que avise a un admin);
//  - el aviso a los admins, UNA vez por fila rota mientras el bot siga prendido (no uno por mensaje): se acuerda de a quien ya aviso hasta que la fila se lee de nuevo. Si el
//    aviso no le llego a ningun admin (o un corte por tiempo dijo que no, aunque haya llegado) se reintenta, pero con un respiro de 60 s: no en cada toque. Lo manda en cada
//    toque lib/atencion.js y al arrancar lib/arranque.js (una fila rota de antes del reinicio);
//  - el cache de SESIONES solo se carga al arrancar: si alguien la arregla a mano en la planilla, se lee de nuevo sola, sin reiniciar el bot (releerIlegibles). Es SEGURA:
//    la pide solo el que toca con su fila rota, es UNA sola para todos los que llegan mientras tanto, con un respiro de 10 s entre una y otra, y al volver reemplaza SOLO las
//    filas que en el cache SIGUEN ilegibles (si ya se leen -otro toque la arreglo y el usuario ya abrio una operacion- lo leido, que es mas viejo, se descarta).
const { sesionesIlegibles, sesionIlegible, datosDeSesion, leerPlanilla } = require('./sesiones');
const { cache } = require('./sheets');
const { avisarAdmins } = require('./avisar-admins');

/** Lo que se le contesta al usuario con la sesion ilegible. */
const TEXTO_USUARIO = '⚠️ No pude leer tu operación en curso en la planilla (los datos de tu sesión quedaron ilegibles) y no la piso: podría ser una venta o un movimiento a medias. Avisale a un admin para que la revise; hasta entonces no puedo atenderte.';
// 10 s entre relecturas: menos que los 20 s con que el bot refresca su cache y mas que lo que tarda alguien en tocar de nuevo apenas ve el aviso; con el tope de 30 toques por
// minuto por usuario son como mucho 6 lecturas por minuto (y con un 429 de Google, que tarda ~1 min, no se apilan: se comparte la que esta en curso).
const RESPIRO_RELECTURA_MS = 10000;
// 60 s entre intentos de avisar a los admins: mas que el tope de 15 s de un envio a Telegram (no se pisan dos intentos) y no molesta si el corte fue falso.
const REINTENTO_AVISO_MS = 60000;

/** Por cada usuario con la fila rota: desde cuando se puede intentar avisar de nuevo (Infinity: el aviso ya llego). */
const avisados = new Map();
let enCurso = null, ultima = 0;   // la relectura que esta corriendo (para compartirla) y cuando termino la ultima (0: nunca)
/** Un reinicio del bot (las pruebas): no se acuerda de nada. */
function olvidarAvisos() { avisados.clear(); enCurso = null; ultima = 0; }

/** La operacion abierta de ese usuario en una fila que SI se lee (la tenga o no otra rota), o undefined. */
const opLegible = uid => cache.sesiones.filter(s => s.estado && String(s.telegram_id) === uid).map(s => datosDeSesion(s).op).find(Boolean);

/** (los hermanos: lo que un admin lee cuando algo no se pudo anotar en la sesion de OTRO usuario) Por que no se pudo, si fue porque su fila esta ilegible: "la fila de SESIONES de
 *  <de> no se puede leer (motivo)"; si no, null (era Google). Y que hacer: ARREGLO. */
const causaFilaRota = (uid, de = 'ese usuario') => { const r = sesionIlegible(uid); return r ? `la fila de SESIONES de ${de} no se puede leer (${r.motivo})` : null; };
const ARREGLO = 'Dejá vacías «estado» y «datos» de esa fila en la planilla y probá de nuevo';

/** Lo que se les dice a los admins de esa fila rota. */
function textoAdmins({ uid, motivo }) {
  const u = cache.usuarios.find(x => String(x.telegram_id) === uid), op = opLegible(uid);
  const medias = op
    ? `Tiene ${op.que} sin terminar en otra fila que sí se lee (lo que tenga retenido sigue retenido), pero no la retomo hasta que se arregle esta fila.`
    : 'Si tenía una venta o un movimiento a medias, NO la puedo retomar ni retener su producto: mirá VENTAS_BICICLETAS, VENTAS_ACCESORIOS y MOVIMIENTOS_PENDIENTES antes de borrarla.';
  return `⚠️ <b>Sesión ilegible</b>: la fila de SESIONES de ${u ? `<b>${u.nombre}</b> ` : ''}(telegram_id ${uid}) tiene datos que no se leen (${motivo}). No la piso ni la borro, y hasta que se arregle no atiendo a esa persona. ${medias} Para arreglarla: en la hoja SESIONES, dejá vacías las celdas «estado» y «datos» de esa fila; la vuelvo a leer sola cuando esa persona escriba de nuevo, sin reiniciar. Este aviso sale una sola vez por fila mientras el bot siga prendido (si se reinicia con la fila todavía rota, avisa de nuevo).`;
}

/** A los admins, UNA vez por cada fila rota (las que ya se arreglaron se olvidan: si se rompe de nuevo, se avisa de nuevo). tgSend: el de quien llama. */
async function avisarIlegibles(tgSend) {
  const rotas = sesionesIlegibles(), ahora = Date.now();
  for (const uid of [...avisados.keys()]) if (!rotas.some(x => x.uid === uid)) avisados.delete(uid);
  for (const r of rotas) {
    if (avisados.get(r.uid) > ahora) continue;
    avisados.set(r.uid, ahora + REINTENTO_AVISO_MS);   // (antes de esperar: dos mensajes juntos no avisan dos veces)
    console.error(`[sesion] ${r.uid}: su fila de SESIONES no se puede leer (${r.motivo}): se les avisa a los admins`);
    if (await avisarAdmins(tgSend, textoAdmins(r))) avisados.set(r.uid, Infinity);   // (si no le llego a ninguno, se reintenta pasado el respiro)
  }
}

/** Lee SESIONES de la planilla y, de lo leido, pone en el cache SOLO las filas de los usuarios que en el cache siguen ilegibles AHORA (al volver, no cuando se pidio). */
async function leerYReemplazar() {
  const filas = await leerPlanilla();
  if (!filas) return;
  const rotas = new Set(sesionesIlegibles().map(x => x.uid)), de = s => rotas.has(String(s.telegram_id));
  cache.sesiones = [...cache.sesiones.filter(s => !de(s)), ...filas.filter(de)];
}

/** Vuelve a leer las filas rotas de la planilla. UNA sola a la vez (el que llega mientras corre la comparte) y con un respiro de RESPIRO_RELECTURA_MS desde que termino la ultima. */
async function releerIlegibles() {
  if (enCurso) return enCurso;
  if (Date.now() - ultima < RESPIRO_RELECTURA_MS) return undefined;
  enCurso = leerYReemplazar().finally(() => { ultima = Date.now(); enCurso = null; });
  return enCurso;
}

/** Lo que se hace en cada toque de ese usuario: si la suya esta rota, la vuelve a leer de la planilla (por si ya la arreglaron) y avisa a los admins de las filas que sigan rotas. */
async function revisarIlegibles(tgSend, uid) {
  if (sesionIlegible(uid)) await releerIlegibles();
  await avisarIlegibles(tgSend);
}

module.exports = { TEXTO_USUARIO, causaFilaRota, ARREGLO, avisarIlegibles, releerIlegibles, revisarIlegibles, olvidarAvisos };
