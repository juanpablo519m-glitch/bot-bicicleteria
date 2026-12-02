'use strict';
// UNA SOLA MANO: EL DUENO Y EL LATIDO DE CADA OPERACION (ronda 8 de la auditoria del stock, 25/11/2026, decision del director, punto 6; posible 6 del revisor r7:
// el servicio del VPS se actualiza en "start-first" -verificado: en cada deploy hay DOS procesos a la vez-). Regla 18: su propio archivo.
//  - Cada proceso tiene su id (PROCESO, al azar). Cada operacion anotada en SESIONES lleva su DUENO (el proceso que la hace) y su LATIDO (la ultima vez que ese
//    proceso dijo "sigo vivo y es mia"): lib/operacion.js los pone en cada escritura y latirMisOperaciones los renueva cada LATIDO_MS mientras sigan abiertas.
//  - Un proceso NO toca la operacion de otro proceso vivo (latido de hace menos de VENCE_MS): la retiene y espera (lib/arranque.js); la retoma recien cuando el
//    otro la suelta (al apagarse: soltarLasMias) o deja de latir (se murio). Una operacion sin dueno (la solto, o es de antes de esta ronda) es de quien la tome.
//  - STOP-FIRST (ronda 9, 25/11/2026, decision del director): el servicio del VPS pasa a "stop-first" ANTES del proximo despliegue (esta en su PASO-A-PASO): un
//    solo proceso a la vez. Los hallazgos del revisor r8 con DOS procesos atendiendo juntos (sus sondas-b.js: el mismo toque o la misma bici en los dos, y la
//    operacion que uno toma despues de que el otro leyo SESIONES) y los "posibles" de start-first quedan CERRADOS por eso, no con mas codigo. El dueno y el latido
//    siguen sirviendo: un proceso que se murio sin soltar (sin SIGTERM) deja su latido hasta VENCE_MS, y el nuevo espera o la retoma (lib/arranque.js).
//    Si algun dia se vuelve a start-first, esos hallazgos se reabren.
const crypto = require('crypto');
const { cache } = require('./sheets');
const { datosDeSesion, cambiarOperacion } = require('./sesiones');

const PROCESO = `P-${crypto.randomBytes(4).toString('hex')}`;
const LATIDO_MS = 20 * 1000;
const VENCE_MS = 60 * 1000;

/** La operacion con este proceso como dueno y el latido de ahora. */
const firmar = op => ({ ...op, dueno: PROCESO, latido: Date.now() });
/** ¿Es de OTRO proceso que sigue vivo? */
const ajenaViva = op => Boolean(op.dueno) && op.dueno !== PROCESO && Date.now() - Number(op.latido) < VENCE_MS;

/** Las operaciones abiertas de este proceso, segun el cache: [{ uid, id }] (cada escritura parte de la sesion de AHORA: lib/sesiones.js cambiarOperacion). */
const mias = () => cache.sesiones.filter(s => s.estado).map(fila => ({ uid: fila.telegram_id, op: datosDeSesion(fila).op })).filter(x => x.op && x.op.dueno === PROCESO).map(x => ({ uid: x.uid, id: x.op.id }));

/** Renueva el latido de las operaciones abiertas de este proceso (server.js lo llama cada LATIDO_MS). */
async function latirMisOperaciones() {
  for (const { uid, id } of mias()) await cambiarOperacion(uid, id, firmar, { esperar: false });
}
/** Al apagarse: suelta sus operaciones abiertas (sin dueno: el proceso nuevo las retoma enseguida), esperando a Google. */
async function soltarLasMias() {
  for (const { uid, id } of mias()) await cambiarOperacion(uid, id, op => ({ ...op, dueno: '' }));
}

module.exports = { PROCESO, LATIDO_MS, VENCE_MS, firmar, ajenaViva, latirMisOperaciones, soltarLasMias };
