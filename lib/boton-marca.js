'use strict';
// LA MARCA DE CADA CARGA EN SUS BOTONES (auditoria del bot en uso, 21/12/2026, puntos 1 y 3): un boton que quedo mas arriba en el chat actuaba sobre la operacion
// de AHORA (se tocaba el Confirmar de una venta y se registraba otra). Cada confirmacion lleva una marca al azar en su sesion (datos.carga) y sus botones salen con
// ella ("vr_ok~ab12cd"); el que no la trae igual -de otra carga, o mandado antes de que existiera la marca- no toca nada (lib/handlers.js, un solo control).
// (22/12/2026) EL "❌ CANCELAR" DE UNA CONFIRMACION TAMBIEN LLEVA LA SUYA ("main_menu~ab12cd"): uno viejo cerraba la carga abierta sin decirlo. El "🏠 Menú" no la lleva:
// cierra lo que haya abierto, como siempre, y lo dice (cerradaSinGuardar).
// Regla 18: su propio archivo. Puro.
const crypto = require('crypto');
const { queEs } = require('./operacion-que');
const { esc } = require('./utils');

/** Los botones que llevan marca: [cual es, el estado de la sesion que ese boton confirma]. */
const ESTADO_DE = [
  [/^vr_ok$/, 'VR_CONF'],
  [/^mov_ok$/, 'MOV_CONF'],
  [/^transf_ok$/, 'MOV_TRANSF_CONF'],
  [/^t2_ok$/, 'TRANSF2_CONF'],
  [/^fact_ok$/, 'FACT_CONF'],
  [/^fprov_igual$/, 'FACT_PROV_DUDA'],
  [/^fprov_(local|galpon)$/, 'FACT_PROV_UBIC'],
  [/^fprov_ok$/, 'FACT_PROV_CONF'],
  [/^movnew_(ok|auto)$/, 'MOV_NUEVO_CONF'],
  [/^movsum_/, 'MOV_NUEVO_CONF'],
  [/^venta_ok(_|$)/, 'VENTA_CONF'],
  [/^vrap_ok(_|$)/, 'VRAP_CONF'],
  [/^rejok$/, 'WAIT_REJ_CONF'],
  [/^useralta_ok$/, 'ADM_USER_CONF'],
];
const CANCELAR = 'main_menu';
const ESTADOS = new Set(ESTADO_DE.map(([, estado]) => estado));

/** El boton sin su marca, y su marca ('' si no la trae). Uno que no lleva marca queda entero. */
function partir(boton) {
  const m = /^(.*)~([0-9a-f]{6})$/.exec(boton);
  return m && (m[1] === CANCELAR || estadoSinMarca(m[1])) ? { cb: m[1], marca: m[2] } : { cb: boton, marca: '' };
}
const estadoSinMarca = cb => ESTADO_DE.find(([re]) => re.test(cb))?.[1];
/** El estado que confirma ese boton (con o sin marca); undefined si no es de los que la llevan. */
const estadoDeBoton = boton => estadoSinMarca(partir(boton).cb);
/** El boton con esa marca, si es de los que la llevan. */
const marcar = (cb, marca) => (estadoSinMarca(cb) ? `${cb}~${marca}` : cb);
/** Los datos con que se guarda la sesion en ese estado: una confirmacion nueva lleva una marca nueva. */
const conMarca = (estado, datos) => (ESTADOS.has(estado) ? { ...datos, carga: crypto.randomBytes(3).toString('hex') } : datos);
/** ¿Es el "❌ Cancelar" (o el "↩️ No, volver") de una carga abierta? (el "🏠 Menú" es el mismo boton con otro texto, y no lleva marca) */
const cancela = (b, marca) => Boolean(marca) && b.callback_data === CANCELAR && /^(?:❌|↩️)/u.test(b.text);
/** Los botones de un mensaje, con la marca de la carga abierta en los que la llevan. */
const botonesConMarca = (botones, marca) => botones && botones.map(fila => fila.map(b => (b.callback_data ? { ...b, callback_data: cancela(b, marca) ? `${CANCELAR}~${marca}` : marcar(b.callback_data, marca) } : b)));
/** Como se le dice a la carga abierta. */
const laAbierta = (estado, datos) => `<b>${esc(queEs(estado.startsWith('FACT_PROV') ? 'FACT_PROV_CONF' : estado, datos).que)}</b>`;
/** ¿Ese boton se atiende con la sesion en ese estado? (donde ingresa se puede cambiar con la vista previa abierta) */
const enSuEstado = (boton, estado) => { const suyo = estadoDeBoton(boton); return suyo === estado || (suyo === 'FACT_PROV_UBIC' && estado === 'FACT_PROV_CONF'); };
const MENU = [[{ text: '🏠 Menú', callback_data: 'main_menu' }]];

/** Lo que se contesta a un boton que no es de la carga abierta (`estado` y `datos`, los de la sesion): { texto, botones } o null si es el suyo. Con la sesion en
 *  OTRO estado tambien es null: que esa confirmacion ya no esta lo contesta su camino de siempre (lib/operacion.js textoExpirada). */
function botonAjeno(boton, estado, datos) {
  const { cb, marca } = partir(boton);
  // (un Menú, o un Cancelar viejo sin nada abierto: el Menú de siempre)
  if (cb === CANCELAR ? !marca || !estado : !enSuEstado(boton, estado)) return null;
  if (!datos.carga && cb === CANCELAR) return { texto: '⚠️ Ese ❌ Cancelar es de otra carga, que ya está cerrada: no toqué nada. Lo que estás cargando ahora sigue abierto: seguí con eso, o cerralo con 🏠 Menú.', botones: MENU };
  if (!datos.carga) return { texto: '⚠️ Ese botón es de antes de una actualización del bot: no puedo saber de qué carga es y no toqué nada. Cargala de nuevo desde el menú.', botones: MENU };
  if (marca === datos.carga) return null;
  if (datos.antes?.includes(marca)) {   // (es de esta carga, de antes de cambiar donde ingresa: lib/factura-carga.js elegirDonde)
    return cb === 'fprov_ok' ? { texto: `⚠️ No guardé nada: esa vista previa quedó vieja, porque después cambiaste dónde ingresa. Ahora va a <b>${datos.ubicacion}</b>: usá los botones del último mensaje.` } : null;
  }
  // (sin 🏠 Menú: es el Cancelar de la que tiene abierta)
  return { texto: `⚠️ Ese botón es de otra carga: no toqué nada.\nLa que tenés abierta es ${laAbierta(estado, datos)}: usá los botones de su propio mensaje.` };
}

/** Lo que se dice al volver al Menú con una carga abierta que se cierra sin guardar ('' si no hay, o si la cierra su propio Cancelar, que ya paso por botonAjeno). */
const cerradaSinGuardar = (boton, estado, datos) => (!datos.carga || partir(boton).marca ? '' : `ℹ️ Cerré sin guardar ${laAbierta(estado, datos)}, que estaba sin confirmar.\n\n`);

module.exports = { ESTADO_DE, estadoDeBoton, partir, marcar, conMarca, botonesConMarca, botonAjeno, cerradaSinGuardar };
