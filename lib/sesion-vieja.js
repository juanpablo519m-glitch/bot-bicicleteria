'use strict';
// LO QUE QUEDO ABIERTO HACE RATO (22/12/2026): un rechazo o un alta de usuario vencen a los 30 minutos y se cierran si se hace otra cosa (el mensaje siguiente, horas
// despues, era "el motivo"); y un Confirmar de OTRO DIA no escribe: vuelve a mostrar que era, con la fecha de hoy, y se confirma de nuevo.
// Regla 18: su propio archivo. Puro.
const { esc, now, horaDeCelda } = require('./utils');
const { conComa } = require('./importes');
const { partir, estadoDeBoton } = require('./boton-marca');
const { queEs } = require('./operacion-que');

const MINUTOS = 30;
/** Los estados que vencen, y como se dice. */
const VENCEN = { WAIT_REJ: 'no rechacé nada: el movimiento sigue pendiente', ADM_USER: 'no agregué a nadie' };
const cualVence = estado => VENCEN[estado.replace(/_CONF$/, '')];

/** La hora "dd-mm-aaaa hh:mm:ss" (o la fecha de Google) en minutos; NaN si no es una hora. */
function enMinutos(ts) {
  const [, d, m, a, h, min] = /^(\d+)\D(\d+)\D(\d{4})\D+(\d+):(\d+)/.exec(horaDeCelda(ts)) || [];
  return Date.UTC(a, m - 1, d, h, min) / 60000;
}
/** Si lo abierto vencio, lo que se le dice; '' si no (sin su hora, no vence). */
function vencio(estado, ts) {
  const que = cualVence(estado);
  return que && enMinutos(now()) - enMinutos(ts) > MINUTOS ? `⏰ Pasaron más de ${MINUTOS} minutos: ${que}. Si hace falta, empezá de nuevo desde el menú.` : '';
}
/** ¿Ese boton deja de lado lo abierto? (tocar otra cosa cierra un rechazo o un alta a medias) */
const loDeja = (cb, estado) => Boolean(cualVence(estado)) && Boolean(cb) && cb !== 'main_menu' && estadoDeBoton(cb) !== estado;

const DETALLE = [['descripcion', '📦'], ['nombre', '👤'], ['numero_serie', 'N.º'], ['serie', 'N.º'], ['id', 'N.º'], ['cantidad', 'Cantidad:'], ['precio', '💵 $'], ['forma_pago', '💳'], ['referencia', 'Ref:'], ['destino', '📍 A:'], ['ubicacion', '📍 Ingresa en:']];
const detalle = d => DETALLE.filter(([k]) => d[k]).map(([k, como]) => `${como}${como.endsWith('$') ? '' : ' '}${esc(k === 'precio' ? conComa(d[k]) : d[k])}`).join('\n');
/** Un Confirmar (`boton`) de una carga de otro dia: { texto, botones } para confirmar de nuevo, o null si es de hoy (o no es un Confirmar de lo abierto). */
function deOtroDia(boton, estado, datos, ts) {
  const dia = Math.floor(enMinutos(ts) / 1440), hoy = Math.floor(enMinutos(now()) / 1440);
  if (!/_CONF$/.test(estado) || estadoDeBoton(boton) !== estado || !(dia < hoy)) return null;   // (sin su hora no se sabe: sigue como siempre)
  const { cb } = partir(boton), [cuando] = horaDeCelda(ts).split(' ');
  return {
    texto: `📅 <b>Esto quedó sin confirmar el ${cuando}</b> y no lo guardé: ${esc(queEs(estado, datos, cb).que)}.\n\n${detalle(datos)}\n\nSi lo confirmás ahora, queda con la fecha de hoy (${now().slice(0, 10)}).`,
    botones: [[{ text: '✅ Sí, con fecha de hoy', callback_data: cb }], [{ text: '❌ Cancelar', callback_data: 'main_menu' }]],
  };
}

module.exports = { enMinutos, vencio, loDeja, deOtroDia };
