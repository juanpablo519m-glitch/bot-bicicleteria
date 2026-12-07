'use strict';
// LA SESION DE CADA USUARIO (ronda 7 de la auditoria del stock, 24/11/2026, decision del director "LA OPERACION ANOTADA", R2): EL UNICO LUGAR que escribe SESIONES.
// Regla 18: su propio archivo (handlers.js y lib/operacion.js escriben por aca).
//  - Una sesion con una OPERACION ABIERTA (datos.op: una confirmacion que ya empezo a escribir, lib/operacion.js) NO se pisa: Cancelar, una busqueda, aprobar u
//    otro boton no la borran (la revision r6 vio ventas perdidas asi: "Venta a medias" + Cancelar). Solo la operacion misma la cambia (deLaOperacion).
//  - Con `esperar`, la escritura se ESPERA y dice si Google la confirmo (la operacion se anota ANTES de la primera escritura de stock o de plata).
const { cache, upsertRow, loadSheet } = require('./sheets');
const { now } = require('./utils');

/** La fila de SESIONES de ese usuario en el cache: la que tiene estado o, si no, la ultima (una fila sin estado es una sesion cerrada). null si no tiene. */
function filaDeSesion(uid) {
  const todas = cache.sesiones.filter(s => String(s.telegram_id) === String(uid));
  return todas.find(s => s.estado) || todas[todas.length - 1] || null;
}
/** Los datos (JSON) de esa fila: {} si no hay fila o estan rotos. */
function datosDeSesion(fila) {
  try { const d = JSON.parse((fila && fila.datos) || '{}'); return d && typeof d === 'object' ? d : {}; } catch { return {}; }
}
/** La operacion abierta de ese usuario (datos.op), o null. */
const opAbierta = uid => datosDeSesion(filaDeSesion(uid)).op || null;

/** Escribe la sesion de ese usuario. Con una operacion abierta y sin deLaOperacion NO escribe nada (devuelve false y lo deja en el registro): nadie la pisa.
 *  esperar: espera a Google (true = quedo). Sin esperar, como siempre: el cache cambia ya y la planilla en segundo plano.
 *  (ronda 10, revisor r9 R1: LO QUE GOOGLE NO CONFIRMO NO ESTA HECHO) esperando, si Google no la confirma el cache vuelve a como estaba (lo que dice la planilla):
 *  antes quedaba en el cache una operacion "cerrada" que la planilla tenia abierta, y la venta siguiente ya no le avisaba que su stock habia bajado. */
async function guardarSesion(uid, estado, datos, { esperar = false, deLaOperacion = false } = {}) {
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

/** (ronda 8, UNA SOLA MANO) Relee de la planilla las sesiones de esos usuarios y las pone en el cache en lugar de las viejas: las de una operacion de OTRO proceso,
 *  que este no escribe (lib/arranque.js espera a que la suelte). false si no se pudo leer. */
async function releerSesiones(uids) {
  // Stryker disable next-line ArrowFunction: equivalente: la lectura caída da null o undefined y lo único que se hace es if (!filas), los dos cuentan como falso
  const filas = await loadSheet('SESIONES').catch(() => null);
  if (!filas) return false;
  const de = s => uids.includes(String(s.telegram_id));
  cache.sesiones = [...cache.sesiones.filter(s => !de(s)), ...filas.filter(de)];
  return true;
}

module.exports = { filaDeSesion, datosDeSesion, opAbierta, guardarSesion, cambiarOperacion, operacionPorId, releerSesiones };
