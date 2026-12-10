'use strict';
// A QUIEN SE LE AVISA DE LO QUE PASA SOLO (el arranque, la sesion ilegible): a los admins. Regla 18: su propio archivo (estaba en lib/arranque.js; lib/sesion-ilegible.js lo
// necesita tambien y arranque.js lo usa de aca). No es el avisarAdmins de lib/handlers.js: ese deja afuera al que lo hizo (ya lo vio) y vive dentro de un toque.
const { cache } = require('./sheets');
const { estaActivo } = require('./utils');
const { ADMIN_ID } = require('./config');

/** A los admins activos (si no hay ninguno -USUARIOS sin leer-, al de la configuracion). tgSend no tira: si no sale, lo anota. Devuelve true si le llego a alguno. */
async function avisarAdmins(tgSend, texto, botones) {
  const admins = cache.usuarios.filter(u => ['aprobador', 'administrador'].includes(u.rol) && estaActivo(u)).map(u => u.telegram_id);
  let llego = false;
  for (const id of admins.length ? admins : [ADMIN_ID]) if (await tgSend(id, texto, botones)) llego = true;
  return llego;
}

module.exports = { avisarAdmins };
