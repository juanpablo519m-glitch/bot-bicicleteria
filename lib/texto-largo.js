'use strict';
// UN MENSAJE QUE NO ENTRA EN TELEGRAM (auditoria del bot en uso, 21/12/2026, punto 7). Regla 18: su propio archivo. Puro, sin red.

const TOPE_LETRAS = 4096;   // (lo que acepta sendMessage; uno mas largo lo rechaza entero y el bot parece colgado)

/** El texto en pedazos de hasta `tope` letras, cortado ENTRE renglones (nunca en el medio de una etiqueta: cada renglon del bot abre y cierra las suyas). Un renglon que no
 *  entra solo se corta a la fuerza. Nunca devuelve un pedazo vacio de un texto largo: los botones van en el ultimo. */
function enPartes(texto, tope = TOPE_LETRAS) {
  if (!(texto?.length > tope)) return [texto];
  const renglon = texto.lastIndexOf('\n', tope);
  const corte = renglon > 0 ? renglon : tope;
  const sigue = texto.slice(corte).replace(/^\n+/, '');
  return [texto.slice(0, corte), ...(sigue ? enPartes(sigue, tope) : [])];
}

module.exports = { enPartes, TOPE_LETRAS };
