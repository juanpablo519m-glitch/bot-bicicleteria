'use strict';
// VARIAS FOTOS DE UNA FACTURA QUE LLEGAN JUNTAS (auditoria del bot en uso, 21/12/2026, punto 4). Telegram manda un album foto por foto, cada una en su propio pedido y a la vez:
// se leian en paralelo y cada una pisaba la sesion de la otra (se guardaba solo la ultima pagina). Aca se arma el album; que cada persona lea de a una lo hace lib/factura-carga.js.
// Regla 18: su propio archivo. En memoria: un reinicio en el medio pierde las que se estaban juntando o leyendo, y al arrancar se le avisa (lib/factura-carga.js, anotarLeyendo).

const ESPERA_ALBUM_MS = 1500;   // (Telegram no dice cuantas fotos trae el album: se da por completo cuando pasa este rato sin que llegue otra)
const abiertos = new Map();     // "<persona>|<album>" -> las fotos que ya llegaron

/** Las fotos (mensajes de Telegram) con las que viene esta, en el orden en que se mandaron: el que trajo la PRIMERA las recibe todas; los demas del mismo album, null (ya
 *  la atiende el primero). Una foto o un documento suelto vuelve enseguida, solo. */
function juntar(uid, message) {
  if (!message.media_group_id) return Promise.resolve([message]);
  const clave = `${uid}|${message.media_group_id}`;
  const primera = !abiertos.has(clave);
  if (primera) abiertos.set(clave, []);
  const fotos = abiertos.get(clave);
  const van = fotos.push(message);
  return new Promise((listo) => {
    if (primera) fotos.listo = () => { abiertos.delete(clave); listo(fotos.sort((a, b) => a.message_id - b.message_id)); };
    else listo(null);
    setTimeout(() => { if (fotos.length === van) fotos.listo(); }, ESPERA_ALBUM_MS);
  });
}

module.exports = { juntar };
