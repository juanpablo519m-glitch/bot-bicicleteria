'use strict';
// EL ARRANQUE Y EL APAGADO DEL BOT (rondas 7 y 8 de la auditoria del stock, 24-25/11/2026, decisiones del director R3 y "UNA SOLA MANO Y UN NOMBRE PROPIO"; sondas
// R6-2, R6-3 del revisor r6 y S2..S5 del r7). Regla 18: su propio archivo; server.js solo lo enchufa.
//  - AL ARRANCAR, EN ESTE ORDEN, y sin atender a nadie mientras tanto (lib/atencion.js contesta "Estoy arrancando..."):
//    1. carga la planilla y LEE SESIONES y USUARIOS (ronda 10): si no puede, no sigue (sin SESIONES no sabe que operaciones quedaron abiertas: retomar nada y dejar vender era vender
//       dos veces, S2); se lo dice a los admins UNA vez y reintenta cada reintentoMs;
//       (09/12/2026) las filas de SESIONES que no se pueden leer (el JSON roto: no se sabe si tenian una operacion abierta, asi que no se retoma ni se retiene su producto) se
//       les avisan a los admins UNA vez (lib/sesion-ilegible.js);
//    2. RETIENE el producto de TODA operacion abierta que intento bajar un stock y no sabe si quedo (dudosa o no: lib/venta-retenidas.js) y rearma las ventas a
//       verificar de los renglones marcados de VENTAS_* (si no pudo releerlas, les avisa a los admins);
//    3. RETOMA las operaciones abiertas (a cada uno le dice que la retoma y la termina con su boton: lib/operacion-puerta.js "op_terminar"). Las de OTRO
//       proceso vivo (lib/dueno.js: uno que se murio sin soltarlas y su latido no vencio; con stop-first ya no hay dos atendiendo a la vez) no: quedan retenidas y se vigilan (vigilarAjenas) hasta que el otro las suelte o deje de latir;
//    4. recien ahi atiende.
//  - (ronda 11, (C) del director, sonda X1 del revisor r10) LA OPERACION DE ALGUIEN QUE YA NO ESTA EN USUARIOS no se retoma ni se le escribe (antes recibia "No
//    estas registrado" en cada reinicio y su producto quedaba retenido): queda A VERIFICAR (retenida, aunque su stock ya haya bajado) y a los admins se les
//    dice; la cierran con "🔄 Revisar venta" (lib/venta-operacion.js resolverVenta: lo que deciden queda anotado y su renglon se escribe).
//  - (ronda 12, punto 4 del director, sonda Z1 del revisor r12: "ninguna operacion queda sin forma de cerrarse; el aviso dice la verdad") la de un ex empleado,
//    con o sin stock, lleva "🔒 Cerrar" (lib/operacion-ajena.js: con el stock a decidir, la MISMA pregunta de Revisar; ya resuelto, la termina sin tocar el stock;
//    sin tocar el stock, "Cerrar sin tocar") y el aviso dice en que esta.
//  - AL APAGAR (SIGTERM: un deploy): deja de atender (lo que llega recibe "me estoy reiniciando"), espera hasta ~8 s a que terminen los toques que ya entraron y las
//    operaciones en curso, SUELTA sus operaciones abiertas (el proceso nuevo las retoma enseguida) y sale.
const { cache, state, usuariosLeidos } = require('./sheets');
const { datosDeSesion, sesionIlegible, releerSesiones } = require('./sesiones');
const { esperarEnCurso } = require('./operacion');
const { rearmarRetenidas, retenerDeOperaciones, soltarDeOperacion, decidida, stockProbado } = require('./venta-retenidas');
const { horaDe } = require('./marca');
const { ajenaViva, soltarLasMias } = require('./dueno');
const atencion = require('./atencion');
const { ADMIN_ID } = require('./config');
const { avisarAdmins } = require('./avisar-admins');
const { avisarIlegibles } = require('./sesion-ilegible');
const { revisarVenta } = require('./venta-avisos');
const { avisarSinLeer } = require('./factura-carga');

