'use strict';
// LA SESION DE CADA USUARIO (ronda 7 de la auditoria del stock, 24/11/2026, decision del director "LA OPERACION ANOTADA", R2): EL UNICO LUGAR que escribe SESIONES.
// Regla 18: su propio archivo (handlers.js y lib/operacion.js escriben por aca).
//  - Una sesion con una OPERACION ABIERTA (datos.op: una confirmacion que ya empezo a escribir, lib/operacion.js) NO se pisa: Cancelar, una busqueda, aprobar u
//    otro boton no la borran (la revision r6 vio ventas perdidas asi: "Venta a medias" + Cancelar). Solo la operacion misma la cambia (deLaOperacion).
//  - (09/12/2026, "lo ilegible corta, nunca se toma por vacio") Una fila con `datos` ILEGIBLE (el JSON roto, o algo que no es un objeto) NO es una sesion vacia: nada la pisa
//    (ni la operacion misma) y se avisa: lib/sesion-ilegible.js (los admins, UNA vez) y lib/operacion-puerta.js (el usuario). Una celda vacia si es vacia: {}, como siempre.
//  - Con `esperar`, la escritura se ESPERA y dice si Google la confirmo (la operacion se anota ANTES de la primera escritura de stock o de plata).
const { cache, upsertRow, loadSheet } = require('./sheets');
const { now } = require('./utils');

/** La fila de SESIONES de ese usuario en el cache: la que tiene estado o, si no, la ultima (una fila sin estado es una sesion cerrada). null si no tiene. */
function filaDeSesion(uid) {
  const todas = cache.sesiones.filter(s => String(s.telegram_id) === String(uid));
  return todas.find(s => s.estado) || todas[todas.length - 1] || null;
}
/** (09/12/2026, "lo ilegible corta, nunca se toma por vacio") Lo que dice la celda `datos`: { datos } si se lee (vacia = {}, no hay nada) o { datos: {}, motivo } si esta ILEGIBLE:
 *  el JSON roto, o algo que se lee y no es un objeto (null, un numero, un texto, true/false, una lista). */
function leerDatos(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return { datos: {} };
  let d;
  try { d = JSON.parse(t); } catch { return { datos: {}, motivo: 'no es un JSON válido' }; }
  return d && typeof d === 'object' && !Array.isArray(d) ? { datos: d } : { datos: {}, motivo: 'no es un objeto' };
}
/** Los datos (JSON) de esa fila: {} si no hay fila, no hay nada escrito o esta ilegible (para saber si esta ilegible: sesionIlegible). */
const datosDeSesion = fila => leerDatos(fila && fila.datos).datos;
/** Las filas de SESIONES (segun el cache) con `datos` ILEGIBLE: [{ uid, motivo, datos }]. Una fila ilegible NO es una sesion vacia: nada la pisa (guardarSesion) y se avisa
 *  (lib/sesion-ilegible.js). */
const sesionesIlegibles = () => cache.sesiones.flatMap(fila => { const { motivo } = leerDatos(fila.datos); return motivo ? [{ uid: String(fila.telegram_id), motivo, datos: fila.datos }] : []; });
/** La fila ilegible de ese usuario (la primera, si tiene varias), o null si todas se leen o no tiene. */
const sesionIlegible = uid => sesionesIlegibles().find(x => x.uid === String(uid)) || null;
/** La operacion abierta de ese usuario (datos.op), o null. */
const opAbierta = uid => datosDeSesion(filaDeSesion(uid)).op || null;

/** Escribe la sesion de ese usuario. Con una fila ILEGIBLE no escribe nada, ni la operacion misma (devuelve false y lo deja en el registro, sin los datos): nunca se pisa lo que
 *  no se pudo leer (podia ser una venta o un movimiento a medias). Con una operacion abierta y sin deLaOperacion NO escribe nada (devuelve false y lo deja en el registro): nadie la pisa.
 *  esperar: espera a Google (true = quedo). Sin esperar, como siempre: el cache cambia ya y la planilla en segundo plano.
 *  (ronda 10, revisor r9 R1: LO QUE GOOGLE NO CONFIRMO NO ESTA HECHO) esperando, si Google no la confirma el cache vuelve a como estaba (lo que dice la planilla):
 *  antes quedaba en el cache una operacion "cerrada" que la planilla tenia abierta, y la venta siguiente ya no le avisaba que su stock habia bajado. */
