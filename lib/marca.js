'use strict';
// LA MARCA DE UNA OPERACION EN LA FILA DE STOCK (ronda 8 de la auditoria del stock, 25/11/2026, decision del director "UN NOMBRE PROPIO"; sonda S1 del revisor r7).
// Regla 18: su propio archivo.
//  - Cada escritura de STOCK de una operacion deja su MARCA en la fila: su id (op.id, al azar: lib/operacion.js) en la columna id_operacion SI la pestana la tiene
//    (lib/sheets.js OPCIONALES; si no, esa celda no se escribe) y una hora en ultima_actualizacion (la de la operacion, op.ts, o la de op.stock.marca).
//  - ¿Esta la marca de esa operacion? Si la pestana tiene la columna: SOLO por el id (nunca por la hora: el id no se repite). Sin la columna, por la hora, como
//    ULTIMO RECURSO, y solo si su marca no quedo "pisada": cuando otra operacion leyo esa fila SIN su marca para escribirla (lib/operacion.js
//    marcasDeOperaciones), desde ahi esa hora puede ser de la otra (dos ventas del mismo producto en el mismo segundo: S1) y ya no prueba nada.
//  - Sin la columna, una operacion nunca escribe la hora que la fila ya tiene (la de otra) ni la suya si quedo pisada: usa la del segundo siguiente que no sea
//    ninguna de las dos (horaParaEscribir; un segundo de mas en ultima_actualizacion no le hace nada a nadie, y no hay que esperar).
const { horaDentroDe, mismaHora } = require('./utils');

//  - (ronda 9, revisor r8) "La pestana tiene la columna" tiene UNA definicion: la de lib/sheets.js columnasDe (su titulo justo despues de los de HEADERS);
//    loadSheet solo pone el campo id_operacion en la fila si esta ahi, asi que conColumna dice lo mismo que el que escribe. Y una fila con la columna y el id
//    VACIO (de antes de agregarla) es una fila SIN id (conId): se reconoce por la hora y los datos, el ultimo recurso; nunca se da por "no esta".

/** ¿La pestana tiene la columna id_operacion? (lib/sheets.js loadSheet pone el campo solo si su titulo esta en su lugar: el de columnasDe) */
const conColumna = fila => Object.prototype.hasOwnProperty.call(fila, 'id_operacion');
/** ¿La fila tiene un id de operacion escrito? (con la columna y el id vacio, no: es de antes de la columna) */
const conId = fila => conColumna(fila) && String(fila.id_operacion).trim() !== '';
/** La hora de la marca de una operacion anotada: la de su ultimo intento de bajar el stock (op.stock.marca) o la suya. */
const horaDe = op => (op.stock && op.stock.marca) || op.ts;
/** ¿Esta en esa fila la marca de la operacion op? op: lo anotado ({ id, ts, stock: { marca, pisada } }). */
function tieneSuMarca(fila, op) {
  if (conId(fila)) return String(fila.id_operacion).trim() === op.id;
  return !(op.stock && op.stock.pisada) && mismaHora(fila.ultima_actualizacion, horaDe(op));
}
/** La hora que esta operacion escribe en la fila REAL `fila` (ya leida, en la fila del producto): la suya, salvo que la fila ya tenga esa hora o su marca haya
 *  quedado pisada; entonces la de ahora o la de uno o dos segundos despues: la primera distinta de la de la fila y de la suya (si su escritura no llega, la hora
 *  es lo que la reconoce). Con la columna tambien (ronda 10, punto 7 del revisor r9: si un dia se saca la columna, la hora de otra no se confunde con la suya).
 *  anotada: op.info(). */
function horaParaEscribir(fila, anotada) {
  const suya = horaDe(anotada);
  if (!(mismaHora(fila.ultima_actualizacion, suya) || (anotada.stock && anotada.stock.pisada))) return suya;
  return [0, 1, 2].map(horaDentroDe).find(t => !mismaHora(t, suya) && !mismaHora(fila.ultima_actualizacion, t));
}

module.exports = { conId, horaDe, tieneSuMarca, horaParaEscribir };
