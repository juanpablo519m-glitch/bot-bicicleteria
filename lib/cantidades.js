'use strict';
// LA CANTIDAD DE UN PRODUCTO, escrita a mano o leida por la IA (auditoria del bot en uso, 21/12/2026, puntos 8 y 10): parseInt leia a medias ("1.000" era 1, "2,5" era 2,
// "10 a 12" era 10). Lo que no es una cantidad entera NO se adivina: quien llama la pide de nuevo o la nombra. Regla 18: su propio archivo. Puro, sin red.

const CANTIDAD = /^(\d+(?:[.,]0{1,2})?|[1-9]\d{0,2}(?:\.\d{3})+(?:,0{1,2})?)(?:\s*(?:u|un|unidad|unidades)\.?)?$/i;

/** La cantidad como numero: un entero mayor a 0 ("3", "1.000" -mil-, "2,00", "3 u."). Lo demas ("2,5", "10 a 12", "-3", "0", vacio) da null. */
function leerCantidad(v) {
  const m = CANTIDAD.exec(String(v).trim());
  if (!m) return null;
  return Number(m[1].replace(/[.,]0{1,2}$/, '').replace(/\./g, '')) || null;
}

/** ¿La cantidad del lugar `i` era un numero con coma ("2,5") que quedo partido al separar el renglon por comas? Se nota por los espacios: ", 2,5," (el 2 con su espacio adelante
 *  y el 5 pegado a la coma). `crudos`: los campos SIN recortar. */
const cantidadPartida = (crudos, i) => /^\s+\d+$/.test(crudos[i]) && /^\d{1,2}\s*$/.test(crudos[i + 1]);

module.exports = { leerCantidad, cantidadPartida };
