'use strict';
// LA CARGA DE UNA FACTURA DE PROVEEDOR EN COMPRAS (ronda 7 de la auditoria del stock, 24/11/2026; punto 8 del revisor r6: decia "✅ N productos guardados" aunque el
// alta fallara). Regla 18: su propio archivo (salio de lib/handlers.js). Cada renglon se ESPERA y el reintento escribe SOLO lo que falta:
//  - (ronda 8, "UN NOMBRE PROPIO"; punto 7 del revisor r7) con la columna id_operacion en COMPRAS (lib/sheets.js OPCIONALES), cada renglon lleva el id de la
//    operacion y su numero ("OP-...#2") y el reintento lo reconoce SOLO por eso;
//  - sin la columna, como ultimo recurso, por la hora de la operacion (su fecha) y el producto (con el link de la factura en Drive: dos cargas distintas no lo
//    comparten); dos renglones iguales de la misma factura cuentan por separado. Si a esa hora hay renglones que no son de esta carga, o mas de los que ella
//    escribe, NO decide: 'ambiguo' (lib/operacion-ambigua.js le pregunta a un admin; su respuesta, decision, vale para este intento).
const { appendRow, loadSheet } = require('./sheets');
const { mismaHora } = require('./utils');
const { conId } = require('./marca');

const CAMPOS = ['tipo', 'marca', 'modelo', 'cantidad', 'rodado', 'ubicacion', 'foto_drive'];   // (el precio no: Google lo devuelve como numero y no se compara igual)
const igual = (f, fila) => CAMPOS.every(k => String(f[k] ?? '').trim() === String(fila[k]).trim());

/** Lo que ya quedo de un intento anterior: { yaEstan } (las filas que son de esta carga, para ir tachando), o 'sin-leer' / 'ambiguo'. */
async function loQueYaEsta(op, filas, decision) {
  // Stryker disable next-line ArrowFunction: equivalente: la lectura caída da null o undefined y lo único que se hace con ella es preguntar if (!leidas), los dos cuentan como falso
  const leidas = await loadSheet('COMPRAS').catch(() => null);
  if (!leidas) return 'sin-leer';
  // (ronda 9: el renglon con id, solo por su id; el que no tiene -sin la columna, o con el id vacio: de antes de agregarla-, por la hora y el producto)
  // Stryker disable next-line LogicalOperator,StringLiteral: equivalente: un renglón CON id de otra operación que se cuele en la lista solo se consulta después por String(f.id_operacion) === fila.id_operacion (cada fila de esta carga lleva idOp#N) y nunca coincide; los renglones SIN id de otra hora no entran de ninguna forma (lo prueba el caso de OTRA hora)
  const porId = leidas.filter(f => conId(f) && String(f.id_operacion).startsWith(`${op.idOp}#`));
  const aEsaHora = leidas.filter(f => !conId(f) && mismaHora(f.fecha, op.id('ts')));
  if (decision !== 'si' && (aEsaHora.some(f => !filas.some(x => igual(f, x))) || filas.some(x => aEsaHora.filter(f => igual(f, x)).length > filas.filter(y => igual(x, y)).length))) return 'ambiguo';
  return { yaEstan: [...porId, ...aEsaHora] };
}

/** Guarda los productos en COMPRAS con la operacion op. 'ok' (todos quedaron), 'no' (alguno no se pudo confirmar: el reintento lo completa), 'sin-leer' (es un
 *  reintento y no se pudo leer COMPRAS para ver que ya estaba: no se escribio nada) o 'ambiguo' (dos candidatos: no se escribio nada). */
async function guardarCompras(op, { productos, ubicacion, driveUrl }) {
  const ts = op.id('ts'), decision = (op.info().decisiones || {}).COMPRAS;
  const filas = productos.map((p, i) => ({ fecha: ts, tipo: p.tipo, marca: p.marca || '', modelo: p.modelo || '', cantidad: String(p.cantidad || 1), precio_unitario: p.precio_unitario || '0', rodado: p.rodado || '', ubicacion, estado: 'pendiente', foto_drive: p.foto ?? (driveUrl || ''), id_operacion: `${op.idOp}#${i + 1}` }));
  let yaEstan = [];
  if (op.reintento && decision !== 'no') {
    const ya = await loQueYaEsta(op, filas, decision);
    if (typeof ya === 'string') return ya;
    ({ yaEstan } = ya);
  }
  let faltan = 0;
  for (const fila of filas) {
    const i = yaEstan.findIndex(f => (conId(f) ? String(f.id_operacion) === fila.id_operacion : igual(f, fila)));
    if (i >= 0) { yaEstan.splice(i, 1); continue; }   // (de un intento anterior: no se escribe otra vez)
    // Stryker disable next-line UpdateOperator: equivalente: el resultado es faltan ? 'no' : 'ok' y -1, -2... son tan verdaderos como 1, 2..., porque todos los pasos van en el mismo sentido y nunca vuelven a 0
    if (!(await appendRow('COMPRAS', fila, { esperar: true }))) faltan++;
  }
  return faltan ? 'no' : 'ok';
}

module.exports = { guardarCompras };
