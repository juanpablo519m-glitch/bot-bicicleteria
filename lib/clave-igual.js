'use strict';
// LA CLAVE DE LAS RUTAS DE PANDORA (/pandora-data y /reportes/vista), COMPARADA EN TIEMPO CONSTANTE (21/12/2026, la auditoria de lo que se ve desde internet).
// Antes se comparaba con `!==`, que tarda distinto segun cuantas letras coinciden (se puede ir adivinando la clave). Pura. Es la misma idea de
// bot-pandora/lib/clave-igual.js (dos repos, no comparten codigo).
const crypto = require('crypto');

const PREFIJO = 'Bearer ';

/** ¿La cabecera Authorization es la clave del servicio ("Bearer <clave>", o la clave pelada)? El "Bearer " se saca UNA vez y solo del principio. Falso si no
 *  hay clave del servicio (nunca se atiende con la clave vacia), si no hay cabecera, o si no es la misma (con otro largo ni se compara: tiraria). */
function claveIgual(cabecera, secreto) {
  if (!secreto) return false;
  const texto = typeof cabecera === 'string' ? cabecera : '';
  const a = Buffer.from(texto.startsWith(PREFIJO) ? texto.slice(PREFIJO.length) : texto), b = Buffer.from(secreto);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { claveIgual };
