'use strict';
// EL MOTIVO ESCRITO DE UN RECHAZO (22/12/2026): lo que se escribia despues de "❌ Rechazar" rechazaba en el acto, aunque dijera "cancelar", "aprobalo" o "me equivoqué". Ahora
// eso vuelve sin rechazar, pero solo si lo dice claro ("cancelado por el proveedor" es un motivo): ante la duda, y un motivo de verdad se muestra ("¿Rechazo <que> por: «...»?") y se rechaza con su boton. Regla 18: su propio archivo. Puro.
const { norm, esc } = require('./utils');
const { cierraSola } = require('./texto-dicho');

/** ¿Lo escrito NO es un motivo? (se arrepiente, pide aprobarlo, pregunta o lo deja para despues) */
const VUELVE = [
  /^(?:si|dale|ok|okey|gracias|perdon|por que|cual|quien|cuando|manana|despues|luego)$/, /^dale\b/, /^(?:(?:si|ok) )*esta (?:ok|bien)$/,
  /^(?!no aprobar)(?:(?:no|mejor|perdon|si|ok|okey|esta bien|quiero|queria) )*aprob(?:a|alos?|alas?|ar|arl[oa]s?)\b/,
  /^(?:no no|perdon) era (?:ese|este|el otro|la otra|otro)$/, /^que movimiento\b/, /\bme equivoque\b|\bno (?:lo |la |los )?rechac|\bno quiero rechaz|\bdejalo\b|\blo veo\b/,
];
function vuelveSinRechazar(texto) {
  const t = norm(texto.replace(/[/.,;:!¡\s]+/g, ' '));
  return cierraSola(texto) || texto.includes('?') || VUELVE.some(re => re.test(t));
}

const PENDIENTES = [[{ text: '✅ Ver pendientes', callback_data: 'pendientes' }, { text: '🏠 Menú', callback_data: 'main_menu' }]];
const noRechace = { texto: '↩️ No rechacé nada: el movimiento sigue pendiente.', botones: PENDIENTES };

/** "la entrada de 2 de Bell Casco Sport (A01)" */
function queMovimiento(mov, stock) {
  const serie = mov.numero_serie || mov.id_producto, p = stock.find(x => x.numero_serie === serie);
  return `la ${esc(mov.tipo)} de ${esc(mov.cantidad)} de ${p ? `${esc([p.marca, p.modelo].filter(Boolean).join(' '))} (${esc(serie)})` : esc(serie)}`;
}
/** La pantalla que confirma el rechazo. */
const vistaDelRechazo = (mov, motivo, stock) => ({
  texto: `❓ ¿Rechazo ${queMovimiento(mov, stock)} por: «${esc(motivo)}»?`,
  botones: [[{ text: '❌ Sí, rechazar', callback_data: 'rejok' }, { text: '↩️ No, volver', callback_data: 'main_menu' }]],
});

module.exports = { vuelveSinRechazar, noRechace, vistaDelRechazo };
