'use strict';
// EL ALTA DE UN USUARIO DESDE EL PANEL ADMIN (ronda 7 de la auditoria del stock, 24/11/2026; punto 8 del revisor r6: decia "✅ agregado" sin esperar a Google).
// (22/12/2026) Lo escrito ya no da de alta: se lee entero (tres datos, el ID en cifras, el rol, sin nada de mas), se muestra y se confirma con su boton.
// Regla 18: su propio archivo (salio de lib/handlers.js). Se ESPERA y nunca se duplica (lib/alta-unica.js, por su telegram_id).
const { altaUnica, esEsteUsuario } = require('./alta-unica');
const { esc, norm } = require('./utils');

const ROLES = ['operador', 'aprobador', 'administrador'];
const ADMIN = [[{ text: '⚙️ Admin', callback_data: 'admin' }]];
const FORMATO = 'Formato: <code>ID,nombre,rol</code> (ej: <code>123456789,Ana,operador</code>). No agregué a nadie.';

/** Lo escrito (`ID,nombre,rol`): { alta: { id, nombre, rol } } o { texto } con lo que no va. existe(id): si ya hay un usuario con ese id. */
function leerAlta(texto, existe) {
  const p = texto.split(',').map(x => x.trim()), [id, nombre, escrito] = p, rol = norm(escrito);   // ("Operador" es operador)
  if (p.length < 3) return { texto: `❌ Faltan datos. ${FORMATO}` };
  if (p.length > 3) return { texto: `❌ Sobra «${esc(p.slice(3).join(', '))}». ${FORMATO}` };
  if (!/^\d+$/.test(id)) return { texto: `❌ El ID va en números y sin nada más: «${esc(id)}» no lo es. ${FORMATO}` };
  if (!/^[^\d]*\p{L}[^\d]*$/u.test(nombre)) return { texto: `❌ No entiendo el nombre «${esc(nombre)}». ${FORMATO}` };
  if (!ROLES.includes(rol)) return { texto: `❌ Rol inválido: «${esc(escrito)}». Usá: operador / aprobador / administrador. No agregué a nadie.` };
  if (existe(id)) return { texto: `Ya existe ID ${id}.` };
  return { alta: { id, nombre, rol } };
}
/** La pantalla que confirma el alta. */
const vistaDelAlta = ({ id, nombre, rol }) => ({
  texto: `❓ ¿Le doy acceso al bot a <b>${esc(nombre)}</b> (ID ${id}) como <b>${rol}</b>?`,
  botones: [[{ text: '✅ Sí, darle acceso', callback_data: 'useralta_ok' }, { text: '↩️ No, volver', callback_data: 'main_menu' }]],
});

/** Da de alta a ese usuario con la operacion op. Devuelve { texto, botones, reintentar } (reintentar: no se pudo confirmar; dudoso: pudo haber quedado -R2: se les avisa a
 *  los otros admins-). */
async function altaDeUsuario(op, { id, nombre, rol }, existe) {
  if (!op.reintento && existe(id)) return { texto: `Ya existe ID ${id}.` };
  const x = await altaUnica('USUARIOS', { telegram_id: id, nombre, rol, activo: 'TRUE', fecha_alta: op.id('ts') }, esEsteUsuario(id), op.reintento);
  if (x.r === 'no' || x.r === 'dudoso') return { texto: `${x.r === 'no' ? '❌ No pude' : '⚠️ No pude confirmar con Google si pude'} dar de alta a ${nombre} (Google no contestó). Quedó como operación sin terminar: con ✅ Terminar me fijo si ya está (no se duplica).`, reintentar: true, dudoso: x.r === 'dudoso' };
  return { texto: `✅ Usuario ${nombre} (${rol}) agregado.`, botones: ADMIN };
}

module.exports = { leerAlta, vistaDelAlta, altaDeUsuario };