async function guardarSesion(uid, estado, datos, { esperar = false, deLaOperacion = false } = {}) {
  const rota = sesionIlegible(uid);
  if (rota) {
    console.error(`[sesion] ${uid}: su fila de SESIONES no se puede leer (${rota.motivo}): no se escribe encima (se quería dejar "${estado}")`);
    return false;
  }
  if (!deLaOperacion && opAbierta(uid)) {
    console.error(`[sesion] ${uid} tiene una operacion abierta: no se pisa (se queria dejar "${estado}")`);
    return false;
  }
  const texto = JSON.stringify(datos);
  const antes = cache.sesiones.filter(s => String(s.telegram_id) === String(uid)).map(fila => [fila, { estado: fila.estado, datos: fila.datos, ts: fila.ts }]);
  const r = await upsertRow('SESIONES', { telegram_id: String(uid), estado, datos: texto, ts: now() }, 'telegram_id', { esperar });
  // (vuelve solo la fila que sigue con lo que no se confirmo: si otra escritura la cambio despues, esa manda)
  if (!r) for (const [fila, era] of antes) if (fila.datos === texto && fila.estado === estado) Object.assign(fila, era);
  return r;
}

/** La operacion abierta con ese id y su usuario, segun el cache: { uid, op }, o null si ya no esta. */
function operacionPorId(idOp) {
  const x = cache.sesiones.filter(s => s.estado).map(fila => ({ uid: fila.telegram_id, op: datosDeSesion(fila).op })).find(y => y.op && y.op.id === idOp);
  return x || null;
}

/** (ronda 10, punto 4 del revisor r9: una FOTO VIEJA de la sesion, tomada antes de un await, reescribia la operacion sin lo que se le anoto mientras tanto -o la
 *  reabria si habia terminado-) Cambia la operacion `idOp` de ese usuario partiendo de su sesion como esta AHORA en el cache, y solo si sigue siendo esa:
 *  cambiar(op) -> la operacion nueva. Esperando a Google. false si ya no esta (termino, o es otra) o no se confirmo. */
async function cambiarOperacion(uid, idOp, cambiar, { esperar = true } = {}) {
  const fila = filaDeSesion(uid), d = datosDeSesion(fila);
  if (!d.op || d.op.id !== idOp) return false;
  return guardarSesion(uid, fila.estado, { ...d, op: cambiar(d.op) }, { esperar, deLaOperacion: true });
}

/** Lee SESIONES de la planilla: sus filas, o null (y una linea en el registro con el motivo) si no se pudo. El cache no se toca. */
const leerPlanilla = () => loadSheet('SESIONES').catch(e => { console.error(`[sesion] no pude releer SESIONES en la planilla (${e.message}): el cache sigue como estaba`); return null; });

/** (ronda 8, UNA SOLA MANO) Relee de la planilla las sesiones de esos usuarios y las pone en el cache en lugar de las viejas: las de una operacion de OTRO proceso,
 *  que este no escribe (lib/arranque.js espera a que la suelte). false si no se pudo leer. */
async function releerSesiones(uids) {
  const filas = await leerPlanilla();
  if (!filas) return false;
  const de = s => uids.includes(String(s.telegram_id));
  cache.sesiones = [...cache.sesiones.filter(s => !de(s)), ...filas.filter(de)];
  return true;
}

module.exports = { filaDeSesion, datosDeSesion, sesionesIlegibles, sesionIlegible, opAbierta, guardarSesion, cambiarOperacion, operacionPorId, leerPlanilla, releerSesiones };
