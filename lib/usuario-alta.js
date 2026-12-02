'use strict';
// EL ALTA DE UN USUARIO DESDE EL PANEL ADMIN (ronda 7 de la auditoria del stock, 24/11/2026; punto 8 del revisor r6: decia "✅ agregado" sin esperar a Google).
// Regla 18: su propio archivo (salio de lib/handlers.js). Se ESPERA y nunca se duplica (lib/alta-unica.js, por su telegram_id).
const { altaUnica, esEsteUsuario } = require('./alta-unica');

const ROLES = ['operador', 'aprobador', 'administrador'];
const ADMIN = [[{ text: '⚙️ Admin', callback_data: 'admin' }]];

/** Da de alta lo que escribio (`ID,nombre,rol`) con la operacion op. existe(id): si ya hay un usuario con ese id. Devuelve { texto, botones, sigue } (sigue:
 *  'pedir' = el formato o el rol no van -se le pide de nuevo-; 'reintentar' = no se pudo confirmar; undefined = termino; dudoso: pudo haber quedado -R2: se
 *  les avisa a los otros admins-). */
async function altaDeUsuario(op, texto, existe) {
  const parts = texto.split(',').map(p => p.trim());
  if (parts.length < 3) return { texto: 'Formato: ID,nombre,rol', sigue: 'pedir' };
  const [nId, nNombre, nRol] = parts;
  if (!ROLES.includes(nRol)) return { texto: '❌ Rol inválido. Usá: operador / aprobador / administrador', sigue: 'pedir' };
  if (!op.reintento && existe(nId)) return { texto: `Ya existe ID ${nId}.` };
  const x = await altaUnica('USUARIOS', { telegram_id: nId, nombre: nNombre, rol: nRol, activo: 'TRUE', fecha_alta: op.id('ts') }, esEsteUsuario(nId), op.reintento);
  if (x.r === 'no' || x.r === 'dudoso') return { texto: `${x.r === 'no' ? '❌ No pude' : '⚠️ No pude confirmar con Google si pude'} dar de alta a ${nNombre} (Google no contestó). Quedó como operación sin terminar: con ✅ Terminar me fijo si ya está (no se duplica).`, sigue: 'reintentar', dudoso: x.r === 'dudoso' };
  return { texto: `✅ Usuario ${nNombre} (${nRol}) agregado.`, botones: ADMIN };
}

module.exports = { altaDeUsuario };
