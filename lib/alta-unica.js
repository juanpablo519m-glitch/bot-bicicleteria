'use strict';
// UN ALTA (una fila nueva en la planilla) NUNCA SE PIERDE NI SE DUPLICA (ronda 4 de la auditoria del stock, 24/11/2026; sondas Y6 y Y7 del revisor r4; ronda 5: Z2 y Z4).
// Regla 18: su propio archivo. La usan el movimiento (Confirmar y "Sumar"), el producto nuevo con su movimiento, los renglones de VENTAS_* y FACTURAS y los datos de factura.
//  - Cada alta lleva SU id armado ANTES de mandarse (lib/operacion.js: op.id), y lo guarda la operacion si hay que reintentar.
//  - Si Google no confirma, se RELEE la planilla buscando esa fila POR SU ID (la respuesta se pudo perder con la fila escrita): si esta, quedo; si no esta, no quedo.
//    Solo por su id (ronda 5): el hash_duplicado confundia una entrada nueva con otra igual que seguia pendiente, y la nueva se perdia con "✅".
//  - El reintento (yaIntentada) mira PRIMERO si ya esta: repetir con el mismo id nunca escribe una segunda fila. Si ni se puede leer, no escribe a ciegas.
// El id de cada hoja: MOVIMIENTOS_PENDIENTES (y HISTORIAL) id_movimiento; FACTURAS id_factura; STOCK la serie con su fecha_ingreso (la hora del alta); USUARIOS su
// telegram_id; VENTAS_* (ronda 7, punto 6 del revisor r6): el id de la operacion en la columna id_operacion SI la pestana la tiene (lib/sheets.js OPCIONALES);
// si no, su fecha (la hora de la operacion), el operador, el cliente y la descripcion (una operacion por usuario a la vez, lib/operacion.js).
// RONDA 8 ("UN NOMBRE PROPIO"): con la columna, SOLO por el id; sin ella, ese ultimo recurso NO decide si da DOS candidatos (porDatos): devuelve 'ambiguo' y
// lib/operacion-ambigua.js le pregunta a un admin; su respuesta (decision) vale para este intento.
const { cache, appendRow, loadSheet } = require('./sheets');
const { mismaHora } = require('./utils');
const { conId } = require('./marca');

const CACHE = { STOCK: 'stock', MOVIMIENTOS_PENDIENTES: 'movimientos', FACTURAS: 'facturas', USUARIOS: 'usuarios' };

const AMBIGUO = Symbol('dos candidatos');
/** Busca en la planilla REAL la fila que es esta alta y, si esa hoja tiene cache y no la tenia, la agrega. La fila, null si no esta, undefined si no se pudo leer
 *  o AMBIGUO (porDatos: mas de una fila calza). */
async function buscarEnPlanilla(hoja, esEsta, porDatos) {
  const filas = await loadSheet(hoja).catch(() => undefined);
  if (!filas) return undefined;
  const calzan = filas.filter(esEsta);
  if (porDatos && calzan.length > 1) return AMBIGUO;
  const real = calzan[0] || null;
  const enCache = cache[CACHE[hoja]];
  if (real && enCache && !enCache.some(esEsta)) enCache.push(real);
  return real;
}

/** Agrega `fila` a `hoja` UNA sola vez. esEsta(f): si una fila de la planilla es esta alta (por su id). yaIntentada: un intento anterior no se pudo confirmar.
 *  Devuelve { r, fila }: r 'ok' (quedo; fila: la que quedo), 'ya-estaba' (de un intento anterior: no se escribio otra; fila: esa), 'no' (comprobado: no esta),
 *  'dudoso' (no se pudo confirmar ni leer la planilla) o 'ambiguo' (porDatos y dos filas calzan: no se escribio nada). decision (la de un admin ante 'ambiguo'):
 *  'si' (lo que esta es suyo: no se escribe), 'no' (no es suyo: se escribe sin mirar; si no se confirma, 'dudoso' -nunca se decide de nuevo a ciegas-). */
async function altaUnica(hoja, fila, esEsta, yaIntentada, { porDatos = false, decision } = {}) {
  if (decision === 'si') return { r: 'ya-estaba', fila };
  if (yaIntentada && decision !== 'no') {
    const antes = await buscarEnPlanilla(hoja, esEsta, porDatos);
    if (antes === undefined) return { r: 'dudoso' };
    if (antes === AMBIGUO) return { r: 'ambiguo' };
    if (antes) return { r: 'ya-estaba', fila: antes };
  }
  if (await appendRow(hoja, fila, { esperar: true })) return { r: 'ok', fila };
  if (decision === 'no') return { r: 'dudoso' };
  const real = await buscarEnPlanilla(hoja, esEsta, porDatos);   // (no se confirmo: pudo haber llegado igual)
  if (real === undefined) return { r: 'dudoso' };
  if (real === AMBIGUO) return { r: 'ambiguo' };
  return real ? { r: 'ok', fila: real } : { r: 'no' };
}

/** Los ids de cada hoja (ver arriba). */
const esEsteMovimiento = id => f => String(f.id_movimiento).trim() === id;
const esEstaFactura = id => f => String(f.id_factura).trim() === id;
const esEsteProducto = (serie, ts) => f => String(f.numero_serie).trim().toLowerCase() === String(serie).trim().toLowerCase() && mismaHora(f.fecha_ingreso, ts);
const esEsteUsuario = id => f => String(f.telegram_id).trim() === String(id).trim();
/** El renglon de VENTAS_* de esa operacion: por su id si el renglon lo tiene; si no (la pestana sin la columna), por la hora, el operador, el cliente y la
 *  descripcion (la marca de una venta a verificar va al final: cuenta como la misma). */
const esEstaVenta = (idOp, ts, operador, nombre, descripcion) => f => {
  if (conId(f)) return String(f.id_operacion).trim() === idOp;   // (ronda 8: con la columna, solo por el id; ronda 9: con el id vacio -de antes de la columna-, el ultimo recurso)
  const mismo = (a, b) => String(a).trim() === String(b).trim();
  // (ronda 16, (e): la descripcion IGUAL, o igual con su marca al final -antes "empieza igual": "Bell Casco Sport XL" pasaba por "Bell Casco Sport"-)
  const d = String(f.descripcion).trim(), base = String(descripcion).trim();
  return mismaHora(f.fecha, ts) && mismo(f.operador, operador) && mismo(f.nombre, nombre) && (d === base || d.startsWith(`${base} (`));
};

module.exports = { altaUnica, esEsteMovimiento, esEstaFactura, esEsteProducto, esEsteUsuario, esEstaVenta };