const ESPERA_APAGADO_MS = 8000;   // (docker espera 10 s entre el SIGTERM y matarlo)
const REINTENTO_MS = 5000;        // (sin SESIONES: cada cuanto se vuelve a leer)
const VIGILA_MS = 5000;           // (las operaciones de otro proceso: cada cuanto se mira si las solto)
const SIN_SESIONES = '⚠️ Me reinicié y no puedo leer SESIONES o USUARIOS en la planilla (Google no contesta): hasta leerlas no atiendo a nadie (les digo que prueben en un ratito), porque no sé qué operaciones quedaron sin terminar ni de quién son. Reintento solo.';
const esperar = ms => new Promise(r => require('timers').setTimeout(r, ms));

/** Las operaciones abiertas de SESIONES (segun el cache): [{ uid, op }]. */
const abiertas = () => cache.sesiones.filter(s => s.estado && datosDeSesion(s).op).map(s => ({ uid: String(s.telegram_id), op: datosDeSesion(s).op }));
/** ¿Esta en USUARIOS? (el admin de la configuracion, siempre: si falta, lib/handlers.js lo agrega) */
const registrado = uid => uid === String(ADMIN_ID) || cache.usuarios.some(u => String(u.telegram_id) === uid);
/** Lo que se les dice a los admins de la operacion abierta de alguien que ya no esta en USUARIOS: [texto, botones]. */
function avisoSinUsuario({ uid, op }) {
  const que = `⚠️ Me reinicié y ${op.que} de ${op.quien || `usuario ${uid}`} quedó sin terminar, pero ya no está en USUARIOS: no se la retomo ni le escribo.`;
  const [cerrar, ...menu] = atencion.cerrarDe(uid);
  if (decidida(op) || stockProbado(op)) return [`${que} Su stock ya está resuelto (${decidida(op) ? 'lo decidió un admin' : 'ya bajó: lo prueba su id o lo anotó el bot al bajarlo'}): falta terminarla. Tocá 🔒 Cerrar y la termino anotando lo que falta, sin tocar el stock.`, [cerrar, ...menu]];
  if (op.stock) return [`${que} <b>${op.stock.serie}</b> queda retenido hasta que un admin decida su stock: tocá 🔄 Revisar venta o 🔒 Cerrar y te muestro el número de ahora (decidís vos).`, [revisarVenta(op.stock.serie)[0], cerrar, ...menu]];
  return [`${que} No tocó el stock. Con 🔒 Cerrar te la muestro y la cerrás sin tocar nada.`, [cerrar, ...menu]];
}

/** Retoma una operacion abierta: le avisa y la termina con su boton (sin pasar por la espera del arranque). */
async function retomar({ uid, op }, processUpdate, tgSend) {
  try {
    await tgSend(uid, `🔄 Me reinicié mientras hacía ${op.que}. La retomo: miro en la planilla, por su id, lo que quedó y completo solo lo que falta.`);
    await processUpdate(atencion.retomarDe(uid));
  } catch (e) { console.error(`[arranque] no pude retomar la operacion de ${uid}:`, e.message); }
}

/** Retoma, una por una, las operaciones abiertas que no son de otro proceso vivo. processUpdate: el de lib/handlers.js. { retomadas, ajenas } (ajenas: los
 *  usuarios cuya operacion tiene otro proceso). */
async function retomarOperaciones(processUpdate, tgSend) {
  const todas = abiertas().filter(x => registrado(x.uid)), ajenas = todas.filter(x => ajenaViva(x.op)).map(x => x.uid);   // ((C): la de quien ya no esta, no)
  const aRetomar = todas.filter(y => !ajenaViva(y.op) && !sesionIlegible(y.uid));   // (con otra fila suya ilegible la puerta no la atiende: no se le dice "la retomo"; queda retenida y los admins lo saben)
  for (const x of aRetomar) await retomar(x, processUpdate, tgSend);
  return { retomadas: aRetomar.length, ajenas };
}

/** Las operaciones de otro proceso vivo: cada ms relee sus sesiones y, la que termino, ya no espera y SUELTA lo que el arranque le retenia (ronda 9, sonda P1 del
 *  revisor r8: quedaba retenido para siempre); la que el otro solto o dejo de latir, la retoma. Termina cuando no queda ninguna. */
