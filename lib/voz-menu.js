'use strict';
// QUE PIDE UNA NOTA DE VOZ (22/12/2026): abre un menu por las palabras que dice ("registrar una entrada") o busca en el stock. "No quiero registrar nada" abria los
// movimientos y "Juan pagó por transferencia" abria los traslados. Regla 18: su propio archivo (salio de lib/handlers.js). Puro.
const { norm, esc } = require('./utils');
const { dudaDe } = require('./texto-dicho');

const MENUS = [[/consultar|buscar|stock/, 'stock'], [/movimiento|registrar|entrada|salida/, 'movimiento'], [/menu|inicio|volver/, 'main_menu'], [/transferir|transferencia/, 'transf2']];
const DE_UN_PAGO = /\bpag|\bpor transferencia/;

/** { cb } (el menu que abre, o 'voice_search') o { decir } (nombra un menu pero no lo pide: no se abre nada). */
function menuDeVoz(texto) {
  const t = norm(texto), [, cb = 'voice_search'] = MENUS.find(([re, menu]) => re.test(t) && !(menu === 'transf2' && DE_UN_PAGO.test(t))) || [];
  const duda = cb !== 'voice_search' && dudaDe(texto, ['negacion', 'futuro', 'correccion', 'condicional']);
  return duda ? { decir: `🤔 Leí «${esc(duda.palabra)}», así que no abrí nada. Si querés hacer algo, tocá 🏠 Menú o decímelo de nuevo.` } : { cb };
}

module.exports = { menuDeVoz };