async function vigilarAjenas(uids, { processUpdate, tgSend, ms = VIGILA_MS }) {
  let quedan = uids;
  // Stryker disable next-line MethodExpression: equivalente: `abiertas()` sin el filtro; ids solo se lee con ids.get(uid) de un uid de quedan, que sale de uids; sin el filtro el Map suma entradas de OTROS usuarios que nadie lee, y las de uids son las mismas y en el mismo orden (la defensa queda: la devolvio el revisor del 07/12)
  const ids = new Map(abiertas().filter(x => uids.includes(x.uid)).map(x => [x.uid, x.op.id]));   // (la que se vigila de cada uno)
  while (quedan.length) {
    await esperar(ms);
    if (!await releerSesiones(quedan)) continue;
    const ops = abiertas().filter(x => quedan.includes(x.uid));
    for (const uid of quedan) if (!ops.some(x => x.uid === uid && x.op.id === ids.get(uid))) soltarDeOperacion(ids.get(uid));   // (termino: ya no esta, o es otra)
    for (const x of ops.filter(y => !ajenaViva(y.op) && !sesionIlegible(y.uid))) await retomar(x, processUpdate, tgSend);   // (lib/venta-operacion.js suelta lo que retenia para ella)
    quedan = ops.filter(y => ajenaViva(y.op)).map(y => y.uid);
  }
}

/** Todo el arranque (despues de escuchar): { retomadas, sinLeer, ajenas, vigilancia } (vigilancia: la promesa de vigilarAjenas; no se espera). */
async function arrancar({ refreshCache, processUpdate, tgSend, reintentoMs = REINTENTO_MS, vigilaMs = VIGILA_MS }) {
  atencion.arrancando(true);
  try {
    if (!state.cacheReady || !state.sesionesCargadas) await refreshCache();
    // (ronda 10, Q1 del revisor r9: tambien USUARIOS -sin ella, retomar decia "No estas registrado" y el producto quedaba retenido para siempre-)
    for (let avisado = false; !state.sesionesCargadas || !usuariosLeidos(); await refreshCache()) {
      if (!avisado) { avisado = true; await avisarAdmins(tgSend, SIN_SESIONES); }
      await esperar(reintentoMs);
    }
    await avisarIlegibles(tgSend);   // (09/12/2026: una fila de SESIONES ilegible no se retoma ni se retiene su producto: los admins lo saben UNA vez, lib/sesion-ilegible.js)
    const ops = abiertas(), sinUsuario = ops.filter(x => !registrado(x.uid));
    retenerDeOperaciones(ops.map(x => x.op), horaDe);
    const sinLeer = await rearmarRetenidas(ops.map(x => x.op).filter(decidida));   // ((B): lo que un admin ya resolvio no se retiene)
    if (sinLeer.length) await avisarAdmins(tgSend, `⚠️ Me reinicié y no pude releer ${sinLeer.join(' ni ')}: si había una venta a verificar ahí, su producto NO quedó retenido. Mirá los renglones marcados «⚠️ verificar stock» antes de vender ese producto.`);
    for (const x of sinUsuario) await avisarAdmins(tgSend, ...avisoSinUsuario(x));
    await avisarSinLeer(tgSend, registrado);   // (22/12/2026: las fotos de una factura que se estaban leyendo)
    const { retomadas, ajenas } = await retomarOperaciones(processUpdate, tgSend);
    const vigilancia = vigilarAjenas(ajenas, { processUpdate, tgSend, ms: vigilaMs });
    return { retomadas, sinLeer, ajenas, vigilancia };
  } finally { atencion.arrancando(false); }
}

/** El que atiende SIGTERM: deja de escuchar y de atender, espera los toques y las operaciones en curso (hasta ms), suelta las suyas y sale con salir(0). */
function alApagar(servidor, salir, ms = ESPERA_APAGADO_MS) {
  return async () => {
    console.log('[apagado] me piden que pare: espero los toques y las operaciones en curso');
    atencion.apagar();
    servidor.close(() => {});
    const todas = (await Promise.all([atencion.esperarEnVuelo(ms), esperarEnCurso(ms)])).every(Boolean);
    console.log(todas ? '[apagado] terminaron todas' : '[apagado] quedaron operaciones sin terminar: estan anotadas y se retoman al arrancar');
    await soltarLasMias();
    salir(0);
  };
}

module.exports = { arrancar, retomarOperaciones, vigilarAjenas, alApagar, registrado, SIN_SESIONES };
